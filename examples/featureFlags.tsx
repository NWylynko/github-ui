import { Heading, Markdown, Text, Toggle, Row, useSavedState } from "../src/index.ts";

const FLAGS = [
  { key: "new-checkout", about: "Redesigned checkout flow" },
  { key: "dark-mode", about: "Dark theme for the dashboard" },
  { key: "ai-summaries", about: "Summaries on long threads" },
];

export function FeatureFlagsApp() {
  const [on, setOn] = useSavedState<Record<string, boolean>>("on", { "dark-mode": true });
  const enabled = FLAGS.filter((f) => on[f.key]).length;
  return (
    <>
      <Heading>🚩 Feature flags · production</Heading>
      {FLAGS.map((f) => (
        <Row key={f.key}>
          <Toggle checked={!!on[f.key]} onChange={(v) => setOn((o) => ({ ...o, [f.key]: v }))}>
            {`${f.key} — ${f.about}`}
          </Toggle>
        </Row>
      ))}
      <Text>{`${enabled} of ${FLAGS.length} flags enabled`}</Text>
      <Markdown>{"> Changes apply to new sessions within a minute."}</Markdown>
    </>
  );
}
