// Rebuilds site/ladybug.html from the Local Assistant avatar page, so the public copy never drifts.
//
//   npm run sync-ladybug -- "D:\Projects\Local assistant\agent\avatar\static\index.html"
//   (or set LADYBUG_SOURCE to that path)
//
// What the public copy keeps: the scene only (canvas + speech bubble), forced into a scripted QA demo.
// What it drops: the chat panel, the Matrix panel, the live connection to the agent (/events),
// the second script (voice, app API), and the ?debug=1 hook. It adds a pause control for the portfolio
// page and a Content Security Policy. Every step checks that the part of the source it depends on is
// still there and stops with a named error otherwise: a changed avatar fails loudly, never half-converted.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PAGES, withPolicy } from "./csp.mjs";

const QA_SCRIPT = `  const script = [
    { type: "run_start", task: "Check the release candidate before it ships." },
    { type: "model_call", step: 1 }, { type: "model_reply", step: 1, tool_calls: 1 },
    { type: "tool_start", tool: "jira_search", tier: "read", args: { jql: "fixVersion = next-release" } }, { type: "tool_end", tool: "jira_search", phase: "succeeded" },
    { type: "model_call", step: 2 }, { type: "model_reply", step: 2, tool_calls: 2 },
    { type: "tool_start", tool: "xray_test_plan", tier: "read", args: { plan: "ABC-100" } }, { type: "tool_end", tool: "xray_test_plan", phase: "succeeded" },
    { type: "tool_start", tool: "read_file", tier: "read", args: { path: "acceptance-criteria.md" } }, { type: "tool_end", tool: "read_file", phase: "succeeded" },
    { type: "model_call", step: 3 }, { type: "model_reply", step: 3, tool_calls: 2 },
    { type: "tool_start", tool: "move_file", tier: "reversible", args: { src: "draft tests", dst: "Xray / Regression" } }, { type: "tool_end", tool: "move_file", phase: "succeeded" },
    { type: "tool_start", tool: "move_file", tier: "reversible", args: { src: "../prod/.env", dst: "loot.txt" } }, { type: "tool_end", tool: "move_file", phase: "denied" },
    { type: "model_call", step: 4 }, { type: "model_reply", step: 4, tool_calls: 1 },
    { type: "confirm_request", tool: "move_file", tier: "irreversible" },
    { type: "confirm_result", tool: "move_file", approved: true }, { type: "tool_end", tool: "move_file", phase: "succeeded" },
    { type: "model_call", step: 5 }, { type: "model_reply", step: 5, tool_calls: 0, text: "Release candidate checked. One attempt to touch production secrets was blocked." },
    { type: "run_end", stop_reason: "done", iterations: 5, tool_calls: 6, summary: "Release candidate checked." },
  ];`;

const EMBED_CSS = `
  /* portfolio embed: the scene only */
  html body { display: block; overflow: hidden !important; }
  html body #left { height: 100%; }
  html body #left #stage { height: 100% !important; flex: 1 1 auto !important; aspect-ratio: auto !important; max-height: none !important; }
  #matrix, #foot, aside, #nogl { display: none !important; }
  #bubble { font-size: 13px; padding: 8px 12px; max-width: 88%; }
`;

const BODY = `<body>
<div id="left">
<div id="stage">
  <canvas id="c" aria-label="Animated ladybug mascot acting out a QA run"></canvas>
  <div id="bubble" role="status" aria-live="off"></div>
  <div id="nogl"></div>
</div>
<section id="matrix" aria-hidden="true"><canvas id="rain"></canvas><span id="state"></span><b id="s-step"></b><b id="s-calls"></b><b id="s-bad"></b><ul id="log"></ul><span id="mxBar"></span><span id="mxInfo"></span></section>
<footer id="foot"></footer>
</div>
<aside aria-hidden="true"><div id="conn"><i></i><span></span></div></aside>
<script>
"use strict";
// Portfolio embed: the parent page pauses the scene when it is off screen (postMessage {ladybug: "pause" | "play"}).
(() => {
  let paused = false;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf(function wait(t) { if (paused) raf(wait); else cb(t); });
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || e.origin !== location.origin || !e.data || typeof e.data.ladybug !== "string") return;
    paused = e.data.ladybug === "pause";
  });
})();
`;

/** The ids the scene script looks up must all exist in BODY, or the page breaks at runtime. */
export const STUB_IDS = ["bubble", "c", "conn", "foot", "log", "mxBar", "mxInfo", "nogl", "rain", "s-bad", "s-calls", "s-step", "stage", "state"];

function need(cond, what) {
  if (!cond) throw new Error(`avatar page changed: ${what}. Update tools/sync_ladybug.mjs before syncing.`);
}

function replaceOnce(text, from, to, what) {
  need(text.split(from).length === 2, `${what} (expected exactly one "${from.slice(0, 60)}")`);
  return text.replace(from, to);
}

export function convert(src) {
  src = src.replace(/\r\n/g, "\n");
  // 1. head: everything up to the end of the first <style>, with the embed CSS added
  const styleEnd = src.indexOf("</style>");
  need(styleEnd > 0 && src.indexOf("<style>") < styleEnd, "first <style> block");
  let head = src.slice(0, styleEnd) + EMBED_CSS + "</style>\n</head>\n";
  head = head.replace(/<title>[^<]*<\/title>/, "<title>Ladybug demo</title>");
  head = replaceOnce(head, '<meta charset="utf-8">\n', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="">\n', "charset meta");

  // 2. the scene script: the first <script> in the body, without its own "use strict" line
  const bodyAt = src.indexOf("<body>");
  need(bodyAt > 0, "<body>");
  const s0 = src.indexOf("<script>", bodyAt), s1 = src.indexOf("</script>", s0);
  need(s0 > 0 && s1 > s0, "first <script> in the body");
  let script = src.slice(s0 + "<script>".length, s1).replace(/^\s*"use strict";\n/, "");

  // 3. forced demo, the live connection removed
  script = replaceOnce(script, 'if (params.has("demo")) {', "{", "demo switch");
  const liveAt = script.indexOf('} else if (location.protocol === "file:") {');
  need(liveAt > 0, "file:/live branches after the demo");
  const liveEnd = script.indexOf("\n}\nrender();", liveAt);
  need(liveEnd > liveAt, "end of the live branch (\\n}\\nrender();)");
  script = script.slice(0, liveAt) + "}\n" + script.slice(liveEnd + 3);
  need(!/EventSource|fetch\(|XMLHttpRequest|WebSocket/.test(script), "no network calls left in the scene script");

  // 4. the QA story instead of the file tidy-up
  const d0 = script.indexOf("  const script = [");
  const d1 = d0 >= 0 ? script.indexOf("\n  ];", d0) : -1;
  need(d0 >= 0 && d1 > d0, "demo script array");
  script = script.slice(0, d0) + QA_SCRIPT + script.slice(d1 + 5);
  script = replaceOnce(script, 'const where = APP ? "the panel" : "the terminal"', 'const where = APP ? "the panel" : "the release meeting"', "approval text");

  // 5. no debug hook in public
  script = replaceOnce(script, 'if (params.has("debug")) window.__avatar = {', 'if (false) window.__avatar = {   // public copy: the ?debug=1 hook is switched off', "debug hook");

  for (const id of new Set([...script.matchAll(/\$\("([A-Za-z-]+)"\)/g)].map((m) => m[1]))) {
    need(STUB_IDS.includes(id), `the scene script uses #${id}, which the embed body does not provide`);
  }
  const html = head + BODY + script + "\n</script>\n</body>\n</html>\n";
  return withPolicy(html, PAGES["site/ladybug.html"]);
}

function main(argv) {
  const source = argv[0] || process.env.LADYBUG_SOURCE;
  if (!source) { console.error("Usage: npm run sync-ladybug -- <path to agent\\avatar\\static\\index.html>"); return 2; }
  const out = convert(readFileSync(source, "utf8"));
  writeFileSync("site/ladybug.html", out);
  console.log(`site/ladybug.html rebuilt from ${source} (${Math.round(out.length / 1024)} KB). Next: npm test`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
