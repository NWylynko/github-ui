import { useState } from "react";
import { Button, Heading, Markdown, Row, Text } from "../src/index.ts";

const ISSUES = Array.from({ length: 23 }, (_, i) => ({
  n: 400 - i,
  title: ["Flaky e2e on Safari", "Docs typo in setup", "Crash on empty config", "Slow cold start", "Add Windows CI"][
    i % 5
  ],
  label: ["bug", "docs", "bug", "perf", "ci"][i % 5],
}));
const PAGE_SIZE = 5;

export function PaginatedTableApp() {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(ISSUES.length / PAGE_SIZE);
  const rows = ISSUES.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return (
    <>
      <Heading>🗂️ Open issues</Heading>
      <Markdown>
        {"| # | Title | Label |\n|---|---|---|\n" +
          rows.map((r) => `| #${r.n} | ${r.title} | \`${r.label}\` |`).join("\n")}
      </Markdown>
      <Row>
        <Button onClick={() => setPage((p) => Math.max(0, p - 1))}>← Previous</Button>
        <Button onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}>Next →</Button>
      </Row>
      <Text>{`Page ${page + 1} of ${pages}`}</Text>
    </>
  );
}
