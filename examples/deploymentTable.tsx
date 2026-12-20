// <DeploymentTable service="api-gateway" env="production" limit={5} /> in any PR, issue or comment.
import { Button, Heading, Markdown, Row, Text, useSavedState } from "../src/index.ts";

type Env = "staging" | "production";
type Deployment = { version: string; env: Env; status: "live" | "replaced" | "rolled back"; when: string };

const HISTORY: Deployment[] = [
  { version: "v1.9.0", env: "staging", status: "live", when: "12 min ago" },
  { version: "v1.8.2", env: "production", status: "live", when: "2 days ago" },
  { version: "v1.8.2", env: "staging", status: "replaced", when: "2 days ago" },
  { version: "v1.8.1", env: "production", status: "replaced", when: "6 days ago" },
  { version: "v1.8.0", env: "production", status: "replaced", when: "2 weeks ago" },
];
const STATUS = { live: "🟢 live", replaced: "⚪ replaced", "rolled back": "🔴 rolled back" };

export function DeploymentTableApp({
  service = "api-gateway",
  env,
  limit = 5,
}: {
  service?: string;
  env?: string;
  limit?: number;
}) {
  const [deploys, setDeploys] = useSavedState<Deployment[]>("deploys", HISTORY);
  if (env !== undefined && env !== "staging" && env !== "production")
    return <Text>{`⚠️ \`env\` should be "staging" or "production", not "${env}".`}</Text>;

  const live = (e: Env) => deploys.find((d) => d.env === e && d.status === "live");
  const staging = live("staging");
  const production = live("production");
  // The newest earlier production version (rolling back twice keeps going back in history).
  const previous = deploys.find(
    (d) => d.env === "production" && d.status === "replaced" && d.version !== production?.version,
  );

  const deploy = (version: string, to: Env, oldStatus: Deployment["status"]) =>
    setDeploys((ds) => [
      { version, env: to, status: "live", when: "just now" },
      ...ds.map((d) => (d.env === to && d.status === "live" ? { ...d, status: oldStatus } : d)),
    ]);

  const rows = deploys.filter((d) => !env || d.env === env).slice(0, limit);
  const table = [
    "| Version | Environment | Status | When |",
    "|---|---|---|---|",
    ...rows.map((d) => `| \`${d.version}\` | ${d.env} | ${STATUS[d.status]} | ${d.when} |`),
  ].join("\n");

  return (
    <>
      <Heading>{`🚀 ${service} deployments${env ? ` · ${env}` : ""}`}</Heading>
      <Markdown>{table}</Markdown>
      <Row>
        {staging && staging.version !== production?.version && (
          <Button variant="primary" onClick={() => deploy(staging.version, "production", "replaced")}>
            {`Promote ${staging.version} → production`}
          </Button>
        )}
        {previous && (
          <Button variant="danger" onClick={() => deploy(previous.version, "production", "rolled back")}>
            {`Roll back production to ${previous.version}`}
          </Button>
        )}
      </Row>
    </>
  );
}
