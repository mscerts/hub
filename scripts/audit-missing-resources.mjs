#!/usr/bin/env node
/**
 * Audit exam pages for missing standard resource links.
 *
 * Usage:
 *   node scripts/audit-missing-resources.mjs
 *
 * Re-run after creating/editing any exam page (e.g. after scripts/new-exam.mjs)
 * and commit the regenerated JSON. Exams that cannot have a resource on purpose
 * are left out of its list, with the reason, in scripts/lib/audit-exemptions.mjs. Detection matches LinkCard button titles
 * (the `title="..."` attribute) — it does NOT consult hrefs, and it does NOT
 * verify the resource exists on the vendor site.
 */

import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hasGithubLabsTab, isExempt } from "./lib/audit-exemptions.mjs";
import {
  productsForExam,
  readProducts,
} from "../src/utils/measureup-bundles.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const AREAS = [
  "aibusiness",
  "azure",
  "dynamics",
  "github",
  "microsoft365",
  "office",
  "power",
  "security",
];

const EXAM_FILE_RE = /^([A-Z]{2,3}-\d{3})\.mdx$/;

// ---------------------------------------------------------------------------
// Resource types — table keys live here. Matching is against LinkCard button
// titles exactly as they appear in the `title="..."` attribute, not hrefs.
// Add a new type by adding the button title it should look for.
// Buttons borrowed from a predecessor exam (`AZ-800: MeasureUp Assessment` on
// AZ-802) intentionally do not count — the page still lacks its own resource.
// ---------------------------------------------------------------------------
const RESOURCE_TYPES = [
  {
    key: "MS Learn Course",
    test: ({ titles }) => titles.some((t) => t === "Microsoft Learn"),
  },
  {
    key: "MS Learn Practice Assessment",
    test: ({ titles }) =>
      titles.some((t) => t.startsWith("Microsoft Learn Practice Assessment")),
  },
  {
    key: "MS Learn Exam Readiness Zone",
    test: ({ titles }) =>
      // the second is the name of the same kind of videos today
      titles.some(
        (t) =>
          t === "Microsoft Learn Exam Readiness Zone" ||
          t === "Microsoft Learn Exam Prep Videos",
      ),
  },
  {
    key: "Exam Labs",
    // SC-100 is the one exam whose lab page also holds case studies (an
    // architect-level exam), so its button is called "Labs and Case Studies".
    test: ({ titles }) =>
      titles.some((t) => t === "Exam Labs" || t === "Labs and Case Studies"),
  },
  {
    key: "GitHub Labs",
    test: ({ labText, code }) => hasGithubLabsTab(labText, code),
  },
  {
    key: "MeasureUp",
    test: ({ titles }) =>
      titles.some(
        (t) => t.startsWith("MeasureUp ") && t !== "MeasureUp Subscriptions",
      ),
  },
  {
    // The generated card at the bottom of a page always shows what MeasureUp has
    // for the exam, but the same cards of the Tests tab are written by hand, so a
    // page can lack them without anybody noticing.
    key: "MeasureUp in the Tests tab",
    test: ({ testsTabTitles, products }) =>
      products.every((product) =>
        testsTabTitles.some((title) => title.startsWith(product)),
      ),
  },
  {
    key: "Whizlabs",
    test: ({ titles }) => titles.some((t) => /^Whizlabs?\b/i.test(t)),
  },
  {
    key: "Pluralsight",
    test: ({ titles }) => titles.some((t) => /^Pluralsight\b/i.test(t)),
  },
  {
    key: "Udemy",
    test: ({ titles }) => titles.some((t) => /\bUdemy\b/i.test(t)),
  },
  {
    // esi.microsoft.com is not public and cannot be checked by a script (the
    // page is a script shell), so a maintainer with ESI access looks each exam
    // up by hand; the card is a search by exam code
    key: "Microsoft ESI",
    test: ({ titles }) =>
      titles.some((t) => /^Microsoft Enterprise Skills Initiative\b/i.test(t)),
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function normalize(content) {
  return content.replace(/\r\n/g, "\n");
}

function isDraft(content) {
  const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/);
  return frontmatter ? /^draft:\s*true\s*$/m.test(frontmatter[1]) : false;
}

function stripComments(text) {
  return text
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

// LinkCard `title="..."` attributes are buttons; `<Card title=...>` and
// `<TabItem label=...>` are not, so only the former is matched.
const LINKCARD_TITLE_RE = /<LinkCard\b[^>]*?\btitle="([^"]*)"/g;

// A bare `<MeasureUpCard />` has no LinkCard in the MDX: its cards come from the MeasureUp Monitor's baseline
// (src/data_files/measureup-products.json), so the titles it shows count as the page's buttons.
const BARE_MEASUREUP_CARD_RE = /<MeasureUpCard\s*\/>/;

const linkCardTitles = (mdx) =>
  [...mdx.matchAll(LINKCARD_TITLE_RE)].map((m) => m[1].trim());

const TESTS_TAB_RE =
  /<TabItem\b[^>]*\blabel="Tests"[^>]*>([\s\S]*?)<\/TabItem>/;

function buildLabText(repoRoot, area, codeLower) {
  const labPath = join(
    repoRoot,
    "src",
    "content",
    "docs",
    "labs",
    area,
    `${codeLower}.mdx`,
  );
  if (!existsSync(labPath)) return "";
  return stripComments(normalize(readFileSync(labPath, "utf8")));
}

// ---------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------
export function computeMissingResources(repoRoot = root) {
  const results = {};
  const exempted = {};
  for (const { key } of RESOURCE_TYPES) {
    results[key] = [];
    exempted[key] = 0;
  }

  let scannedCount = 0;
  const allProducts = readProducts(repoRoot);

  for (const area of AREAS) {
    const areaDir = join(repoRoot, "src", "content", "docs", area);
    if (!existsSync(areaDir)) continue;

    for (const entry of readdirSync(areaDir)) {
      const match = entry.match(EXAM_FILE_RE);
      if (!match) continue;
      const code = match[1];

      const raw = normalize(readFileSync(join(areaDir, entry), "utf8"));
      if (isDraft(raw)) continue;

      scannedCount++;

      const examMdx = stripComments(raw);
      const products = productsForExam(code, allProducts).map(
        (card) => card.title,
      );
      const titles = linkCardTitles(examMdx);
      if (BARE_MEASUREUP_CARD_RE.test(examMdx)) titles.push(...products);
      const testsTabTitles = linkCardTitles(
        examMdx.match(TESTS_TAB_RE)?.[1] ?? "",
      );
      const labText = buildLabText(repoRoot, area, code.toLowerCase());
      const ctx = { titles, testsTabTitles, products, labText, code };

      for (const { key, test } of RESOURCE_TYPES) {
        if (test(ctx)) continue;
        // left out on purpose, with the reason in scripts/lib/audit-exemptions.mjs
        if (isExempt(key, code)) exempted[key]++;
        else results[key].push(code);
      }
    }
  }

  for (const key of Object.keys(results)) {
    results[key].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  }

  return { results, exempted, scannedCount };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { results, exempted, scannedCount } = computeMissingResources(root);
  if (scannedCount === 0) {
    console.error(
      "❌  No exam pages found. Check the area directories under src/content/docs/.",
    );
    process.exit(1);
  }

  const outPath = join(root, "src", "data_files", "missing-resources.json");
  writeFileSync(outPath, JSON.stringify(results, null, 2) + "\n", "utf8");

  console.log(`Scanned ${scannedCount} exam pages.`);
  for (const [key, codes] of Object.entries(results)) {
    console.log(
      `${key}: ${codes.length} missing${exempted[key] ? ` (${exempted[key]} exempt)` : ""}`,
    );
  }
  console.log(relative(root, outPath));
}
