# github-ui

Build interactive UIs with real-looking buttons inside GitHub issue/PR comments, using React.

```tsx
function CounterApp() {
  const [count, setCount] = useState(0);
  return (
    <>
      <Text>Count: **{count}**</Text>
      <Button variant="primary" onClick={() => setCount((c) => c + 1)}>
        Increment
      </Button>
    </>
  );
}
```

GitHub strips CSS, `<button>` and `<input>`, so every button is an SVG image wrapped in a link:

```html
<a href="https://your-server/gh-ui/click?…signed…"
  ><picture
    ><source media="(prefers-color-scheme: dark)" srcset="…/button.svg?theme=dark…" />
    <img alt="Increment" src="…/button.svg?theme=light…" /></picture
></a>
```

When someone clicks a button, the browser opens the server's click link. The server checks the link's signature, runs `onClick` and rewrites the comment. It then redirects back to the comment, which reloads with the new state. GitHub's `<picture>` support makes the buttons follow the viewer's light or dark theme.

## Components

`Text`, `Heading`, `Markdown`, `Details`, `Button` (`variant`: `default` | `primary` | `danger`), and `Toggle` (controlled `checked`/`onChange`, drawn as a switch). Consecutive buttons render as one row.

## Preview locally (no GitHub App needed)

`npm run preview` → http://localhost:3100/preview

This uses a fake GitHub and the real server. The comment is rendered by GitHub's markdown API, so the sanitisation is real. Clicks work.

## Running it for real

1. Create a GitHub App:
   - Webhook URL: `https://<host>/api/github/webhooks`, plus a webhook secret.
   - Permissions: **Issues: read & write**, and **Pull requests: read & write** if you want it on PRs.
   - Events: subscribe to **Issue comment**, **Issues** and **Pull request**.
   - Download a private key and install the app on a repo.
2. `GITHUB_APP_ID=… GITHUB_APP_PRIVATE_KEY_PATH=./key.pem GITHUB_WEBHOOK_SECRET=… PUBLIC_URL=https://<host> npm run dev`
3. Either:
   - **Open an issue or PR whose whole description is `/gh-ui counter`**. The bot replaces the description with the UI. This is the smoothest option: the UI sits at the top of the page, so clicks never scroll.
   - **Comment `/gh-ui counter`** on an issue or PR. The bot replies with the UI. After each click, GitHub shows the top of the page for a moment and then smooth-scrolls down to the button.

`PUBLIC_URL` must be reachable from the internet. GitHub's image proxy (camo) fetches the button SVGs from it, and users' browsers open the click links on it.

## Limits

- Each click leaves the page and comes back: about 1.5s from click to updated page, measured on github.com.
- Clicks are anonymous. Links are signed, so they can't be forged, but anyone who can see the comment can click.
- UI state is in memory. After a restart, old UIs answer clicks with a 410 and the server logs an error.
- Mobile app: untested.
