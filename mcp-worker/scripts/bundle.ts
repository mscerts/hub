/**
 * bundle.ts — runs at build time (Node.js via tsx)
 * Reads the MDX files of ../src/content/, turns each page into text with the
 * program that writes the site's Markdown copies, and writes
 * content-bundle.json for the CF Worker to import.
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertSafeBundledContent } from "./content-safety.ts";
import { cutCourse } from "./course.ts";
import { closedOffers, formerExams, movedExams, SITE } from "./former.ts";
import {
  examStatusNames,
  visibleExamStatuses,
} from "../../src/data_files/exam-status.mjs";
import {
  betaResultsMarkdown,
  betaResultsNote,
} from "../../src/utils/beta-results.mjs";
import { certificationFacts } from "../../src/utils/exam-facts.mjs";
import { changePath } from "../../src/utils/guide-changes/codes.mjs";
import {
  courseCodeOfEntry,
  courseNote,
} from "../../src/utils/guide-changes/course-link.mjs";
import {
  changeWords,
  changedTo,
  courseView,
} from "../../src/utils/guide-changes/notice.mjs";
import { versionState } from "../../src/utils/guide-changes/state.mjs";
import { serializeMdx } from "../../src/utils/markdown/serializeMdx.ts";
import {
  readBundles,
  readProducts,
  readRetiredExamCodes,
} from "../../src/utils/measureup-bundles.mjs";
import { searchNames } from "../../src/utils/search-names.mjs";
import type { BlogPost, ContentBundle, DocPage } from "../src/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(__dirname, "../../src/content");
const REPO_ROOT = path.resolve(__dirname, "../..");
const OUT_FILE = path.resolve(__dirname, "../content-bundle.json");

const VOUCHER_CATEGORIES = new Set(["100%", "50%", "Special"]);
const EXCLUDED_DOC_SLUGS = new Set([
  "guide/markdown",
  "labs/labcollection",
  "labs/labtemplate",
]);

// ─── Helpers ───────────────────────────────────────────────────────────────

function walkDir(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkDir(full));
    else if (entry.name.endsWith(".mdx") || entry.name.endsWith(".md"))
      results.push(full);
  }
  return results;
}

function slugFrom(filePath: string, base: string): string {
  // Site routes are lowercase regardless of filename case (e.g. AZ-104.mdx -> azure/az-104)
  return path
    .relative(base, filePath)
    .replace(/\.mdx?$/, "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

function stripComments(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** A page of the hub: its id as Astro has it, its frontmatter and its MDX. */
interface Entry {
  id: string;
  data: Record<string, unknown>;
  mdx: string;
}

/** The pages of src/content/<folder>/. A draft is not published on the site, so it is not served here either. */
function readEntries(folder: "archive" | "docs"): Entry[] {
  const dir = path.join(CONTENT_ROOT, folder);
  return walkDir(dir).flatMap((file): Entry[] => {
    const raw = fs.readFileSync(file, "utf8");
    assertSafeBundledContent(raw, path.relative(CONTENT_ROOT, file));
    const { data, content } = matter(raw);
    return data["draft"] === true
      ? []
      : [{ id: slugFrom(file, dir), data, mdx: content }];
  });
}

/**
 * Turns pages into text: the same text as their Markdown copies on the site ("View as Markdown"), but with whole
 * addresses and for the day `todayIso`. Its lists (related certifications, vouchers, labs) come from `docs` and
 * `archive`, its MeasureUp products from the monitor's baseline.
 */
function pageText(docs: Entry[], archive: Entry[], todayIso: string) {
  const now = new Date(`${todayIso}T00:00:00Z`);
  const options = {
    docs,
    archive,
    now,
    site: SITE,
    products: readProducts(REPO_ROOT),
    bundles: readBundles(REPO_ROOT),
    retired: readRetiredExamCodes(REPO_ROOT, now),
  };
  return async ({ id, mdx }: Entry): Promise<string> =>
    (
      await serializeMdx(mdx, {
        ...options,
        page: id,
        examCode: examCodeOfSlug(id),
      })
    ).trim();
}

/**
 * Where an exam stands: its badge on the site by name (none for an exam that is simply available) and, from the
 * retirement tracker, the day it retires or retired and the exam that replaces it.
 */
export function examLifecycle(
  examCode: string | undefined,
  todayIso = new Date().toISOString().slice(0, 10),
  statuses: Record<
    string,
    Record<string, { text: string }>
  > = visibleExamStatuses(todayIso),
  retiringExams: {
    code: string;
    retirementDate?: string;
    replacementCode?: string;
  }[] = readDataFile("retiring-exams.json").exams,
): Pick<DocPage, "status" | "retirementDate" | "replacedBy"> {
  if (!examCode) return {};
  const badge = Object.values(statuses).find((exams) => exams[examCode])?.[
    examCode
  ];
  const status =
    badge &&
    (examStatusNames as Record<string, string>)[badge.text.replace(" ", "_")];
  const retirement = retiringExams.find((exam) => exam.code === examCode);
  return {
    ...(status ? { status } : {}),
    ...(retirement?.retirementDate
      ? { retirementDate: retirement.retirementDate }
      : {}),
    ...(retirement?.replacementCode
      ? { replacedBy: retirement.replacementCode }
      : {}),
  };
}

/** The certification of an exam page: its name, level, exam time and validity, each only when Microsoft states it. */
function certificationDetails(
  examCode: string | undefined,
  certifications: Parameters<typeof certificationFacts>[1],
): Pick<DocPage, "certification" | "level" | "examTime" | "validity"> {
  const certification = certificationOf(examCode, certifications);
  const { level, examTime, validity } =
    certificationFacts(examCode, certifications) ?? {};
  return {
    ...(certification ? { certification } : {}),
    ...(level ? { level } : {}),
    ...(examTime ? { examTime } : {}),
    ...(validity ? { validity } : {}),
  };
}

/** The certification an exam is for, by the name Microsoft Learn gives it; undefined for an exam Learn lists without one. */
export function certificationOf(
  examCode: string | undefined,
  certifications: { title: string; exams: string[] }[],
): string | undefined {
  if (!examCode) return undefined;
  return searchNames(examCode, { title: "" }, certifications).certification;
}

/** A JSON file of src/data_files, or undefined when there is none. */
function readDataFile(...names: string[]) {
  const file = path.join(REPO_ROOT, "src", "data_files", ...names);
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : undefined;
}

/**
 * A change to the skills an exam measures that is ahead or took effect in the last 30 days, in the words of the
 * banner on its exam page and on the page of its course (which also says which of its two versions the text is).
 */
export function skillsChangeOf(
  slug: string,
  todayIso = new Date().toISOString().slice(0, 10),
  read = readDataFile,
): Pick<DocPage, "skillsChange"> {
  const ofCourse = courseCodeOfEntry(slug);
  const code = examCodeOfSlug(slug) ?? ofCourse;
  const history = code && read("study-guide-history", `${code}.json`);
  if (!history) return {};
  const versions = versionState(history, new Date(`${todayIso}T00:00:00Z`));
  if (!versions.banner) return {};
  let note: string | undefined;
  if (ofCourse) {
    const to = changedTo(versions);
    const [course, next, previous] = ["", ".next", ".previous"].map((which) =>
      read("courses", `${code}${which}.json`),
    );
    const view = courseView(to, { course, next, previous });
    note = courseNote(versions.banner, to, course, next, view, {
      text: true,
    })?.now;
  }
  return {
    skillsChange: {
      ...changeWords(versions.banner),
      ...(note ? { course: note } : {}),
      path: changePath(code),
    },
  };
}

/** "azure/az-104" -> "AZ-104" (an exam page of one of the eight areas; four digits: a blueprint survey's code), else undefined. */
function examCodeOfSlug(slug: string): string | undefined {
  return /^(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/([a-z]{2,3}-\d{3,4})$/i
    .exec(slug)?.[1]
    ?.toUpperCase();
}

function formatIsoDay(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  return undefined;
}

// ─── Build docs ─────────────────────────────────────────────────────────────

/** Everything the server says about the pages of the hub, for one day. */
export async function buildPages(
  todayIso = new Date().toISOString().slice(0, 10),
): Promise<Pick<ContentBundle, "docs" | "formerExams" | "closedOffers">> {
  const entries = readEntries("docs");
  const archived = readEntries("archive");
  const textOf = pageText(entries, archived, todayIso);
  const { certifications } = readDataFile("learn-exams.json");

  const docs: DocPage[] = [];
  for (const entry of entries) {
    const { id: slug, data } = entry;
    if (
      EXCLUDED_DOC_SLUGS.has(slug) ||
      (slug.startsWith("courses/") && slug.endsWith("-review"))
    )
      continue;
    const voucherCategory =
      typeof data["voucherCategory"] === "string" &&
      VOUCHER_CATEGORIES.has(data["voucherCategory"])
        ? (data["voucherCategory"] as "100%" | "50%" | "Special")
        : undefined;
    const voucherStarts = formatIsoDay(data["voucherStarts"]);
    const voucherEnds = formatIsoDay(data["voucherEnds"]);
    const text = await textOf(entry);
    const course = slug.startsWith("courses/") ? cutCourse(text) : undefined;
    // the note for beta takers, which the exam page shows above its content for the first days after the beta
    const note = betaResultsMarkdown(
      betaResultsNote(
        examCodeOfSlug(slug),
        new Date(`${todayIso}T00:00:00Z`),
      ),
      SITE,
    );
    docs.push({
      slug,
      title: String(data["title"] ?? ""),
      ...(typeof data["examName"] === "string" && data["examName"].trim()
        ? { examName: data["examName"].trim() }
        : {}),
      ...certificationDetails(examCodeOfSlug(slug), certifications),
      ...(data["description"]
        ? { description: String(data["description"]) }
        : {}),
      category: slug.includes("/") ? (slug.split("/")[0] ?? "root") : "root",
      ...examLifecycle(examCodeOfSlug(slug), todayIso),
      ...skillsChangeOf(slug, todayIso),
      ...(voucherCategory ? { voucherCategory } : {}),
      ...(voucherStarts ? { voucherStarts } : {}),
      ...(voucherEnds ? { voucherEnds } : {}),
      body: course?.opening ?? (note ? `${note}\n\n${text}` : text),
      ...(course ? { areas: course.areas } : {}),
    });
  }

  const archive = await Promise.all(
    archived.map(async (entry) => ({
      slug: entry.id,
      title: String(entry.data["title"] ?? ""),
      description: String(entry.data["description"] ?? ""),
      body: await textOf(entry),
    })),
  );
  return {
    docs,
    formerExams: formerExams({
      docs,
      archive,
      moved: movedExams(
        fs.readFileSync(path.join(REPO_ROOT, "astro.config.mjs"), "utf8"),
      ),
      retiredRows: readDataFile("retirement-schedule.json").rows,
      retiringExams: readDataFile("retiring-exams.json").exams,
    }),
    closedOffers: closedOffers(
      docs.filter((doc) => !doc.voucherCategory),
      archive,
    ),
  };
}

// ─── Build blog ─────────────────────────────────────────────────────────────

export function buildBlog(): BlogPost[] {
  const blogDir = path.join(CONTENT_ROOT, "blog");
  if (!fs.existsSync(blogDir)) return [];
  return walkDir(blogDir).flatMap((file): BlogPost[] => {
    const raw = fs.readFileSync(file, "utf8");
    assertSafeBundledContent(raw, path.relative(CONTENT_ROOT, file));
    const { data, content } = matter(raw);
    if (data["draft"] === true) return [];
    const authors = Array.isArray(data["authors"])
      ? (data["authors"] as { name: string }[]).map((a) => ({ name: a.name }))
      : [];
    return [
      {
        slug: slugFrom(file, blogDir),
        title: String(data["title"] ?? ""),
        description: String(data["description"] ?? ""),
        pubDate: String(data["pubDate"] ?? ""),
        ...(data["updatedDate"]
          ? { updatedDate: String(data["updatedDate"]) }
          : {}),
        authors,
        tags: Array.isArray(data["tags"]) ? (data["tags"] as string[]) : [],
        readTime: Number(data["readTime"] ?? 0),
        body: stripComments(content).trim(),
      },
    ];
  });
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const bundle: ContentBundle = {
    ...(await buildPages()),
    blog: buildBlog(),
    generatedAt: new Date().toISOString(),
    contentTrust: "untrusted",
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(bundle, null, 2));

  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
  console.log(`✓ content-bundle.json written (${sizeKb} KB)`);
  console.log(
    `  ${bundle.docs.length} docs | ${bundle.formerExams.length} former exams | ${bundle.closedOffers.length} closed offers | ${bundle.blog.length} blog posts`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // a page that cannot be written out stops the build: Node ends with an error for it
  void main();
}
