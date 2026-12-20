import { Button, Heading, Text, Toggle, Row, useSavedState } from "../src/index.ts";

const STEPS = ["Changelog written", "CI green on main", "Docs updated", "Migration tested on staging"];

export function ReleaseChecklistApp() {
  const [done, setDone] = useSavedState<Record<string, boolean>>("done", {
    "Changelog written": true,
    "CI green on main": true,
  });
  const [published, setPublished] = useSavedState("published", false);
  const remaining = STEPS.filter((s) => !done[s]).length;
  if (published) return <Heading>🎉 v2.0.0 is out!</Heading>;
  return (
    <>
      <Heading>📦 Release v2.0.0</Heading>
      {STEPS.map((step) => (
        <Row key={step}>
          <Toggle checked={!!done[step]} onChange={(v) => setDone((d) => ({ ...d, [step]: v }))}>
            {step}
          </Toggle>
        </Row>
      ))}
      {remaining === 0 ? (
        <Button variant="primary" onClick={() => setPublished(true)}>
          Publish release
        </Button>
      ) : (
        <Text>{`_${remaining} step${remaining === 1 ? "" : "s"} left before you can publish._`}</Text>
      )}
    </>
  );
}
