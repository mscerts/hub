// The site's theme (`@theme` in src/assets/styles/global.css) starts with `--color-*: initial`, so only the colours
// it lists exist. A class such as `bg-slate-50` that names one of Tailwind's own colours is then left out of the
// styles without a word, and the element keeps no colour at all (the banner of minor study guide changes had none
// until December 2026). Every colour class in src/ has to name a colour of the theme.
//
// Small text in the light theme needs a contrast of 4.5 to 1 with the page's background (WCAG 2.2, 1.4.3). The grey
// `text-neutral-500` has 3.2 there, so it only stands behind a prefix such as `dark:`; `text-neutral-600` has 5.4.
// Offline.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";
import { del, ins } from "../../src/utils/guide-changes/render.mjs";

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

/** Every source file of src/ with its text. */
function* sources(extensions) {
  for (const entry of readdirSync(src, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !extensions.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    yield [relative(root, file), readFileSync(file, "utf8")];
  }
}

/** The relative luminance (WCAG) of a colour as global.css writes it: "#cbd6df" or "oklch(0.448 0.119 151.328)". */
function luminance(value) {
  const hex = value.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  let rgb;
  if (hex) {
    rgb = hex.slice(1).map((part) => {
      const v = parseInt(part, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
  } else {
    const [l, c, h] = value
      .match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/)
      .slice(1)
      .map(Number);
    const a = c * Math.cos((h * Math.PI) / 180);
    const b = c * Math.sin((h * Math.PI) / 180);
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    rgb = [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ].map((v) => Math.min(1, Math.max(0, v)));
  }
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** The contrast of two colours, from 1 to 21. */
function contrast(one, other) {
  const [light, dark] = [luminance(one), luminance(other)].sort(
    (a, b) => b - a,
  );
  return (light + 0.05) / (dark + 0.05);
}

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
  for (const [file, text] of sources(/\.(?:astro|css|mdx?|mjs|ts)$/))
    for (const name of unknownColors(text, colors))
      problems.push(`${file}: ${name}`);
  assert.deepEqual([...new Set(problems)], []);
});

test("small grey text and the marked words of a change page can be read in the light theme", () => {
  const css = readFileSync(join(src, "assets/styles/global.css"), "utf8");
  const page = css.match(/:root\s*\{[^}]*--nb-background:\s*([^;]+);/)[1];
  const color = (name) =>
    css.match(new RegExp(`--color-${name}:\\s*([^;]+);`))[1];
  assert.ok(Math.abs(contrast("#ffffff", "#000000") - 21) < 0.01);
  assert.ok(contrast(color("neutral-500"), page) < 4.5);

  const classesOf = (html) =>
    html
      .match(/class="([^"]*)"/)[1]
      .split(" ")
      .flatMap((name) => name.match(/^text-([a-z]+-\d{2,3})$/)?.[1] ?? []);
  const marked = [ins("new"), del("old")].map(classesOf);
  assert.deepEqual(
    marked.map((names) => names.length),
    [1, 1],
  );
  for (const name of ["neutral-600", ...marked.flat()])
    assert.ok(
      contrast(color(name), page) >= 4.5,
      `text-${name} has ${contrast(color(name), page).toFixed(1)} to 1`,
    );

  const pale = [];
  for (const [file, text] of sources(/\.(?:astro|mdx?|mjs|ts)$/))
    if (/(?<![\w:-])text-neutral-500(?![\w/-])/.test(text)) pale.push(file);
  assert.deepEqual(pale, [], "use text-neutral-600 for the light theme");
});
