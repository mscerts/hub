// The tables of the docs pages (src/components/docs/DocsShell.astro). On a phone a table with four or more columns
// scrolls sideways, and its right edge fades out while there is more to see. The fade is an animation that follows the
// scroll position, and the build broke it without a word: Lightning CSS folds "animation-timeline" into the
// "animation" shorthand, which no browser accepts there, so the whole rule was dropped (found on 2026-12-25).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = readFileSync(
  join(root, "src/components/docs/DocsShell.astro"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

test("the fade of a table that scrolls is written so that the build keeps it", () => {
  const rule = source.match(
    /\.docs-table-wrapper\)\s*\{([^}]*animation-timeline[^}]*)\}/,
  )?.[1];
  assert.ok(rule, "the rule with the scroll timeline was not found");
  for (const name of ["name", "timing-function", "fill-mode", "timeline"])
    assert.match(rule, new RegExp(`(^|[\\s;])animation-${name}:`));
  assert.doesNotMatch(
    rule,
    /(^|[\s;])animation:/,
    'write the parts of the animation one by one: the minifier adds the timeline to the "animation" shorthand, and browsers drop that rule',
  );
});

test("only a phone's table gets a width of its own", () => {
  const widths = [...source.matchAll(/min-width:\s*40rem/g)];
  assert.equal(widths.length, 1);
  assert.doesNotMatch(source, /min-width:\s*max-content/);
});
