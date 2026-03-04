"use client";

import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeeklyTrendPoint } from "@/lib/impact/types";

interface TrendSparklineProps {
  data: WeeklyTrendPoint[];
}

export function TrendSparkline({ data }: TrendSparklineProps) {
  return (
    <div className="h-44 w-full text-slate-500 dark:text-slate-300">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 8 }}>
          <XAxis
            dataKey="weekStart"
            tickFormatter={(value: string) => value.slice(5)}
            tick={{ fill: "currentColor", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis hide domain={[0, "auto"]} />
          <Tooltip
            formatter={(value: number | string | undefined) => [
              Number(value ?? 0).toFixed(1),
              "Impact",
            ]}
            labelFormatter={(label) => `Week of ${label}`}
          />
          <Line
            type="monotone"
            dataKey="impact"
            stroke="#0f766e"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
