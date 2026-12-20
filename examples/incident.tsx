import { Button, Details, Heading, Markdown, Row, Text, useSavedState } from "../src/index.ts";

const STAGES = ["🔴 Investigating", "🟠 Identified", "🟡 Monitoring", "🟢 Resolved"];

export function IncidentApp() {
  const [stage, setStage] = useSavedState("stage", 0);
  const [timeline, setTimeline] = useSavedState("timeline", ["**09:12** Alert: checkout error rate above 5%"]);
  const [ackedBy, setAckedBy] = useSavedState<string | null>("ackedBy", null);
  const advance = () => {
    setTimeline((t) => [...t, `**${["09:20", "09:41", "10:05"][stage] ?? "10:30"}** Moved to ${STAGES[stage + 1]}`]);
    setStage((s) => Math.min(s + 1, STAGES.length - 1));
  };
  return (
    <>
      <Heading>{`🚨 INC-142 · Checkout errors · ${STAGES[stage]}`}</Heading>
      <Text>{ackedBy ? `On call: **${ackedBy}**` : "_Nobody has acknowledged this yet._"}</Text>
      <Row>
        {!ackedBy && (
          <Button variant="danger" onClick={() => setAckedBy("@oncall-payments")}>
            Acknowledge
          </Button>
        )}
        {stage < STAGES.length - 1 && (
          <Button variant="primary" onClick={advance}>{`Move to ${STAGES[stage + 1]}`}</Button>
        )}
      </Row>
      <Details summary={`Timeline (${timeline.length})`}>
        <Markdown>{timeline.map((t) => `- ${t}`).join("\n")}</Markdown>
      </Details>
    </>
  );
}
