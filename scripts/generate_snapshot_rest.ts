import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeImpact } from "../lib/impact/scoring";
import { createMethodDefinition } from "../lib/impact/method";
import type {
  ImpactApiPayload,
  RawPullRequestEvent,
  RawReviewEvent,
  ReviewState,
} from "../lib/impact/types";

const OWNER = "PostHog";
const REPO = "posthog";
const WINDOW_DAYS = 90;
const MAX_PULL_REQUESTS = 1200;
const MAX_REVIEWS_PER_PR = 30;
const LIST_PAGE_SIZE = 100;
const MAX_LIST_PAGES = 80;
const DETAIL_CONCURRENCY = 6;
const REST_MIN_REMAINING_SAFETY = 50;

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const SNAPSHOT_PATH = path.join(REPO_ROOT, "data", "impact-cache.snapshot.json");
const DOTENV_LOCAL_PATH = path.join(REPO_ROOT, ".env.local");

interface RestContext {
  token: string;
  remaining: number | null;
  resetAt: string | null;
}

interface RestPullSummary {
  number: number;
  merged_at: string | null;
  updated_at: string;
}

interface RestPullDetail {
  number: number;
  html_url: string;
  title: string;
  merged_at: string | null;
  user: {
    login: string;
  } | null;
  additions: number | null;
  deletions: number | null;
  changed_files: number | null;
  labels: Array<{
    name?: string | null;
  }>;
}

interface RestReview {
  state: string | null;
  submitted_at: string | null;
  html_url: string;
  user: {
    login: string;
  } | null;
}

interface FetchResult<T> {
  data: T;
  headers: Headers;
}

function parseEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function loadGithubToken(): Promise<string> {
  const envToken = process.env.GITHUB_TOKEN?.trim();
  if (envToken) {
    return envToken;
  }

  try {
    const content = await fs.readFile(DOTENV_LOCAL_PATH, "utf-8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const match = trimmed.match(/^GITHUB_TOKEN\s*=\s*(.+)$/);
      if (match?.[1]) {
        const parsed = parseEnvValue(match[1]);
        if (parsed) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore missing .env.local.
  }

  throw new Error("GITHUB_TOKEN is required. Set it in env or .env.local.");
}

function toIsoFromUnixSeconds(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return new Date(numeric * 1000).toISOString();
}

async function githubRest<T>(ctx: RestContext, url: string): Promise<FetchResult<T>> {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${ctx.token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "weave-impact-snapshot-generator",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  const remainingHeader = response.headers.get("x-ratelimit-remaining");
  const resetHeader = response.headers.get("x-ratelimit-reset");
  ctx.remaining = remainingHeader ? Number(remainingHeader) : ctx.remaining;
  ctx.resetAt = toIsoFromUnixSeconds(resetHeader) ?? ctx.resetAt;

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `GitHub REST request failed: status=${response.status} url=${url} body=${text.slice(0, 200)}`,
    );
  }

  const data = (await response.json()) as T;
  return { data, headers: response.headers };
}

function toWindowBounds(now: Date): { windowStart: Date; windowEnd: Date } {
  const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const windowStart = new Date(windowEnd);
  windowStart.setUTCDate(windowStart.getUTCDate() - (WINDOW_DAYS - 1));
  return { windowStart, windowEnd };
}

function toReviewState(state: string | null): ReviewState {
  if (!state) {
    return null;
  }
  const normalized = state.toUpperCase();
  if (
    normalized === "APPROVED" ||
    normalized === "CHANGES_REQUESTED" ||
    normalized === "COMMENTED" ||
    normalized === "DISMISSED" ||
    normalized === "PENDING"
  ) {
    return normalized;
  }
  return null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const current = cursor;
      cursor += 1;
      results[current] = await mapper(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function fetchMergedPrNumbers(
  ctx: RestContext,
  windowStart: Date,
  windowEnd: Date,
  warnings: string[],
): Promise<{ numbers: number[]; hitPrCap: boolean }> {
  const numbers: number[] = [];
  const seen = new Set<number>();

  for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
    if (numbers.length >= MAX_PULL_REQUESTS) {
      break;
    }
    if (ctx.remaining !== null && ctx.remaining < REST_MIN_REMAINING_SAFETY) {
      warnings.push(
        `Stopped PR discovery early due low REST budget (remaining=${ctx.remaining}).`,
      );
      break;
    }

    const url = `https://api.github.com/repos/${OWNER}/${REPO}/pulls?state=closed&sort=updated&direction=desc&per_page=${LIST_PAGE_SIZE}&page=${page}`;
    const { data: pulls } = await githubRest<RestPullSummary[]>(ctx, url);
    if (pulls.length === 0) {
      break;
    }

    let foundInWindow = false;
    for (const pull of pulls) {
      if (!pull.merged_at) {
        continue;
      }
      const mergedAt = new Date(pull.merged_at);
      if (mergedAt < windowStart || mergedAt > windowEnd) {
        continue;
      }

      foundInWindow = true;
      if (!seen.has(pull.number)) {
        seen.add(pull.number);
        numbers.push(pull.number);
        if (numbers.length >= MAX_PULL_REQUESTS) {
          break;
        }
      }
    }

    const oldestUpdated = pulls[pulls.length - 1]?.updated_at
      ? new Date(pulls[pulls.length - 1].updated_at)
      : null;
    if (!foundInWindow && oldestUpdated && oldestUpdated < windowStart) {
      break;
    }
  }

  const hitPrCap = numbers.length >= MAX_PULL_REQUESTS;
  return { numbers, hitPrCap };
}

async function fetchPullRequestEvent(
  ctx: RestContext,
  number: number,
  windowStart: Date,
  windowEnd: Date,
): Promise<{
  pr: RawPullRequestEvent | null;
  missingNumeric: boolean;
  reviewsTruncated: boolean;
}> {
  const detailUrl = `https://api.github.com/repos/${OWNER}/${REPO}/pulls/${number}`;
  const { data: detail } = await githubRest<RestPullDetail>(ctx, detailUrl);
  if (!detail.merged_at || !detail.user?.login) {
    return { pr: null, missingNumeric: false, reviewsTruncated: false };
  }

  const mergedAtDate = new Date(detail.merged_at);
  if (mergedAtDate < windowStart || mergedAtDate > windowEnd) {
    return { pr: null, missingNumeric: false, reviewsTruncated: false };
  }

  const missingNumeric =
    typeof detail.additions !== "number" ||
    typeof detail.deletions !== "number" ||
    typeof detail.changed_files !== "number";
  const additions = typeof detail.additions === "number" ? detail.additions : 0;
  const deletions = typeof detail.deletions === "number" ? detail.deletions : 0;
  const changedFiles = typeof detail.changed_files === "number" ? detail.changed_files : 0;

  const reviewsUrl = `https://api.github.com/repos/${OWNER}/${REPO}/pulls/${number}/reviews?per_page=${MAX_REVIEWS_PER_PR}&page=1`;
  const { data: reviewResponse, headers } = await githubRest<RestReview[]>(ctx, reviewsUrl);
  const reviews: RawReviewEvent[] = reviewResponse
    .filter((review) => review.user?.login)
    .map((review) => ({
      prId: `REST_PR_${detail.number}`,
      prNumber: detail.number,
      prUrl: detail.html_url,
      prAuthorLogin: detail.user?.login ?? "unknown",
      reviewerLogin: review.user?.login ?? "unknown",
      state: toReviewState(review.state),
      submittedAt: review.submitted_at ?? null,
      url: review.html_url,
      commentCount: 0,
    }));
  const reviewsTruncated = (headers.get("link") ?? "").includes('rel="next"');

  return {
    pr: {
      id: `REST_PR_${detail.number}`,
      number: detail.number,
      url: detail.html_url,
      title: detail.title,
      mergedAt: detail.merged_at,
      authorLogin: detail.user.login,
      additions,
      deletions,
      changedFiles,
      labels: detail.labels.map((label) => label.name).filter((label): label is string => Boolean(label)),
      closingIssuesCount: 0,
      reviews,
      reviewsTruncated,
      hadMissingNumericFields: missingNumeric,
    },
    missingNumeric,
    reviewsTruncated,
  };
}

async function main(): Promise<void> {
  const token = await loadGithubToken();
  const ctx: RestContext = { token, remaining: null, resetAt: null };
  const warnings: string[] = [
    "Snapshot generated in REST mode (GitHub GraphQL not used).",
    "closingIssuesCount was set to 0 in REST snapshot mode.",
    "Review comment counts were unavailable in REST snapshot mode and set to 0.",
  ];

  const now = new Date();
  const { windowStart, windowEnd } = toWindowBounds(now);
  const { numbers, hitPrCap } = await fetchMergedPrNumbers(ctx, windowStart, windowEnd, warnings);

  if (hitPrCap) {
    warnings.push(
      `PR fetch capped at ${MAX_PULL_REQUESTS} merged PRs in the 90-day window; additional PRs may be omitted.`,
    );
  }

  const missingNumericSet = new Set<number>();
  const truncatedReviewSet = new Set<number>();
  let perPrFetchErrors = 0;

  const results = await mapWithConcurrency(numbers, DETAIL_CONCURRENCY, async (number) => {
    if (ctx.remaining !== null && ctx.remaining < REST_MIN_REMAINING_SAFETY) {
      return { pr: null, missingNumeric: false, reviewsTruncated: false };
    }
    try {
      return await fetchPullRequestEvent(ctx, number, windowStart, windowEnd);
    } catch {
      perPrFetchErrors += 1;
      return { pr: null, missingNumeric: false, reviewsTruncated: false };
    }
  });

  const pullRequests: RawPullRequestEvent[] = [];
  for (const result of results) {
    if (result.pr) {
      pullRequests.push(result.pr);
      if (result.missingNumeric) {
        missingNumericSet.add(result.pr.number);
      }
      if (result.reviewsTruncated) {
        truncatedReviewSet.add(result.pr.number);
      }
    }
  }

  if (truncatedReviewSet.size > 0) {
    warnings.push(
      `Review fetch capped at ${MAX_REVIEWS_PER_PR} reviews per PR; ${truncatedReviewSet.size} PRs were truncated.`,
    );
  } else {
    warnings.push(`Review fetch capped at ${MAX_REVIEWS_PER_PR} reviews per PR.`);
  }
  if (missingNumericSet.size > 0) {
    warnings.push(
      `${missingNumericSet.size} PRs had missing numeric fields (additions/deletions/changed_files) and defaulted to 0.`,
    );
  }
  if (perPrFetchErrors > 0) {
    warnings.push(
      `${perPrFetchErrors} PR detail/review fetches failed and were omitted from snapshot.`,
    );
  }

  const computed = computeImpact({
    pullRequests,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
  });

  const generatedAt = new Date().toISOString();
  const payload: ImpactApiPayload = {
    meta: {
      repo: `${OWNER}/${REPO}`,
      generatedAt,
      lastRefreshedAt: generatedAt,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      cacheState: "snapshot",
      isStale: true,
      rateLimitResetAt: ctx.resetAt,
      warnings,
      truncation: {
        reviewCapPerPR: MAX_REVIEWS_PER_PR,
        truncatedPRCount: truncatedReviewSet.size,
        truncatedPRNumbers: [...truncatedReviewSet].sort((a, b) => a - b),
      },
      dataQuality: {
        missingNumericFieldPRCount: missingNumericSet.size,
        missingNumericFieldPRNumbers: [...missingNumericSet].sort((a, b) => a - b),
      },
      counts: {
        prCount: computed.counts.prCount,
        reviewCount: computed.counts.reviewCount,
        engineerCount: computed.counts.engineerCount,
      },
    },
    leaderboard: computed.leaderboard,
    engineers: computed.engineers,
    method: {
      ...createMethodDefinition(),
      reviewCapPerPR: MAX_REVIEWS_PER_PR,
    },
  };

  if (
    payload.meta.counts.prCount <= 0 ||
    payload.meta.counts.engineerCount <= 0 ||
    payload.leaderboard.length <= 0
  ) {
    throw new Error(
      `Snapshot validation failed: prCount=${payload.meta.counts.prCount}, engineerCount=${payload.meta.counts.engineerCount}, leaderboardLen=${payload.leaderboard.length}`,
    );
  }

  await fs.mkdir(path.dirname(SNAPSHOT_PATH), { recursive: true });
  await fs.writeFile(SNAPSHOT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf-8");

  console.log(
    `snapshot_counts prCount=${payload.meta.counts.prCount} reviewCount=${payload.meta.counts.reviewCount} engineerCount=${payload.meta.counts.engineerCount} leaderboardLen=${payload.leaderboard.length}`,
  );
  console.log(`snapshot_path ${SNAPSHOT_PATH}`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`snapshot_generation_failed ${message}`);
  process.exitCode = 1;
});

