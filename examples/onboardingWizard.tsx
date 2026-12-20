import { Button, Heading, Markdown, Row, Text, useSavedState } from "../src/index.ts";

const PLANS = ["Hobby", "Team", "Enterprise"];
const REGIONS = ["Sydney", "Frankfurt", "Virginia"];

export function OnboardingWizardApp() {
  const [step, setStep] = useSavedState("step", 1);
  const [plan, setPlan] = useSavedState("plan", "Team");
  const [region, setRegion] = useSavedState<string | null>("region", null);
  const choose = (options: string[], value: string | null, set: (v: string) => void) => (
    <Row>
      {options.map((o) => (
        <Button key={o} variant={o === value ? "primary" : "default"} onClick={() => set(o)}>
          {o === value ? `✓ ${o}` : o}
        </Button>
      ))}
    </Row>
  );
  return (
    <>
      <Heading>{`🧭 Set up your workspace · step ${step} of 3`}</Heading>
      {step === 1 && (
        <>
          <Text>**Pick a plan**</Text>
          {choose(PLANS, plan, setPlan)}
        </>
      )}
      {step === 2 && (
        <>
          <Text>**Where should your data live?**</Text>
          {choose(REGIONS, region, setRegion)}
        </>
      )}
      {step === 3 && (
        <Markdown>{`**All set!**\n\n- Plan: **${plan}**\n- Region: **${region ?? "not chosen"}**`}</Markdown>
      )}
      <Row>
        {step > 1 && <Button onClick={() => setStep((s) => s - 1)}>Back</Button>}
        {step < 3 && (
          <Button variant="primary" onClick={() => setStep((s) => s + 1)}>
            Next
          </Button>
        )}
      </Row>
    </>
  );
}
