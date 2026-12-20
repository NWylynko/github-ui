// Dev tool: after a server restart, mark an orphaned gh-ui comment as expired so nobody clicks its dead buttons.
// usage: node --import tsx dev/expireUiComment.ts <appId> <keyPath> <owner/repo> <commentId>
import { App } from "octokit";
import { readFileSync } from "node:fs";

const [appId, keyPath, fullName, commentId] = process.argv.slice(2);
const [owner, repo] = fullName.split("/");
const app = new App({ appId, privateKey: readFileSync(keyPath, "utf8") });
const { data: installation } = await app.octokit.rest.apps.getRepoInstallation({ owner, repo });
const octokit = await app.getInstallationOctokit(installation.id);
const { data } = await octokit.rest.issues.updateComment({
  owner,
  repo,
  comment_id: Number(commentId),
  body: "_This gh-ui UI expired when its server restarted. Use the newest one below._",
});
console.log("expired", data.html_url);
