#!/usr/bin/env node
/**
 * Archive every retired exam that still has a live page.
 *
 * An exam is retired when examStatuses (src/data_files/exam-status.mjs) gives it the RETIRED badge. Its page
 * lives in src/content/docs/<area>/<CODE>.mdx until this script moves it, together with its lab page, to
 * src/content/archive/ (docs/site.md > Docs Rendering, docs/monitors/archive-retired-exams.md).
 *
 * Per retired exam it:
 *   - moves the exam page and its lab page into the archive and marks both "(Retired)" in their title,
 *   - replaces the retirement banner with a past-tense note (the banner's replacement and note are kept),
 *   - drops what an archived page cannot have: the Related certifications dropdown and the Study Guide Changes
 *     card (the change page exists only for live exam pages), and points the Exam Labs card at the archived lab page,
 *   - gives a bare <MeasureUpCard /> the exam code it can no longer read from the page address,
 *   - points every link of the docs, the archive and the blog at the archived routes, and
 *   - adds the redirects of the four former addresses (page and lab page, HTML and Markdown) to astro.config.mjs.
 *
 * It makes no request and changes nothing for an exam that is not RETIRED, so running it again is harmless.
 * The public route baseline (src/data_files/public-routes.json) and the Missing Resources Audit need a build or a
 * second script: the daily workflow runs them, and docs/monitors/archive-retired-exams.md lists the commands.
 *
 * Usage:
 *   node scripts/archive-retired-exams.mjs            archive what is pending
 *   node scripts/archive-retired-exams.mjs --check    list what is pending and exit 1 when there is something
 *   node scripts/archive-retired-exams.mjs --list     the same list, exit 0 (the workflow reads `pending` from GITHUB_OUTPUT)
 *
 * Environment (tests only): ROOT_DIR, the repository root; GITHUB_OUTPUT gets `pending` and `archived`.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EXAM_AREAS } from "./lib/areas.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-11-30" -> "November 30, 2026", else null. */
export function longDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${month} ${Number(match[3])}, ${match[1]}` : null;
}

const lf = (text) => text.replace(/\r\n/g, "\n");

function walk(dir, files = []) {
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, files);
    else if (/\.mdx?$/.test(entry.name)) files.push(path);
  }
  return files;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/** Props of a JSX element's opening tag: `name="value"` pairs (the banner uses only string props and `{true}`/`{false}`). */
export function jsxProps(tag) {
  const props = {};
  for (const match of tag.matchAll(
    /([A-Za-z]\w*)=(?:"([^"]*)"|\{\s*(true|false)\s*\}|\{`([^`]*)`\})/g,
  )) {
    props[match[1]] = match[2] ?? match[3] ?? match[4];
  }
  return props;
}

/** The text of a banner's slot content: links become Markdown, other tags go, blank lines collapse. */
function slotText(children) {
  return children
    .replace(/<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, "[$2]($1)")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * The past-tense note that takes the place of a <RetirementBanner>: what retired when, the certification, the
 * replacement and the banner's own note. `entry` is the exam's retiring-exams.json entry (date and replacement),
 * `banner` the props of the banner on the page, both optional.
 */
export function retiredNote({
  code,
  entry,
  banner = {},
  children = "",
  replacementArea,
}) {
  const date = banner.retireDate ?? longDate(entry?.retirementDate);
  const when = date ? ` on ${date}` : "";
  const sentences = [];
  if (banner.certRetires === "true") {
    sentences.push(
      `Exam ${code} and its certification${
        banner.certificationName ? `, ${banner.certificationName},` : ""
      } retired${when}.`,
    );
  } else {
    sentences.push(`Exam ${code} retired${when}.`);
    if (banner.certRetires === "false") {
      sentences.push(
        "The certification remains, so you can still renew it if you already have it.",
      );
    }
  }
  const replacementCode = banner.replacementCode ?? entry?.replacementCode;
  if (replacementCode) {
    const area = banner.replacementArea ?? replacementArea;
    const href =
      banner.replacementHref ??
      (area ? `/certs/${area}/${replacementCode.toLowerCase()}/` : null);
    const label = banner.replacementName
      ? `${replacementCode}: ${banner.replacementName}`
      : replacementCode;
    sentences.push(
      href
        ? `It was replaced by [${label}](${href}).`
        : `It was replaced by ${label}.`,
    );
  }
  if (banner.note) sentences.push(banner.note);
  const extra = slotText(children);
  if (extra) sentences.push(extra);
  return `:::note\n${sentences.join(" ")}\n:::`;
}

const DEFAULT_ROOT = resolve(here, "..");

/**
 * The text of an exam page as it reads in the archive. Pure: everything it needs is passed in.
 * `labExists` says whether the exam has a lab page that moves with it.
 */
export function archivedExamPage(
  text,
  {
    code,
    area,
    name,
    entry,
    labExists,
    replacementArea,
    codeLower = code.toLowerCase(),
  },
) {
  let out = lf(text);
  const frontmatter = out.match(/^---\n([\s\S]*?)\n---\n/);
  if (!frontmatter) throw new Error(`${code}: the page has no frontmatter`);
  const date = longDate(entry?.retirementDate);

  // Frontmatter: the retired title and a description that says what the page is. examName stays, it is how the
  // monitors name the exam.
  const examName = frontmatter[1].match(/^examName:\s*(.+)$/m)?.[1];
  const title = `title: ${code} Study Materials (Retired)`;
  const description = `description: "Historical study materials for Exam ${code}: ${name}${date ? `, retired ${date}` : ""}."`;
  const frontLines = [title];
  if (examName) frontLines.push(`examName: ${examName}`);
  frontLines.push(description);
  out = out.replace(frontmatter[0], `---\n${frontLines.join("\n")}\n---\n`);

  // Imports an archived page no longer uses.
  out = out.replace(/^import RelatedCerts\b.*\n/m, "");
  out = out.replace(/^import RetirementBanner\b.*\n/m, "");

  // The banner (self-closing, or with slot content) becomes the past-tense note.
  const banner =
    /<RetirementBanner\b([\s\S]*?)(?:\/>|>([\s\S]*?)<\/RetirementBanner>)/;
  const found = out.match(banner);
  const note = retiredNote({
    code,
    entry,
    banner: found ? jsxProps(found[1]) : {},
    children: found?.[2] ?? "",
    replacementArea,
  });
  if (found) {
    out = out.replace(banner, note);
  } else {
    // A banner written by hand stays as it is; the note goes above it so the page says plainly what happened.
    out = out.replace(
      /^(import [^\n]*\n)(?![\s\S]*?\nimport )/m,
      (line) => `${line}\n${note}\n`,
    );
  }

  // The dropdown and the change page exist only for live exam pages.
  out = out.replace(/^[ \t]*<RelatedCerts\b[^>]*\/>[ \t]*\n/gm, "");
  out = out.replace(
    new RegExp(
      `^[ \\t]*<LinkCard title="${code} Study Guide Changes"[^\\n]*\\n`,
      "m",
    ),
    "",
  );

  // The lab page moves with the exam; a bare MeasureUp card can no longer read the code from the address.
  out = out.replace(
    new RegExp(`(["'(])/certs/labs/${area}/${codeLower}/`, "g"),
    `$1/certs/archive/labs/${area}/${codeLower}/`,
  );
  out = out.replace(
    /<MeasureUpCard\s*\/>/g,
    `<MeasureUpCard examCode="${code}" />`,
  );
  if (labExists === false) {
    // No lab page exists: a card that points at one would be dead.
    out = out.replace(
      new RegExp(
        `^[ \\t]*<LinkCard title="Exam Labs" href="/certs/archive/labs/[^\\n]*\\n`,
        "m",
      ),
      "",
    );
  }
  // Removing a line leaves a gap; blank lines carry no meaning in these pages.
  return out.replace(/\n{3,}/g, "\n\n");
}

/** The text of a lab page as it reads in the archive: only the title changes. */
export function archivedLabPage(text, code) {
  const out = lf(text);
  const title = out.match(/^title:\s*(.+)$/m)?.[1];
  if (!title) throw new Error(`${code}: the lab page has no title`);
  const retired = /^(.*?)\s+Hands-on Labs$/.exec(title.replace(/^"|"$/g, ""));
  const next = retired ? `${retired[1]} Labs (Retired)` : `${title} (Retired)`;
  return out.replace(/^title:\s*.+$/m, `title: ${next}`);
}

// ---------------------------------------------------------------------------
// Links and redirects
// ---------------------------------------------------------------------------

/** Points links to /certs/[labs/]<area>/<code>/ at the archive. Returns the new text. */
export function relinkToArchive(text, { area, codeLower }) {
  // Not part of a longer path or word before the link, and followed by a path end, a hash, a query or a closing
  // character, so /certs/azure/az-800-labs/ and /certs/archive/azure/az-800/ are left alone.
  const pattern = new RegExp(
    `(?<![\\w/.-])/certs/(labs/)?${area}/${codeLower}(?=[/#?)"'\\s<]|$)`,
    "gi",
  );
  return text.replace(
    pattern,
    (_, labs) => `/certs/archive/${labs ?? ""}${area}/${codeLower}`,
  );
}

/** One `"key": "value",` line of the redirects object, wrapped the way Prettier wraps a long one. */
export function redirectLine(from, to) {
  const line = `    "${from}": "${to}",`;
  return line.length <= 80 ? line : `    "${from}":\n      "${to}",`;
}

/**
 * The redirects of an archived exam: its page and its lab page, as the HTML route and the Markdown route.
 * src/utils/deployment-redirects.mjs generates the bare, /wiki/ and /wiki-next/ aliases from these.
 */
export function redirectsFor({ area, codeLower, labExists }) {
  const pairs = [
    [`/certs/${area}/${codeLower}/`, `/certs/archive/${area}/${codeLower}/`],
    [`/certs/${area}/${codeLower}.md`, `/certs/archive/${area}/${codeLower}/`],
  ];
  if (labExists) {
    pairs.push(
      [
        `/certs/labs/${area}/${codeLower}/`,
        `/certs/archive/labs/${area}/${codeLower}/`,
      ],
      [
        `/certs/labs/${area}/${codeLower}.md`,
        `/certs/archive/labs/${area}/${codeLower}/`,
      ],
    );
  }
  return pairs;
}

/**
 * The Missing Resources Audit exemptions of an exam that is no longer audited (scripts/lib/audit-exemptions.mjs):
 * every `"CODE": "reason",` entry of the exam, whatever the resource type. Returns the new text.
 */
export function dropExemptions(text, code) {
  return text.replace(
    new RegExp(String.raw`^ {4}"${code}":\s*"(?:[^"\\]|\\.)*",\n`, "gm"),
    "",
  );
}

/** Adds the redirects missing from astro.config.mjs, before the "/discord" entry. Returns the new text. */
export function addRedirects(config, pairs) {
  const missing = pairs.filter(([from]) => !config.includes(`"${from}":`));
  if (missing.length === 0) return config;
  const anchor = config.match(/^ {4}"\/discord":/m);
  if (!anchor) {
    throw new Error(
      'astro.config.mjs has no "/discord" redirect to add the archive redirects before',
    );
  }
  const block = missing.map(([from, to]) => redirectLine(from, to)).join("\n");
  return config.replace(anchor[0], `${block}\n${anchor[0]}`);
}

// ---------------------------------------------------------------------------
// The repository
// ---------------------------------------------------------------------------

// Node caches a module by its address, so every read needs an address of its own: a clock alone repeats within
// one millisecond on a fast machine (the second read of a test then saw the first file again, on Linux only).
let importCount = 0;

async function retiredBadges(root) {
  const url = pathToFileURL(join(root, "src", "data_files", "exam-status.mjs"));
  url.search = `?read=${Date.now()}-${importCount++}`;
  const { examStatuses } = await import(url.href);
  const retired = [];
  for (const [area, exams] of Object.entries(examStatuses)) {
    for (const [code, status] of Object.entries(exams)) {
      if (status?.text === "RETIRED") retired.push({ area, code });
    }
  }
  return retired;
}

/** The exams that are RETIRED and whose page is still under src/content/docs/. */
export async function pendingExams(root = DEFAULT_ROOT) {
  const docs = join(root, "src", "content", "docs");
  return (await retiredBadges(root)).filter(({ area, code }) =>
    existsSync(join(docs, area, `${code}.mdx`)),
  );
}

/** Archives one exam. Returns the paths it wrote and removed, for the report. */
export function archiveExam({ area, code }, root = DEFAULT_ROOT) {
  const docs = join(root, "src", "content", "docs");
  const archive = join(root, "src", "content", "archive");
  const codeLower = code.toLowerCase();
  const page = join(docs, area, `${code}.mdx`);
  const lab = join(docs, "labs", area, `${codeLower}.mdx`);
  const labExists = existsSync(lab);
  const warnings = [];

  const retiring = JSON.parse(
    readFileSync(
      join(root, "src", "data_files", "retiring-exams.json"),
      "utf8",
    ),
  );
  const entry = retiring.exams.find((e) => e.code === code);
  const source = lf(readFileSync(page, "utf8"));
  const examName =
    source.match(/^examName:\s*"?([^"\n]+?)"?\s*$/m)?.[1]?.trim() ??
    entry?.name;
  if (!examName) {
    throw new Error(
      `${code}: no examName in the page and no name in retiring-exams.json`,
    );
  }
  if (!entry) {
    warnings.push(
      `${code} has no retiring-exams.json entry: the note has no date or replacement, and the landing page's status list leaves a RETIRED exam without one out`,
    );
  }
  if (!/<RetirementBanner\b/.test(source)) {
    warnings.push(
      `${code}: no <RetirementBanner> on the page; a note was added on top, check that the page's own banner reads in the past tense`,
    );
  }
  if (existsSync(join(docs, "courses", `${codeLower}.mdx`))) {
    warnings.push(
      `${code} has a Study Guide Course page (courses/${codeLower}.mdx); the archived page does not link it, decide what happens to the course`,
    );
  }

  const written = [];
  const removed = [];
  const put = (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    written.push(relative(root, path).replaceAll("\\", "/"));
  };
  const drop = (path) => {
    rmSync(path);
    removed.push(relative(root, path).replaceAll("\\", "/"));
  };

  const replacementCode = entry?.replacementCode;
  const replacementArea = replacementCode
    ? EXAM_AREAS.find((a) =>
        existsSync(join(docs, a, `${replacementCode}.mdx`)),
      )
    : undefined;
  put(
    join(archive, area, `${code}.mdx`),
    archivedExamPage(source, {
      code,
      area,
      name: examName,
      entry,
      labExists,
      replacementArea,
    }),
  );
  drop(page);
  if (labExists) {
    put(
      join(archive, "labs", area, `${codeLower}.mdx`),
      archivedLabPage(readFileSync(lab, "utf8"), code),
    );
    drop(lab);
  }

  // Links to the old addresses, in the docs, the archive and the blog.
  for (const base of ["docs", "archive", "blog"]) {
    for (const file of walk(join(root, "src", "content", base))) {
      const before = lf(readFileSync(file, "utf8"));
      const after = relinkToArchive(before, { area, codeLower });
      if (after !== before) put(file, after);
    }
  }

  const configFile = join(root, "astro.config.mjs");
  const config = readFileSync(configFile, "utf8");
  const next = addRedirects(
    config,
    redirectsFor({ area, codeLower, labExists }),
  );
  if (next !== config) put(configFile, next);

  const exemptions = join(root, "scripts", "lib", "audit-exemptions.mjs");
  if (existsSync(exemptions)) {
    const before = readFileSync(exemptions, "utf8");
    const after = dropExemptions(before, code);
    if (after !== before) put(exemptions, after);
  }

  return { code, written: [...new Set(written)], removed, warnings };
}

export async function archiveRetiredExams(root = DEFAULT_ROOT) {
  const pending = await pendingExams(root);
  return pending.map((exam) => archiveExam(exam, root));
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const ROOT = process.env.ROOT_DIR
    ? resolve(process.env.ROOT_DIR)
    : DEFAULT_ROOT;
  const check = process.argv.includes("--check");
  const list = process.argv.includes("--list");
  const pending = await pendingExams(ROOT);
  const output = (key, value) => {
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
    }
  };
  output("pending", pending.length > 0 ? "true" : "false");
  if (pending.length === 0) {
    console.log("No retired exam is waiting to be archived.");
  } else if (check || list) {
    for (const { area, code } of pending) {
      console.log(`${code} is RETIRED but its page is still at ${area}/`);
    }
    console.log(
      "Run `node scripts/archive-retired-exams.mjs` to move the exam page and its lab page into the archive.",
    );
    if (check) process.exitCode = 1;
  } else {
    const results = [];
    for (const exam of pending) {
      const result = archiveExam(exam, ROOT);
      results.push(result);
      console.log(`Archived ${result.code}:`);
      for (const path of result.removed) console.log(`  removed ${path}`);
      for (const path of result.written) console.log(`  wrote   ${path}`);
      for (const warning of result.warnings)
        console.warn(`  warning: ${warning}`);
    }
    output("archived", results.map((r) => r.code).join(", "));
    // The audit only reads the live exam pages, so the archived exams drop out of its lists.
    if (!process.env.ROOT_DIR) {
      execFileSync(
        process.execPath,
        [join(DEFAULT_ROOT, "scripts", "audit-missing-resources.mjs")],
        { stdio: "inherit" },
      );
    }
  }
}
