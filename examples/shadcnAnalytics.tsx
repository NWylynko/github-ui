// A Tailwind dashboard: stat tiles and a bar chart, all just divs, rendered to a picture by headless Chromium.
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Rendered, Row } from "../src/index.ts";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";

const RANGES = {
  "7d": { visitors: "12.4k", change: 8.2, signups: "318", conv: "2.6%", bars: [42, 55, 48, 70, 66, 81, 90] },
  "30d": {
    visitors: "48.9k",
    change: -3.1,
    signups: "1,204",
    conv: "2.5%",
    bars: [60, 52, 58, 64, 49, 72, 68, 75, 70, 62, 80, 77],
  },
  "90d": {
    visitors: "151k",
    change: 21.7,
    signups: "3,870",
    conv: "2.6%",
    bars: [30, 38, 35, 44, 52, 50, 61, 66, 72, 70, 84, 95],
  },
};
type Range = keyof typeof RANGES;

function Stat({ label, value, change }: { label: string; value: string; change?: number }) {
  return (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-end justify-between px-4">
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
        {change !== undefined && (
          <span
            className={`flex items-center text-xs font-medium ${change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
          >
            {change >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            {Math.abs(change)}%
          </span>
        )}
      </CardContent>
    </Card>
  );
}

export function ShadcnAnalyticsApp() {
  const [range, setRange] = useState<Range>("7d");
  const d = RANGES[range];
  return (
    <>
      <Row>
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <Rendered key={r} alt={r === range ? `${r} (selected)` : r} onClick={() => setRange(r)}>
            <Button size="sm" variant={r === range ? "default" : "outline"}>
              Last {r}
            </Button>
          </Rendered>
        ))}
      </Row>
      <Rendered alt={`Visitors ${d.visitors}, signups ${d.signups}, conversion ${d.conv} over ${range}`}>
        <div className="flex w-[600px] flex-col gap-3">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Visitors" value={d.visitors} change={d.change} />
            <Stat label="Signups" value={d.signups} />
            <Stat label="Conversion" value={d.conv} />
          </div>
          <Card className="py-4">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Daily visitors · last {range}</CardTitle>
            </CardHeader>
            <CardContent className="flex h-32 items-end gap-1.5 px-4">
              {d.bars.map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-t-sm bg-gradient-to-t from-violet-600 to-fuchsia-400"
                  style={{ height: `${h}%` }}
                />
              ))}
            </CardContent>
          </Card>
        </div>
      </Rendered>
    </>
  );
}
