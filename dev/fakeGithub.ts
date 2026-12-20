// Fake GitHub REST API: just enough for a GitHub App to read and edit issue comments and issue/PR bodies, and check
// a user's permission. createComment/createIssue stand in for people writing posts.
import http from "node:http";
import crypto from "node:crypto";
export type FakeComment = { id: number; body: string; issue: number; owner: string; repo: string; html_url: string };
export type FakeIssue = { number: number; body: string; html_url: string };
/** commentHtmlUrl lets the preview tool send click redirects back to its own page instead of github.com. */
export async function startFakeGithub(
  commentHtmlUrl = (o: string, r: string, issue: string, id: number) =>
    `https://github.com/${o}/${r}/issues/${issue}#issuecomment-${id}`,
) {
  const comments = new Map<number, FakeComment>();
  // Issue and PR bodies, keyed "owner/repo#number" (PRs are issues for body edits, like on GitHub).
  const issues = new Map<string, FakeIssue>();
  // Repo permission per user login ("admin" | "maintain" | "write" | "triage" | "read" | "none"); default "write".
  const permissions = new Map<string, string>();
  let nextId = 1000;
  const writes: string[] = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url!, "http://x");
    let m;
    const send = (s: number, j: unknown) => {
      res.writeHead(s, { "content-type": "application/json" });
      res.end(JSON.stringify(j));
    };
    if (req.method === "POST" && (m = url.pathname.match(/^\/app\/installations\/(\d+)\/access_tokens$/)))
      return send(201, { token: "ghs_fake", expires_at: new Date(Date.now() + 36e5).toISOString() });
    if (req.method === "POST" && (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/comments$/))) {
      const id = nextId++;
      const html_url = commentHtmlUrl(m[1], m[2], m[3], id);
      const c = { id, body: body.body, issue: +m[3], owner: m[1], repo: m[2], html_url };
      comments.set(c.id, c);
      writes.push(`create ${c.id}`);
      return send(201, c);
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/))) {
      const issue = issues.get(`${m[1]}/${m[2]}#${m[3]}`);
      return issue ? send(200, issue) : send(404, { message: "Not Found" });
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/issues\/comments\/(\d+)$/))) {
      const c = comments.get(+m[3]);
      return c ? send(200, c) : send(404, { message: "Not Found" });
    }
    if (
      req.method === "GET" &&
      (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/collaborators\/([^/]+)\/permission$/))
    ) {
      const permission = permissions.get(m[3]) ?? "write";
      return send(200, { permission, user: { login: m[3] } });
    }
    if (req.method === "PATCH" && (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/))) {
      const key = `${m[1]}/${m[2]}#${m[3]}`;
      const issue = issues.get(key);
      if (!issue) return send(404, { message: "Not Found" });
      issue.body = body.body;
      writes.push(`update issue ${key}`);
      return send(200, { number: +m[3], body: issue.body });
    }
    if (req.method === "PATCH" && (m = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/issues\/comments\/(\d+)$/))) {
      const c = comments.get(+m[3]);
      if (!c) return send(404, { message: "Not Found" });
      c.body = body.body;
      writes.push(`update ${c.id}`);
      return send(200, c);
    }
    send(404, { message: `fake github: unhandled ${req.method} ${url.pathname}` });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const baseUrl = `http://localhost:${(server.address() as any).port}`;
  /** A person writes a comment (no webhook is sent; the caller sends it). */
  function createComment(owner: string, repo: string, issue: number, body: string): FakeComment {
    const id = nextId++;
    const c = { id, body, issue, owner, repo, html_url: commentHtmlUrl(owner, repo, String(issue), id) };
    comments.set(id, c);
    return c;
  }
  /** A person opens an issue or PR with this description. */
  function createIssue(owner: string, repo: string, number: number, body: string): FakeIssue {
    const issue = { number, body, html_url: `https://github.com/${owner}/${repo}/issues/${number}` };
    issues.set(`${owner}/${repo}#${number}`, issue);
    return issue;
  }
  return {
    baseUrl,
    comments,
    issues,
    permissions,
    writes,
    createComment,
    createIssue,
    close: () => new Promise((r) => server.close(r)),
  };
}
export function makePrivateKey() {
  return crypto
    .generateKeyPairSync("rsa", { modulusLength: 2048 })
    .privateKey.export({ type: "pkcs1", format: "pem" })
    .toString();
}
