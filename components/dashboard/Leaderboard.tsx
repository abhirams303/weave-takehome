"use client";

import type { LeaderboardRow } from "@/lib/impact/types";

interface LeaderboardProps {
  rows: LeaderboardRow[];
  selectedLogin: string | null;
  onSelect: (login: string) => void;
}

function Top5Compare({
  rows,
  selectedLogin,
  onSelect,
}: LeaderboardProps) {
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <tr>
            <th className="px-2 py-2 text-left font-semibold">Engineer</th>
            <th className="px-2 py-2 text-right font-semibold">Impact</th>
            <th
              className="px-2 py-2 text-right font-semibold"
              title="Merged PR impact from scope, diff size, and linked issue closures."
            >
              Delivery
            </th>
            <th
              className="px-2 py-2 text-right font-semibold"
              title="Review help on others' PRs weighted by review state, substance proxy, and teammate breadth."
            >
              Leverage
            </th>
            <th
              className="px-2 py-2 text-right font-semibold"
              title="Bugfix signal bonus minus revert penalty."
            >
              Quality
            </th>
            <th
              className="px-2 py-2 text-right font-semibold"
              title="Confidence is based on authored PR volume, review volume, and review-comment volume."
            >
              Confidence
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = row.login === selectedLogin;
            return (
              <tr
                key={row.login}
                className={`cursor-pointer border-t border-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-inset ${
                  selected
                    ? "bg-teal-50 dark:bg-teal-950/40"
                    : "hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70"
                }`}
                tabIndex={0}
                role="button"
                onClick={() => onSelect(row.login)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(row.login);
                  }
                }}
              >
                <td className="px-2 py-1.5">
                  <span className="font-medium text-teal-800 dark:text-teal-300">
                    #{row.rank} {row.login}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{row.impactScore.toFixed(1)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{row.pillars.delivery.toFixed(1)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{row.pillars.leverage.toFixed(1)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{row.pillars.quality.toFixed(1)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{row.confidence.toFixed(0)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PillarBar({
  delivery,
  leverage,
  quality,
}: {
  delivery: number;
  leverage: number;
  quality: number;
}) {
  const total = Math.max(0.001, delivery + leverage + quality);
  const deliveryPct = (delivery / total) * 100;
  const leveragePct = (leverage / total) * 100;
  const qualityPct = 100 - deliveryPct - leveragePct;

  return (
    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
      <div className="flex h-full w-full">
        <div className="h-full bg-cyan-600" style={{ width: `${deliveryPct}%` }} />
        <div className="h-full bg-amber-500" style={{ width: `${leveragePct}%` }} />
        <div className="h-full bg-emerald-600" style={{ width: `${qualityPct}%` }} />
      </div>
    </div>
  );
}

export function Leaderboard({ rows, selectedLogin, onSelect }: LeaderboardProps) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold dark:text-slate-100">Top 5 Engineers</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Impact score with pillar breakdown and quick comparison.
          </p>
        </div>
      </div>

      <Top5Compare rows={rows} selectedLogin={selectedLogin} onSelect={onSelect} />

      <ul className="mt-3 space-y-2">
        {rows.map((row) => {
          const selected = row.login === selectedLogin;
          return (
            <li key={row.login}>
              <button
                type="button"
                onClick={() => onSelect(row.login)}
                className={`w-full cursor-pointer rounded-lg border-l-4 p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900 ${
                  selected
                    ? "border-l-teal-700 border-r-teal-300 border-y-teal-300 bg-teal-50 shadow-sm dark:border-l-teal-400 dark:border-r-teal-700 dark:border-y-teal-700 dark:bg-teal-950/40"
                    : "border-l-transparent border-r-slate-200 border-y-slate-200 bg-white hover:border-r-teal-300 hover:border-y-teal-300 hover:bg-slate-50 dark:border-r-slate-700 dark:border-y-slate-700 dark:bg-slate-900 dark:hover:border-r-teal-700 dark:hover:border-y-teal-700 dark:hover:bg-slate-800/70"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold dark:text-slate-100">
                      #{row.rank} {row.login}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{row.why}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {row.impactScore.toFixed(1)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      confidence {row.confidence.toFixed(0)}%
                    </p>
                  </div>
                </div>
                <PillarBar
                  delivery={row.pillars.delivery}
                  leverage={row.pillars.leverage}
                  quality={row.pillars.quality}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
