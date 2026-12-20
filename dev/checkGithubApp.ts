// Debug tool: verify a GitHub App id + private key pair and show its webhook config and installations.
import { App } from "octokit";
import { readFileSync } from "node:fs";
const app = new App({ appId: process.argv[2], privateKey: readFileSync(process.argv[3], "utf8") });
const { data } = await app.octokit.request("GET /app");
if (!data) throw new Error("GET /app returned no app — check the app id and key");
console.log("app:", data.slug, "| events:", data.events.join(","), "| perms:", JSON.stringify(data.permissions));
const hook = await app.octokit.request("GET /app/hook/config");
console.log("webhook url:", hook.data.url, "| secret set:", !!hook.data.secret);
for await (const { installation } of app.eachInstallation.iterator()) {
  const repos = [];
  for await (const { repository } of app.eachRepository.iterator({ installationId: installation.id }))
    repos.push(`${repository.full_name}${repository.private ? " (private)" : " (public)"}`);
  console.log(`installation ${installation.id} on ${installation.account?.login}:`, repos.join(", "));
}
