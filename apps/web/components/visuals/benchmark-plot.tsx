"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type ScoreRow = { label: string; value: number; display: string; active: boolean };

export default function BenchmarkPlot({ rows, unit }: { rows: ScoreRow[]; unit: string }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(200, rows.length * 39 + 46)} minWidth={0}>
      <BarChart
        data={rows}
        layout="vertical"
        accessibilityLayer
        margin={{ left: 0, top: 4, right: unit === "tokens/s" ? 83 : 58, bottom: 4 }}
        barSize={18}
      >
        <CartesianGrid horizontal={false} stroke="var(--line)" strokeDasharray="3 4" />
        <XAxis
          type="number"
          domain={unit === "%" ? [0, 100] : [0, "auto"]}
          tickFormatter={(amount: number) => (unit === "%" ? `${amount}%` : String(amount))}
          tick={{ fill: "var(--muted)", fontSize: 11 }}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={92}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--ink)", fontSize: 11 }}
        />
        <Tooltip
          cursor={{ fill: "var(--surface)" }}
          contentStyle={{
            background: "var(--paper)",
            border: "1px solid var(--line)",
            color: "var(--ink)",
          }}
          itemStyle={{ color: "var(--ink)" }}
          formatter={(value) => [`${value}${unit === "%" ? "%" : " " + unit}`, "Reported score"]}
          isAnimationActive={false}
        />
        <Bar
          dataKey="value"
          name="Score"
          isAnimationActive={false}
          fill="var(--chart-bar)"
          shape={(shape) => {
            const { x, y, width, height, payload } = shape;
            return (
              <rect
                x={x}
                y={y}
                width={width}
                height={height}
                rx={3}
                fill={payload?.active ? "var(--chart-selected)" : "var(--chart-bar)"}
              />
            );
          }}
        >
          <LabelList dataKey="display" position="right" fill="var(--ink)" fontSize={11} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
