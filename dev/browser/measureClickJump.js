// Run with the browser MCP tool (browser_run_code_unsafe, filename=...). Measures how much the page "jumps" when a
// gh-ui link button is clicked on github.com: where the clicked button was on screen before the click, and
// every animation frame of the landed page (scrollY + the button's on-screen top) for 4s after navigation.
// Navigate the browser to the issue/PR first; tweak CONFIG below if needed.
async (page) => {
  // Measures the issue/PR the browser currently has open (navigate there first).
  const issueUrl = page.url().split(/[?#]/)[0];
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/(issues|pull)\/\d+$/.test(issueUrl)) throw new Error(`open a GitHub issue/PR first, got ${page.url()}`);
  const CONFIG = { issueUrl, label: "Increment", scrollButtonToY: 600, clicks: 3 };
  await page.context().addInitScript(() => {
    if (!location.hostname.endsWith("github.com")) return;
    const samples = (window.__ghUiSamples = []);
    const t0 = performance.now();
    const tick = () => {
      const img =
        [...document.querySelectorAll('a[href*="/gh-ui/click"] img')].find((i) => i.alt === window.__ghUiLabel) ??
        [...document.querySelectorAll('a[href*="/gh-ui/click"] img')][0];
      samples.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(scrollY),
        top: img ? Math.round(img.getBoundingClientRect().top) : null,
        ready: document.readyState[0],
      });
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const results = [];
  await page.goto(`${CONFIG.issueUrl}?measure=${Date.now()}`);
  await page.waitForTimeout(2000);
  for (let i = 0; i < CONFIG.clicks; i++) {
    const loc = page.locator(`a[href*="/gh-ui/click"] img[alt="${CONFIG.label}"]`).first();
    // Put the button where a user might have it: CONFIG.scrollButtonToY px from the top of the viewport.
    await loc.evaluate((img, y) => {
      scrollBy(0, img.getBoundingClientRect().top - y);
    }, CONFIG.scrollButtonToY);
    await page.waitForTimeout(300);
    const before = await loc.evaluate((img) => Math.round(img.getBoundingClientRect().top));
    const prev = page.url();
    const nav = page.waitForURL((u) => u.toString() !== prev, { waitUntil: "commit", timeout: 15000 });
    const tClick = Date.now();
    await loc.click();
    await nav;
    await page.waitForTimeout(4200);
    const samples = await page.evaluate(() => window.__ghUiSamples);
    // Collapse to the frames where something changed.
    const changes = samples.filter((s, j) => j === 0 || s.y !== samples[j - 1].y || s.top !== samples[j - 1].top);
    const final = samples[samples.length - 1];
    results.push({
      url: page.url().replace(CONFIG.issueUrl, ""),
      clickToCommitMs: Date.now() - tClick - 4200,
      buttonTopBefore: before,
      buttonTopFinal: final.top,
      positionChanges: changes.length - 1,
      timeline: changes.map((s) => `${s.t}ms y=${s.y} top=${s.top} ${s.ready}`),
    });
  }
  return results;
}
