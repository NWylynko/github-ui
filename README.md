# github-ui

Build interactive UIs inside GitHub issue/PR comments with React.

```tsx
function CounterApp() {
  const [count, setCount] = useState(0);
  return (
    <>
      <Text>Count: **{count}**</Text>
      <Button onClick={() => setCount((c) => c + 1)}>Increment</Button>
    </>
  );
}
```

renders to

```md
Count: **0**

- [ ] Increment <!-- gh-ui:_ghr_0_ -->
```

Clicking the checkbox edits the comment → GitHub sends `issue_comment.edited` → the server diffs the checkboxes, runs `onClick`, re-renders, and writes the comment back.

## Components

`Text`, `Heading`, `Markdown`, `Button` (fires `onClick`, renders unticked again), `Toggle` (controlled `checked`/`onChange`), `Details`.

## Running it

1. Create a GitHub App: webhook URL `https://<host>/api/github/webhooks`, a webhook secret, permission **Issues: read & write** (and **Pull requests: read & write** for PR comments), subscribe to **Issue comment** events. Download a private key and install the app on a repo.
2. `npm install`
3. `GITHUB_APP_ID=… GITHUB_APP_PRIVATE_KEY_PATH=./key.pem GITHUB_WEBHOOK_SECRET=… npm run dev`
4. Expose the port (e.g. `cloudflared tunnel --url localhost:3000`) and comment `/gh-ui counter` on an issue.

## Limits

- Only users who can edit the comment (repo write access) can tick checkboxes.
- About 1s per click: octokit throttles writes to 1/s as GitHub requests, plus the webhook round trip. Viewers may need to refresh to see the update.
- UI state is in memory. If the server restarts, existing UI comments stop responding, and the server logs an error when they're clicked.
