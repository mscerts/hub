// The site's theme (`@theme` in src/assets/styles/global.css) starts with `--color-*: initial`, so only the colours
// it lists exist. A class such as `bg-slate-50` that names one of Tailwind's own colours is then left out of the
// styles without a word, and the element keeps no colour at all (the banner of minor study guide changes had none
// until December 2026). Every colour class in src/ has to name a colour of the theme. Offline.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const src = join(root, "src");

/** The families of Tailwind's own palette (node_modules/tailwindcss/theme.css). */
const TAILWIND =
  "amber|blue|cyan|emerald|fuchsia|gray|green|indigo|lime|mauve|mist|neutral|olive|orange|pink|purple|red|rose|sky|slate|stone|taupe|teal|violet|yellow|zinc";
const UTILITIES =
  "accent|bg|border(?:-[belrstxy])?|caret|decoration|divide|fill|from|inset-ring|inset-shadow|outline|placeholder|ring|ring-offset|shadow|stroke|text|to|via";
const COLOR_CLASS = new RegExp(
  `(?<![\\w-])(?:${UTILITIES})-((?:${TAILWIND})-\\d{2,3})(?![\\w-])`,
  "g",
);

/** The colours the theme defines, by name ("neutral-50"). */
function themeColors(css) {
  const theme = css.match(/@theme\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(theme, /--color-\*:\s*initial/, "the theme drops the palette");
  return new Set(
    [...theme.matchAll(/--color-([a-z]+-\d{2,3})\s*:/g)].map((m) => m[1]),
  );
}

/** `[class, colour]` of every colour class of a text whose colour the theme does not have. */
const unknownColors = (text, colors) =>
  [...text.matchAll(COLOR_CLASS)]
    .filter((m) => !colors.has(m[1]))
    .map((m) => m[0]);

test("the search finds a colour the theme lacks, whatever stands before the class, and nothing else", () => {
  const colors = new Set(["neutral-50", "neutral-900"]);
  const found = (text) => unknownColors(text, colors);
  assert.deepEqual(found('class="bg-slate-50 dark:hover:text-slate-900/50"'), [
    "bg-slate-50",
    "text-slate-900",
  ]);
  assert.deepEqual(found("border-l-rose-500 fill-teal-300"), [
    "border-l-rose-500",
    "fill-teal-300",
  ]);
  assert.deepEqual(
    found("bg-neutral-50 dark:bg-neutral-900/50 -translate-x-10 text-sm"),
    [],
  );
});

test("every colour class of the site names a colour of the theme", () => {
  const colors = themeColors(
    readFileSync(join(src, "assets/styles/global.css"), "utf8"),
  );
  assert.ok(colors.size > 50, "the theme's colours were read");
  const problems = [];
  for (const entry of readdirSync(src, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.(?:astro|css|mdx?|mjs|ts)$/.test(entry.name))
      continue;
    const file = join(entry.parentPath, entry.name);
    for (const name of unknownColors(readFileSync(file, "utf8"), colors))
      problems.push(`${relative(root, file)}: ${name}`);
  }
  assert.deepEqual([...new Set(problems)], []);
});
