// Unit tests for the ladybug sync. Run: node --test tests/sync_ladybug.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convert } from "../tools/sync_ladybug.mjs";
import { checkPage, PAGES } from "../tools/csp.mjs";

// A minimal avatar page with every part the sync depends on.
const PAGE = `<!DOCTYPE html><html><head>
<meta charset="utf-8">
<title>Agent Avatar</title>
<style>body{}</style>
</head>
<body><div id="app"></div>
<script>
"use strict";
const $ = (id) => document.getElementById(id);
$("bubble"); $("c");
const params = new URLSearchParams(location.search);
if (params.has("demo")) {
  const script = [
    { type: "run_start", task: "old" },
  ];
} else if (location.protocol === "file:") {
  x();
} else {
  const es = new EventSource("/events");
}
render();
const where = APP ? "the panel" : "the terminal";
if (params.has("debug")) window.__avatar = { a: 1 };
</script>
<script>
"use strict";
fetch("/api/voice/audio");
</script>
</body></html>`;

test("the public copy keeps the scene, forces the QA demo and drops the live connection", () => {
  const out = convert(PAGE);
  assert.match(out, /<title>Ladybug demo<\/title>/);
  assert.match(out, /Check the release candidate before it ships\./);
  assert.match(out, /the release meeting/);
  assert.match(out, /if \(false\) window\.__avatar/);
  assert.doesNotMatch(out, /EventSource|fetch\(|"old"|the terminal/);
});

test("the second script (voice, app API) is not copied", () => {
  assert.doesNotMatch(convert(PAGE), /api\/voice/);
});

test("the CSP is filled in and matches the copy's inline code", () => {
  const out = convert(PAGE);
  assert.match(out, /content="default-src 'none'/);
  assert.deepEqual(checkPage(out, PAGES["site/ladybug.html"]), []);
});

test("Windows line endings in the source are handled", () => {
  assert.match(convert(PAGE.replace(/\n/g, "\r\n")), /release meeting/);
});

test("a changed avatar page fails with a named error instead of a half-converted copy", () => {
  assert.throws(() => convert(PAGE.replace('if (params.has("demo")) {', "if (demoMode) {")), /demo switch/);
  assert.throws(() => convert(PAGE.replace("new EventSource", "new EventSource").replace("render();\n", "draw();\n")), /end of the live branch/);
  assert.throws(() => convert(PAGE.replace('$("c");', '$("c"); $("newPanel");')), /#newPanel/);
  assert.throws(() => convert(PAGE.replace('} else {\n  const es = new EventSource("/events");\n}', "}\nfetch('/x');")), /live branch|network/);
});

test("the published copy is what the sync produces (no hand edits)", { skip: !process.env.LADYBUG_SOURCE && "set LADYBUG_SOURCE to the avatar page to check" }, () => {
  assert.equal(readFileSync("site/ladybug.html", "utf8"), convert(readFileSync(process.env.LADYBUG_SOURCE, "utf8")));
});
