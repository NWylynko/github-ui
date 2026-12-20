import { useState } from "react";
import { Button, Heading, Markdown, Row, Text } from "../src/index.ts";

const OPTIONS = ["Bun", "Deno", "Node"];
const bar = (n: number, total: number) => "█".repeat(Math.round((n / Math.max(total, 1)) * 20)).padEnd(20, "░");

export function PollApp() {
  const [votes, setVotes] = useState<Record<string, number>>({ Bun: 7, Deno: 3, Node: 5 });
  const total = Object.values(votes).reduce((a, b) => a + b, 0);
  return (
    <>
      <Heading>📊 Which runtime should v2 target?</Heading>
      <Markdown>{OPTIONS.map((o) => `\`${bar(votes[o], total)}\` **${o}** — ${votes[o]} votes`).join("<br>")}</Markdown>
      <Row>
        {OPTIONS.map((o) => (
          <Button key={o} onClick={() => setVotes((v) => ({ ...v, [o]: v[o] + 1 }))}>{`Vote ${o}`}</Button>
        ))}
      </Row>
      <Text>{`${total} votes so far`}</Text>
    </>
  );
}
