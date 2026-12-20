// Dev tool: print a short-lived (1h) installation token for the app, e.g. as GITHUB_TOKEN for `npm run preview`.
// usage: node --import tsx dev/printInstallationToken.ts <appId> <keyPath> <owner/repo>
import { App } from "octokit";
import { readFileSync } from "node:fs";

const [appId, keyPath, fullName] = process.argv.slice(2);
const [owner, repo] = fullName.split("/");
const app = new App({ appId, privateKey: readFileSync(keyPath, "utf8") });
const { data: installation } = await app.octokit.rest.apps.getRepoInstallation({ owner, repo });
const { data } = await app.octokit.rest.apps.createInstallationAccessToken({ installation_id: installation.id });
console.log(data.token);
