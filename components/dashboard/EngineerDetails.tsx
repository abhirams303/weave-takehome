"use client";

import type { EngineerImpact } from "@/lib/impact/types";
import { TrendSparkline } from "@/components/dashboard/TrendSparkline";

interface EngineerDetailsProps {
  engineer: EngineerImpact | null;
}

export function EngineerDetails({ engineer }: EngineerDetailsProps) {
  if (!engineer) {
    return (
      <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
        <h2 className="text-base font-semibold dark:text-slate-100">Engineer Details</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Select an engineer from the leaderboard to inspect drivers and audit links.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold dark:text-slate-100">Engineer Details: {engineer.login}</h2>
        <span className="rounded-full bg-teal-100 px-2.5 py-1 text-xs font-medium text-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
          Selected
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{engineer.why}</p>

      <div className="mt-3 grid gap-3 md:grid-cols-4">
        <div className="rounded-lg bg-cyan-50 p-3 dark:bg-cyan-950/40">
          <p
            className="text-xs font-medium text-cyan-800 dark:text-cyan-300"
            title="Merged PR impact from scope, diff size, and linked issue closures."
          >
            Delivery
          </p>
          <p className="mt-1 text-lg font-semibold text-cyan-950 dark:text-cyan-200">
            {engineer.pillars.delivery.toFixed(1)}
          </p>
        </div>
        <div className="rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">
          <p
            className="text-xs font-medium text-amber-800 dark:text-amber-300"
            title="Review help on others' PRs weighted by review state, substance proxy, and teammate breadth."
          >
            Leverage
          </p>
          <p className="mt-1 text-lg font-semibold text-amber-950 dark:text-amber-200">
            {engineer.pillars.leverage.toFixed(1)}
          </p>
        </div>
        <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/40">
          <p
            className="text-xs font-medium text-emerald-800 dark:text-emerald-300"
            title="Bugfix signal bonus minus revert penalty."
          >
            Quality
          </p>
          <p className="mt-1 text-lg font-semibold text-emerald-950 dark:text-emerald-200">
            {engineer.pillars.quality.toFixed(1)}
          </p>
        </div>
        <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
          <p
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
            title="Confidence reflects signal volume from authored PRs, reviews, and review comment activity."
          >
            Confidence
          </p>
          <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
            {engineer.confidence.score.toFixed(0)}%
          </p>
        </div>
      </div>

      <div className="mt-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Weekly Impact Trend</h3>
        <TrendSparkline data={engineer.weeklyTrend} />
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Contributing PRs</h3>
          <ul className="mt-2 space-y-2">
            {engineer.topPullRequests.map((pr) => (
              <li key={pr.url} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
                <a
                  className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
                  href={pr.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  #{pr.number} {pr.title}
                </a>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Contribution: {pr.contribution.toFixed(1)}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Top Helpful Reviews</h3>
          <ul className="mt-2 space-y-2">
            {engineer.topReviews.map((review) => (
              <li key={review.url} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
                <a
                  className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
                  href={review.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  PR #{review.prNumber} review ({review.state ?? "UNKNOWN"})
                </a>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Contribution: {review.contribution.toFixed(1)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Driver Definitions</h3>
        <ul className="mt-2 grid gap-2 md:grid-cols-2">
          {engineer.drivers.map((driver) => (
            <li key={driver.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {driver.label}: <span className="font-semibold">{driver.value}</span>
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{driver.definition}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
