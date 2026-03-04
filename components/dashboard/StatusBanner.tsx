"use client";

import { useMemo, useState } from "react";
import type { ImpactMeta } from "@/lib/impact/types";

interface StatusBannerProps {
  meta: ImpactMeta;
}

export function StatusBanner({ meta }: StatusBannerProps) {
  const budgetGated = meta.warnings.some((warning) =>
    warning.toLowerCase().includes("not enough github api budget"),
  );
  const normalizedWarnings = useMemo(() => {
    return [...new Set(meta.warnings.map((warning) => {
      if (
        budgetGated &&
        warning.toLowerCase().includes("refresh with a valid github_token")
      ) {
        return "Live refresh is currently gated by GitHub API budget; using snapshot.";
      }
      return warning;
    }))];
  }, [budgetGated, meta.warnings]);

  const hasWarnings = normalizedWarnings.length > 0;
  const hasManyWarnings = normalizedWarnings.length > 2;
  const [expandedDetails, setExpandedDetails] = useState(false);
  const showDetails = hasManyWarnings ? expandedDetails : true;

  const toneClass = hasWarnings
    ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    : "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
  const resetAtText = meta.rateLimitResetAt
    ? new Date(meta.rateLimitResetAt).toLocaleString()
    : "rate-limit reset window";

  let primaryStatus = `Data is fresh (live GraphQL) - last refreshed ${new Date(
    meta.lastRefreshedAt ?? meta.generatedAt,
  ).toLocaleString()}.`;
  if (meta.cacheState === "snapshot" && budgetGated) {
    primaryStatus = `Serving REST snapshot (GraphQL refresh gated by API budget until ${resetAtText}).`;
  } else if (meta.cacheState === "snapshot") {
    primaryStatus = "Serving REST snapshot for stable dashboard load performance.";
  } else if (meta.isStale) {
    primaryStatus = "Serving stale cached data while live refresh is temporarily unavailable.";
  }

  return (
    <section className={`rounded-xl border p-3 ${toneClass}`}>
      <p className="text-sm font-semibold">{primaryStatus}</p>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <span>Source: {meta.repo}</span>
        <span>
          Window: {new Date(meta.windowStart).toLocaleDateString()} -{" "}
          {new Date(meta.windowEnd).toLocaleDateString()}
        </span>
        <span>Cache: {meta.cacheState}</span>
      </div>

      {hasWarnings ? (
        <div className="mt-3">
          {hasManyWarnings ? (
            <button
              type="button"
              className="text-sm font-medium underline underline-offset-2 hover:no-underline"
              onClick={() => setExpandedDetails((value) => !value)}
            >
              {showDetails
                ? `Hide details (${normalizedWarnings.length})`
                : `Show details (${normalizedWarnings.length})`}
            </button>
          ) : null}

          {!hasManyWarnings || showDetails ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {normalizedWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {meta.cacheState === "snapshot" ? (
        <p className="mt-2 text-xs text-amber-800/90 dark:text-amber-300">
          To regenerate snapshot locally:{" "}
          <code className="rounded bg-amber-100 px-1 py-0.5 dark:bg-amber-900/60">
            npm run snapshot
          </code>{" "}
          (see README).
        </p>
      ) : null}
    </section>
  );
}
