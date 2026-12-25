// The landing page on a phone (src/components/sections/landing/QuickLinksCenter.astro). A grid that has no columns of
// its own gets one that is as wide as the longest line that can't wrap: from November 16 to December 25, 2026 one
// long voucher title made the page 532 px wide on every phone, and headings and badges were cut off on the right.
// "grid-cols-1" is minmax(0, 1fr), a column that never grows past its container, so a long title is shortened instead.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = readFileSync(
  join(root, "src/components/sections/landing/QuickLinksCenter.astro"),
  "utf8",
);

/** The class lists of an .astro file that make an element a grid. */
const grids = (text) =>
  [...text.matchAll(/class="([^"]*)"/g)]
    .map(([, value]) => value.split(/\s+/))
    .filter((classes) => classes.includes("grid"));

test("no grid of the landing page can grow past a phone's screen", () => {
  const all = grids(source);
  assert.ok(all.length >= 3, "the grids of the landing page were not found");
  for (const classes of all)
    assert.ok(
      classes.some((name) => /^grid-cols-\d+$/.test(name)),
      `"${classes.join(" ")}" has no columns on a phone: add grid-cols-1, or a line that can't wrap makes the page wider than the screen`,
    );
});

test("a long voucher title is shortened, its badge is not", () => {
  assert.match(
    source,
    /<span class="min-w-0 truncate">\{voucher\.data\.title\}<\/span>/,
  );
  assert.match(source, /class=\{`shrink-0 rounded-full/);
});
