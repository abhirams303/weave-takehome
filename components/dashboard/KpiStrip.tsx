"use client";

import type { ImpactMeta } from "@/lib/impact/types";

interface KpiStripProps {
  meta: ImpactMeta;
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-full border border-slate-200 bg-white/70 px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <span className="font-medium text-slate-900 dark:text-slate-100">{label}:</span> {value}
    </div>
  );
}

export function KpiStrip({ meta }: KpiStripProps) {
  const windowLabel = `${new Date(meta.windowStart).toLocaleDateString()} - ${new Date(meta.windowEnd).toLocaleDateString()}`;
  const refreshedAt = new Date(meta.lastRefreshedAt ?? meta.generatedAt).toLocaleString();
  const cacheModeLabel =
    meta.cacheState === "fresh"
      ? "Fresh"
      : meta.cacheState === "snapshot"
        ? "Snapshot"
        : "Stale Cache";

  return (
    <section className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <div className="flex flex-wrap gap-2">
        <Chip label="Window" value={windowLabel} />
        <Chip label="PRs" value={String(meta.counts.prCount)} />
        <Chip label="Reviews" value={String(meta.counts.reviewCount)} />
        <Chip label="Engineers" value={String(meta.counts.engineerCount)} />
        <Chip label="Cache" value={cacheModeLabel} />
        <Chip label="Last refreshed" value={refreshedAt} />
      </div>
    </section>
  );
}
