// What a visitor's browser fetches for a page, and how long it keeps it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("no style or font of a page comes from another host", () => {
  const files = globSync("src/**/*.{css,astro}");
  assert.ok(files.length > 50);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(
      text,
      /(?:@import\s*|url\(\s*)["']?(?:https?:)?\/\/|<link\b[^>]*rel="(?:stylesheet|preconnect|preload)"[^>]*href="(?:https?:)?\/\//i,
      `${file} asks another host for a style or font`,
    );
  }
});

test("a page is readable without JavaScript: the server writes the dark theme, and the script in the head can undo it", () => {
  const layout = readFileSync("src/layouts/MainLayout.astro", "utf8");
  const tag = layout.match(/<html\n[\s\S]*?\n>/)[0];
  // the page is painted dark before any script ran, so its text has to be light by then
  assert.match(tag, /data-theme="dark"/);
  assert.match(tag, /class:list=\{\["dark /);
  assert.match(layout, /classList\.toggle\("dark", theme === "dark"\)/);
  assert.match(layout, /dataset\.theme = theme/);
});

test("a rule for many addresses says nothing about their type: it would also count for the page that says an address does not exist", () => {
  const rules = readFileSync("public/_headers", "utf8")
    .split("\n")
    .filter((line) => /^\S/.test(line) && !line.startsWith("#"));
  assert.ok(rules.includes("/rss.xml"));
  const text = readFileSync("public/_headers", "utf8");
  for (const rule of rules.filter((line) => /[*:]/.test(line))) {
    const [headers] = text
      .split(`\n${rule}\n`)
      .at(-1)
      .split(/\n(?! )/);
    assert.doesNotMatch(headers, /Content-Type:/i, rule);
  }
});

test("browsers keep a file for a year only when its name follows its content", () => {
  const rules = readFileSync("public/_headers", "utf8").split(/\n(?=\/)/);
  const forever = rules
    .filter((rule) => /max-age=31536000, immutable/.test(rule))
    .map((rule) => rule.split("\n", 1)[0]);
  // Astro names its files after their content, and so does content-pictures.mjs.
  assert.deepEqual(forever, [
    "/_astro/*",
    "/pictures/*",
    "/resource-favicons/*",
  ]);

  const folder = "public/resource-favicons";
  for (const name of readdirSync(folder)) {
    const content = readFileSync(`${folder}/${name}`);
    const hash = createHash("sha256").update(content).digest("hex");
    const named = name.match(/-([0-9a-f]{16})\.png$/)?.[1];
    assert.equal(named, hash.slice(0, 16), `${name}: not its content's hash`);
  }
});
