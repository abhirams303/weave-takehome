"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { EngineerDetails } from "@/components/dashboard/EngineerDetails";
import { KpiStrip } from "@/components/dashboard/KpiStrip";
import { Leaderboard } from "@/components/dashboard/Leaderboard";
import { MethodPanel } from "@/components/dashboard/MethodPanel";
import { StatusBanner } from "@/components/dashboard/StatusBanner";
import type { ImpactApiPayload } from "@/lib/impact/types";

function LoadingSkeleton() {
  return (
    <div className="space-y-5">
      <div className="h-14 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div className="h-96 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-96 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="h-60 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

async function fetchImpactPayload(url: string): Promise<ImpactApiPayload> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  const body = (await response.json()) as Partial<ImpactApiPayload>;
  if (!Array.isArray(body.leaderboard) || !Array.isArray(body.engineers) || !body.meta) {
    throw new Error("API returned an invalid dashboard payload.");
  }

  return body as ImpactApiPayload;
}

export function DashboardClient() {
  const [selectedLogin, setSelectedLogin] = useState<string | null>(null);
  const {
    data: payload,
    error,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<ImpactApiPayload>("/api/impact", fetchImpactPayload, {
    dedupingInterval: 10000,
    revalidateOnFocus: false,
    keepPreviousData: true,
  });

  const activeSelectedLogin = selectedLogin ?? payload?.leaderboard[0]?.login ?? null;

  const selectedEngineer = useMemo(() => {
    if (!payload || !activeSelectedLogin) {
      return null;
    }
    return (
      payload.engineers.find((engineer) => engineer.login === activeSelectedLogin) ?? null
    );
  }, [payload, activeSelectedLogin]);

  if (isLoading && !payload) {
    return <LoadingSkeleton />;
  }

  if (error && !payload) {
    return (
      <section className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
        <p className="text-sm font-semibold">Failed to load dashboard data</p>
        <p className="mt-1 text-sm">{error.message}</p>
        <button
          type="button"
          className="mt-3 rounded-md bg-rose-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-800 dark:bg-rose-800 dark:hover:bg-rose-700"
          onClick={() => {
            void mutate();
          }}
        >
          Retry
        </button>
      </section>
    );
  }

  if (!payload) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        No payload returned from API.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="text-sm font-semibold">
            Showing last successful data. Latest refresh failed: {error.message}
          </p>
          <button
            type="button"
            className="mt-2 rounded-md bg-amber-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-800 dark:bg-amber-800 dark:hover:bg-amber-700"
            onClick={() => {
              void mutate();
            }}
          >
            Retry
          </button>
        </section>
      ) : null}

      <KpiStrip meta={payload.meta} />
      <div className="flex items-center justify-end">
        <button
          type="button"
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          onClick={() => {
            void mutate();
          }}
        >
          {isValidating ? "Refreshing..." : "Refresh"}
        </button>
      </div>
      <StatusBanner meta={payload.meta} />

      <section className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <Leaderboard
          rows={payload.leaderboard}
          selectedLogin={activeSelectedLogin}
          onSelect={setSelectedLogin}
        />
        <EngineerDetails engineer={selectedEngineer} />
      </section>

      <MethodPanel method={payload.method} meta={payload.meta} />
    </div>
  );
}
