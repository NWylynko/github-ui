import { useState } from "react";
import { Button, Markdown, Row } from "../src/index.ts";

const TABS: Record<string, string> = {
  Overview:
    "**api-gateway** · Node 22 · 3 replicas\n\nHandles auth, rate limiting and routing for every public endpoint.",
  Metrics:
    "| Metric | p50 | p99 |\n|---|---|---|\n| Latency | 38 ms | 210 ms |\n| Error rate | 0.02% | — |\n| RPS | 1.4k | 3.9k |",
  Logs: "```\n09:41:02 INFO  GET /v1/orders 200 41ms\n09:41:03 WARN  rate limit hit for key a1f…\n09:41:05 INFO  POST /v1/checkout 201 96ms\n```",
};

export function TabsApp() {
  const [tab, setTab] = useState("Overview");
  return (
    <>
      <Row>
        {Object.keys(TABS).map((t) => (
          <Button key={t} variant={t === tab ? "primary" : "default"} onClick={() => setTab(t)}>
            {t}
          </Button>
        ))}
      </Row>
      <Markdown>{TABS[tab]}</Markdown>
    </>
  );
}
