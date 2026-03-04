import { DashboardClient } from "@/components/dashboard/DashboardClient";

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 md:px-6">
        <header className="rounded-xl bg-gradient-to-r from-teal-700 to-cyan-700 p-5 text-white shadow-sm dark:from-teal-800 dark:to-cyan-900">
          <h1 className="text-2xl font-semibold tracking-tight">Engineering Impact Dashboard</h1>
          <p className="mt-1 text-sm text-teal-50">
            Auditable Top 5 impact ranking for PostHog/posthog over the last 90 days.
          </p>
        </header>

        <DashboardClient />
      </main>
    </div>
  );
}
