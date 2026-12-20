// Run with the browser MCP tool (browser_run_code_unsafe, filename=...) while `npm run preview` is up.
// Clicks each example into an interesting state (real clicks through the real server), then screenshots every
// comment card in light and dark into docs/examples/<name>-{light,dark}.png for the README gallery.
async (mcpPage) => {
  // Retina-quality screenshots: a fresh context at 2x device pixels, card-sized viewport.
  const context = await mcpPage.context().browser().newContext({ deviceScaleFactor: 2, viewport: { width: 860, height: 1000 } });
  const page = await context.newPage();
  const OUT = "/workspace/.adm/catalog/nwylynko/github-ui/docs/examples";
  const BASE = "http://localhost:3100/preview";
  const CLICKS = {
    Counter: ["Increment", "Increment", "Increment", "Loud mode"],
    DeploymentTable: [], // the starting state shows both buttons
    Poll: ["Vote Node", "Vote Node", "Vote Deno"],
    DeployDashboard: ["Promote staging → production"],
    ReleaseChecklist: ["Docs updated"],
    FeatureFlags: ["new-checkout — Redesigned checkout flow"],
    TodoList: ["Fix token refresh race"],
    TicTacToe: [{ cell: 1 }, { cell: 2 }],
    PaginatedTable: ["Next →"],
    OnboardingWizard: ["Next", "Frankfurt"],
    Incident: ["Acknowledge", "Move to 🟠 Identified"],
    Quiz: ["410"],
    Tabs: ["Metrics"],
    ReleaseRollout: ["Promote to Canary 5%"],
    AnalyticsDashboard: ["30d"],
    MusicPlayer: ["Like"],
  };
  const ONLY = null; // e.g. ["MusicPlayer"] to recapture just some examples
  const done = [];
  for (const [name, clicks] of Object.entries(CLICKS).filter(([n]) => !ONLY || ONLY.includes(n))) {
    await page.goto(`${BASE}/${name}`);
    for (const click of clicks) {
      const links = page.locator('.gh-comment a[href*="/gh-ui/click"]');
      const target = typeof click === "string" ? page.locator(`.gh-comment a[href*="/gh-ui/click"]:has(img[alt="${click}"])`) : links.nth(click.cell); // tic-tac-toe cells are the first 9 links
      const prev = page.url();
      await Promise.all([page.waitForURL((u) => u.toString() !== prev, { timeout: 15000 }), target.first().click()]);
    }
    await page.goto(`${BASE}/${name}`);
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
      await page.locator(".gh-comment").first().screenshot({ path: `${OUT}/${name}-${scheme}.png`, scale: "device" });
    }
    done.push(name);
  }
  await context.close();
  return done;
}
