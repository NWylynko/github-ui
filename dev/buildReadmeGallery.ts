// Dev tool: regenerate the README's example gallery (between the gallery markers) from examples/*.tsx and the
// screenshots in docs/examples (made by dev/browser/captureGallery.js). usage: npm run readme-gallery
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { exampleApps } from "../examples/index.ts";

const GALLERY: Record<string, { title: string; file: string; blurb: string }> = {
  "shadcn-release": {
    title: "Release rollout",
    file: "shadcnRelease.tsx",
    blurb:
      "A card, badge, progress bar and icon buttons from a React UI library (shadcn-style here), drawn by `<Rendered>`.",
  },
  "shadcn-analytics": {
    title: "Analytics dashboard",
    file: "shadcnAnalytics.tsx",
    blurb: "Tailwind stat tiles and a gradient bar chart. The range buttons are shadcn buttons too.",
  },
  "shadcn-player": {
    title: "Music player",
    file: "shadcnPlayer.tsx",
    blurb: "Gradients, shadows and icon buttons: anything a browser can draw.",
  },
  poll: {
    title: "Poll",
    file: "poll.tsx",
    blurb: "Anyone who can see the comment can vote: clicks are anonymous links, no write access needed.",
  },
  deploy: {
    title: "Deploy dashboard",
    file: "deployDashboard.tsx",
    blurb: "A markdown table of environments with promote and rollback actions.",
  },
  release: {
    title: "Release checklist",
    file: "releaseChecklist.tsx",
    blurb: "The publish button only appears once every step is ticked off.",
  },
  flags: { title: "Feature flags", file: "featureFlags.tsx", blurb: "A settings panel made of toggles, one per row." },
  todo: { title: "Todo list", file: "todoList.tsx", blurb: "Tick tasks off and clear the completed ones." },
  tictactoe: { title: "Tic-tac-toe", file: "ticTacToe.tsx", blurb: "`Row` and `minWidth` turn buttons into a grid." },
  issues: {
    title: "Paginated table",
    file: "paginatedTable.tsx",
    blurb: "Page through a long list without leaving the comment.",
  },
  wizard: {
    title: "Onboarding wizard",
    file: "onboardingWizard.tsx",
    blurb: "Multi-step flow with selectable options and back/next navigation.",
  },
  incident: {
    title: "Incident tracker",
    file: "incident.tsx",
    blurb: "Acknowledge, step through statuses and keep a collapsible timeline.",
  },
  quiz: { title: "Quiz", file: "quiz.tsx", blurb: "Buttons that change colour to show right and wrong answers." },
  tabs: { title: "Tabs", file: "tabs.tsx", blurb: "Switch between views of a service: prose, tables and code blocks." },
};

// The top of the README shows this example's screenshot next to its complete source, so the two always match.
const HERO = { name: "counter", file: "counter.tsx" };

const missing = Object.keys(exampleApps).filter((n) => n !== HERO.name && !GALLERY[n]);
if (missing.length) throw new Error(`examples with no gallery entry: ${missing.join(", ")}`);
const sections = Object.entries(GALLERY).map(([name, { title, file, blurb }]) => {
  for (const scheme of ["light", "dark"])
    if (!existsSync(`docs/examples/${name}-${scheme}.png`))
      throw new Error(`missing docs/examples/${name}-${scheme}.png — run dev/browser/captureGallery.js`);
  const code = readFileSync(`examples/${file}`, "utf8").trim();
  return `### ${title}

${blurb} Try it: \`/gh-ui ${name}\`

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/examples/${name}-dark.png">
  <img alt="${title} example rendered in a GitHub comment" src="docs/examples/${name}-light.png" width="640">
</picture>

<details><summary>Code: <a href="examples/${file}"><code>examples/${file}</code></a></summary>

\`\`\`tsx
${code}
\`\`\`

</details>`;
});

const hero = `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/examples/${HERO.name}-dark.png">
  <img alt="The counter example rendered in a GitHub comment" src="docs/examples/${HERO.name}-light.png" width="640">
</picture>

That comment is this component, the whole of [\`examples/${HERO.file}\`](examples/${HERO.file}):

\`\`\`tsx
${readFileSync(`examples/${HERO.file}`, "utf8").trim()}
\`\`\``;

// The very top of the README: custom-React examples, each linking to its gallery entry (and code).
const SHOWCASE = ["shadcn-release", "shadcn-analytics", "shadcn-player"];
const themedShot = (name: string, width: number) => `<a href="#${GALLERY[name].title
  .toLowerCase()
  .replace(/[^a-z0-9 -]/g, "")
  .replace(/ /g, "-")}"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/examples/${name}-dark.png">
  <img alt="${GALLERY[name].title}, rendered in a GitHub issue" src="docs/examples/${name}-light.png" width="${width}">
</picture></a>`;
// <p> makes this an HTML block: a line starting with a bare <a> is inline, and markdown splits the <picture> apart.
const showcase = `<p>${themedShot(SHOWCASE[0], 640)}</p>

<table><tr>
<td valign="top" width="50%">${themedShot(SHOWCASE[1], 400)}</td>
<td valign="top" width="50%">${themedShot(SHOWCASE[2], 400)}</td>
</tr></table>

Each of these is a plain React component built from an off-the-shelf UI library, Tailwind and an icon set, as GitHub renders it, buttons and all. Swap in whatever library you use. Click a screenshot for its code, or see [how it works](#bring-your-own-ui-library).`;

/** Replace the text between two marker comments in the README. */
function replaceBetweenMarkers(readme: string, start: string, end: string, content: string) {
  const [before, rest] = readme.split(start);
  if (rest === undefined || !rest.includes(end)) throw new Error(`README.md is missing the markers ${start} … ${end}`);
  return `${before}${start}\n\n${content}\n\n${end}${rest.split(end)[1]}`;
}

let readme = readFileSync("README.md", "utf8");
readme = replaceBetweenMarkers(
  readme,
  "<!-- showcase:start (generated by `npm run readme-gallery`, don't edit by hand) -->",
  "<!-- showcase:end -->",
  showcase,
);
readme = replaceBetweenMarkers(
  readme,
  "<!-- hero:start (generated by `npm run readme-gallery`, don't edit by hand) -->",
  "<!-- hero:end -->",
  hero,
);
const START = "<!-- gallery:start (generated by `npm run readme-gallery`, don't edit by hand) -->";
const END = "<!-- gallery:end -->";
readme = replaceBetweenMarkers(readme, START, END, sections.join("\n\n"));
writeFileSync("README.md", readme);
console.log(`README: hero "${HERO.name}" + gallery of ${sections.length} examples`);
