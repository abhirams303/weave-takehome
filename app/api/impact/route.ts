import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getImpactCache, isCacheFresh, setImpactCache } from "@/lib/cache/impact-cache";
import { fetchImpactData } from "@/lib/github/fetch-impact-data";
import { requestGithubGraphql } from "@/lib/github/client";
import { createMethodDefinition } from "@/lib/impact/method";
import { computeImpact } from "@/lib/impact/scoring";
import type { CacheState, ImpactApiPayload } from "@/lib/impact/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_TTL_MINUTES = 30;
const DEFAULT_MIN_REFRESH_REMAINING = 500;
const SNAPSHOT_PATH = path.join(process.cwd(), "data", "impact-cache.snapshot.json");
const RATE_LIMIT_PREFLIGHT_QUERY = `
query ImpactRateLimitPreflight {
  rateLimit {
    remaining
    resetAt
  }
}
`;

interface RateLimitPreflightResponse {
  rateLimit: {
    remaining: number | null;
    resetAt: string | null;
  } | null;
}

declare global {
  var __impactSnapshotPayload: ImpactApiPayload | undefined;
}

function getMinRefreshRemaining(): number {
  const raw = Number(process.env.IMPACT_MIN_REFRESH_REMAINING ?? DEFAULT_MIN_REFRESH_REMAINING);
  if (!Number.isFinite(raw) || raw < 0) {
    return DEFAULT_MIN_REFRESH_REMAINING;
  }
  return Math.floor(raw);
}

function withStaleMetadata(
  payload: ImpactApiPayload,
  cacheState: CacheState,
  warning: string,
  rateLimitResetAt: string | null = null,
): ImpactApiPayload {
  const copied = structuredClone(payload);
  copied.meta.cacheState = cacheState;
  copied.meta.isStale = true;
  copied.meta.rateLimitResetAt = rateLimitResetAt ?? copied.meta.rateLimitResetAt ?? null;
  copied.meta.warnings = [...new Set([...copied.meta.warnings, warning])];
  return copied;
}

async function loadSnapshotPayload(): Promise<ImpactApiPayload | null> {
  if (globalThis.__impactSnapshotPayload) {
    return globalThis.__impactSnapshotPayload;
  }

  try {
    const content = await fs.readFile(SNAPSHOT_PATH, "utf-8");
    const parsed = JSON.parse(content) as ImpactApiPayload;
    globalThis.__impactSnapshotPayload = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function getTtlMs(): number {
  const raw = Number(process.env.IMPACT_TTL_MINUTES ?? DEFAULT_TTL_MINUTES);
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_TTL_MINUTES * 60 * 1000;
  }
  return raw * 60 * 1000;
}

async function fetchRateLimitPreflight(): Promise<{ remaining: number; resetAt: string | null }> {
  const response = await requestGithubGraphql<RateLimitPreflightResponse>(
    RATE_LIMIT_PREFLIGHT_QUERY,
    {},
  );
  return {
    remaining: response.data.rateLimit?.remaining ?? 0,
    resetAt: response.data.rateLimit?.resetAt ?? null,
  };
}

async function persistSnapshotPayload(payload: ImpactApiPayload): Promise<void> {
  globalThis.__impactSnapshotPayload = payload;
  try {
    await fs.mkdir(path.dirname(SNAPSHOT_PATH), { recursive: true });
    await fs.writeFile(SNAPSHOT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf-8");
  } catch {
    // Snapshot persistence is best effort (read-only filesystems on some hosts).
  }
}

async function buildFreshPayload(preflightResetAt: string | null): Promise<ImpactApiPayload> {
  const fetched = await fetchImpactData();
  const computed = computeImpact({
    pullRequests: fetched.pullRequests,
    windowStart: fetched.windowStart,
    windowEnd: fetched.windowEnd,
  });

  const now = new Date().toISOString();
  const metaWarnings = [...fetched.warnings.warnings];
  const payload: ImpactApiPayload = {
    meta: {
      repo: "PostHog/posthog",
      generatedAt: now,
      lastRefreshedAt: now,
      windowStart: fetched.windowStart,
      windowEnd: fetched.windowEnd,
      cacheState: "fresh",
      isStale: false,
      rateLimitResetAt: fetched.rateLimit.resetAt ?? preflightResetAt,
      warnings: metaWarnings,
      truncation: {
        reviewCapPerPR: 100,
        truncatedPRCount: fetched.warnings.truncatedPRNumbers.length,
        truncatedPRNumbers: fetched.warnings.truncatedPRNumbers,
      },
      dataQuality: {
        missingNumericFieldPRCount: fetched.warnings.missingNumericFieldPRNumbers.length,
        missingNumericFieldPRNumbers: fetched.warnings.missingNumericFieldPRNumbers,
      },
      counts: {
        prCount: computed.counts.prCount,
        reviewCount: computed.counts.reviewCount,
        engineerCount: computed.counts.engineerCount,
      },
    },
    leaderboard: computed.leaderboard,
    engineers: computed.engineers,
    method: createMethodDefinition(),
  };

  return payload;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";
  const ttlMs = getTtlMs();
  const cache = getImpactCache();

  if (!forceRefresh && cache.payload && isCacheFresh(ttlMs)) {
    return NextResponse.json(cache.payload, { status: 200 });
  }

  let preflightRateLimitResetAt: string | null = null;
  const minRefreshRemaining = getMinRefreshRemaining();

  try {
    const preflight = await fetchRateLimitPreflight();
    preflightRateLimitResetAt = preflight.resetAt;
    if (preflight.remaining < minRefreshRemaining) {
      const warning = `Not enough GitHub API budget to refresh; try after ${
        preflight.resetAt ?? "the rate-limit reset window"
      }.`;

      if (cache.payload) {
        return NextResponse.json(
          withStaleMetadata(cache.payload, "stale", warning, preflight.resetAt),
          { status: 200 },
        );
      }

      const snapshot = await loadSnapshotPayload();
      if (snapshot) {
        return NextResponse.json(
          withStaleMetadata(snapshot, "snapshot", warning, preflight.resetAt),
          { status: 200 },
        );
      }

      return NextResponse.json(
        {
          error: "Unable to refresh impact data.",
          details: warning,
          resetAt: preflight.resetAt,
        },
        { status: 503 },
      );
    }

    const freshPayload = await buildFreshPayload(preflight.resetAt);
    setImpactCache(freshPayload);
    await persistSnapshotPayload(freshPayload);
    return NextResponse.json(freshPayload, { status: 200 });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (cache.payload) {
      return NextResponse.json(
        withStaleMetadata(
          cache.payload,
          "stale",
          `Serving stale cache due to refresh failure: ${reason}`,
          preflightRateLimitResetAt,
        ),
        { status: 200 },
      );
    }

    const snapshot = await loadSnapshotPayload();
    if (snapshot) {
      return NextResponse.json(
        withStaleMetadata(
          snapshot,
          "snapshot",
          `Serving snapshot fallback due to refresh failure: ${reason}`,
          preflightRateLimitResetAt,
        ),
        { status: 200 },
      );
    }

    return NextResponse.json(
      {
        error: "Unable to load impact data.",
        details: reason,
        resetAt: preflightRateLimitResetAt,
      },
      { status: 503 },
    );
  }
}
