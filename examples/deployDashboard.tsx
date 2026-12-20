import { Button, Heading, Markdown, Row, Text, useSavedState } from "../src/index.ts";

type Env = { version: string; status: string };

export function DeployDashboardApp() {
  const [envs, setEnvs] = useSavedState<Record<"staging" | "production", Env>>("envs", {
    staging: { version: "v1.8.0", status: "🟢 healthy" },
    production: { version: "v1.7.2", status: "🟢 healthy" },
  });
  const [log, setLog] = useSavedState<string[]>("log", ["`v1.8.0` deployed to staging"]);
  const promote = () => {
    setEnvs((e) => ({ ...e, production: { ...e.staging } }));
    setLog((l) => [`\`${envs.staging.version}\` promoted to production`, ...l]);
  };
  const rollback = () => {
    setEnvs((e) => ({ ...e, production: { version: "v1.7.1", status: "🟡 rolled back" } }));
    setLog((l) => ["production rolled back to `v1.7.1`", ...l]);
  };
  return (
    <>
      <Heading>🚀 Deployments</Heading>
      <Markdown>
        {`| Environment | Version | Status |\n|---|---|---|\n` +
          Object.entries(envs)
            .map(([name, e]) => `| ${name} | \`${e.version}\` | ${e.status} |`)
            .join("\n")}
      </Markdown>
      <Row>
        <Button variant="primary" onClick={promote}>
          Promote staging → production
        </Button>
        <Button variant="danger" onClick={rollback}>
          Roll back production
        </Button>
      </Row>
      <Text>{`**Last action:** ${log[0]}`}</Text>
    </>
  );
}
