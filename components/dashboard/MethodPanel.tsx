"use client";

import type { ImpactMeta, ImpactMethodDefinition } from "@/lib/impact/types";

interface MethodPanelProps {
  method: ImpactMethodDefinition;
  meta: ImpactMeta;
}

export function MethodPanel({ method, meta }: MethodPanelProps) {
  const isRestSnapshot = meta.cacheState === "snapshot";

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <h2 className="text-base font-semibold dark:text-slate-100">Methodology</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Transparent scoring model with audit links to source PRs and reviews.
      </p>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Formula & Weights</h3>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
            Impact = (Delivery * {method.weights.delivery} + Leverage * {method.weights.leverage} + Quality *{" "}
            {method.weights.quality}) * BalanceFactor
          </p>
          <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">{method.normalization}</p>
          <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">{method.balanceFactor}</p>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Data Window & Refresh</h3>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
            Window: {new Date(meta.windowStart).toLocaleString()} -{" "}
            {new Date(meta.windowEnd).toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
            Last refreshed:{" "}
            {new Date(meta.lastRefreshedAt ?? meta.generatedAt).toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">Cache state: {meta.cacheState}</p>
          <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
            Counts: {meta.counts.prCount} PRs, {meta.counts.reviewCount} reviews,{" "}
            {meta.counts.engineerCount} engineers.
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Data Coverage</h3>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300">
            <li>Window includes the last 90 days of merged pull requests.</li>
            <li>
              {isRestSnapshot
                ? "PR coverage in current snapshot mode is capped at 1200 merged PRs."
                : "Live refresh uses GraphQL pagination over the 90-day window."}
            </li>
            <li>
              Review coverage is capped at {method.reviewCapPerPR} reviews per PR (truncated PRs:{" "}
              {meta.truncation.truncatedPRCount}).
            </li>
            <li>
              Current payload contains {meta.counts.prCount} PRs, {meta.counts.reviewCount} reviews, and{" "}
              {meta.counts.engineerCount} engineers.
            </li>
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Limitations</h3>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">{method.qualitySignals}</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300">
            {method.exclusions.map((exclusion) => (
              <li key={exclusion}>{exclusion}</li>
            ))}
            {isRestSnapshot ? (
              <>
                <li>closingIssuesCount is omitted in REST snapshot mode (treated as 0).</li>
                <li>Review comment counts are omitted in REST snapshot mode (treated as 0).</li>
              </>
            ) : null}
          </ul>
        </div>
      </div>
    </section>
  );
}
