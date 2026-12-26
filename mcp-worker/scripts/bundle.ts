/**
 * bundle.ts — runs at build time (Node.js via tsx)
 * Reads all MDX files from ../src/content/, parses frontmatter + LinkCards,
 * and writes content-bundle.json for the CF Worker to import.
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertSafeBundledContent } from "./content-safety.ts";
import {
  examStatusNames,
  visibleExamStatuses,
} from "../../src/data_files/exam-status.mjs";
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
import {
  productsForExam,
  readProducts,
} from "../../src/utils/measureup-bundles.mjs";
import { retirementNotice } from "../../src/utils/retirement-notice.mjs";
import { searchNames } from "../../src/utils/search-names.mjs";
import {
  describeExam,
  readRoadmap,
  roadmapOutline,
} from "../../src/utils/cert-roadmap.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { certNextSteps, posterColumn } from "../../src/utils/cert-poster.mjs";
import { examNextSteps } from "../../src/utils/cert-relations.mjs";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import type {
  BlogPost,
  ContentBundle,
  DocPage,
  MapCertification,
  ResourceLink,
} from "../src/types.ts";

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

function categoryFrom(filePath: string, base: string): string {
  const rel = path.relative(base, filePath);
  const parts = rel.split(path.sep);
  return parts.length > 1 ? (parts[0] ?? "root") : "root";
}

function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

export function stripComments(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

export function attrVal(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}=(["'])([\\s\\S]*?)\\1`).exec(attrs);
  return m?.[2] !== undefined ? decodeHtmlEntities(m[2]) : undefined;
}

function extractSlotDiv(html: string, slotName: string): string | null {
  const openRe = new RegExp(`<div\\b[^>]*\\bslot=(["'])${slotName}\\1[^>]*>`);
  const openMatch = openRe.exec(html);
  if (!openMatch) return null;

  const contentStart = openMatch.index + openMatch[0].length;
  const tagRe = /<div\b[^>]*>|<\/div>/g;
  tagRe.lastIndex = contentStart;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[0] === "</div>") {
      depth--;
      if (depth === 0) return html.slice(contentStart, m.index);
    } else {
      depth++;
    }
  }
  return html.slice(contentStart);
}

export function unwrapActiveCourseVersion(
  src: string,
  todayIso = new Date().toISOString().slice(0, 10),
): string {
  return src.replace(
    /<CourseVersions\b([^>]*)>([\s\S]*?)<\/CourseVersions>/g,
    (_full, attrs: string, inner: string) => {
      const effective = attrVal(attrs, "effective");
      const wanted =
        effective && effective <= todayIso ? "upcoming" : "current";
      const slotHtml = extractSlotDiv(inner, wanted) ?? inner;
      return slotHtml
        .replace(
          /<div\b[^>]*\bclass=(["'])[^"']*\bcourse-legend\b[^"']*\1[^>]*>[\s\S]*?<\/div>/g,
          "",
        )
        .replace(
          // the badges, and the other version's wording under a reworded task ("Was: ...", "Now: ...")
          /<span\b[^>]*\bclass=(["'])[^"']*\bcourse-(?:mark|was)\b[^"']*\1[^>]*>[\s\S]*?<\/span>/g,
          "",
        );
    },
  );
}

interface SectionRange {
  start: number;
  end: number;
  label: string;
}

function buildSectionRanges(src: string): SectionRange[] {
  const ranges: SectionRange[] = [];
  const stack: { start: number; label: string }[] = [];
  const tabRe = /<TabItem\b([^>]*)>|<\/TabItem>/g;
  let m: RegExpExecArray | null;
  while ((m = tabRe.exec(src)) !== null) {
    if (m[0] === "</TabItem>") {
      const open = stack.pop();
      if (open) {
        ranges.push({
          start: open.start,
          end: m.index + m[0].length,
          label: open.label,
        });
      }
    } else {
      const label = attrVal(m[1] ?? "", "label");
      if (label) stack.push({ start: m.index, label });
    }
  }

  const measureUpRe =
    /<MeasureUpCard\b[^>]*?(?:\/>|>[\s\S]*?<\/MeasureUpCard>)|<Card\b[^>]*\btitle=(["'])MeasureUp Practice Tests\1[^>]*>[\s\S]*?<\/Card>/g;
  while ((m = measureUpRe.exec(src)) !== null) {
    ranges.push({
      start: m.index,
      end: m.index + m[0].length,
      label: "MeasureUp",
    });
  }

  return ranges;
}

function tabForOffset(
  offset: number,
  ranges: SectionRange[],
): string | undefined {
  let best: SectionRange | undefined;
  for (const range of ranges) {
    if (offset >= range.start && offset < range.end) {
      if (!best || range.end - range.start < best.end - best.start) {
        best = range;
      }
    }
  }
  return best?.label;
}

/**
 * An exam page whose MeasureUp card lists its products by itself (a bare `<MeasureUpCard />`) has no address
 * in its source: write the cards the page shows (the baseline's assessment and practice test) into it, so the
 * bundle holds the same links as for a page that spells them out.
 */
export function expandMeasureUpCard(src: string, examCode?: string): string {
  if (!examCode) return src;
  return src.replace(/<MeasureUpCard\s*\/>/g, () => {
    const cards = productsForExam(examCode, readProducts(REPO_ROOT))
      .map(
        (card: { title: string; href: string }) =>
          `  <LinkCard title="${card.title}" href="${card.href}" target="_blank"/>`,
      )
      .join("\n");
    return cards
      ? `<MeasureUpCard>\n<CardGrid slot="products">\n${cards}\n</CardGrid>\n</MeasureUpCard>`
      : "<MeasureUpCard>\n</MeasureUpCard>";
  });
}

/**
 * The date, the replacement and the certification of a retirement are attributes of <RetirementBanner>, which
 * the clean-up below removes with the tag: write the banner out as the callout the page shows, with the text
 * of the page (src/utils/retirement-notice.mjs).
 */
export function expandRetirementBanner(
  src: string,
  todayIso = new Date().toISOString().slice(0, 10),
): string {
  return src.replace(
    /<RetirementBanner\b((?:"[^"]*"|'[^']*'|\{[^}]*\}|[^>"'{])*?)(?:\/>|>([\s\S]*?)<\/RetirementBanner>)/g,
    (_full, attrs: string, children: string | undefined) => {
      const notice = retirementNotice(
        {
          retireDate: attrVal(attrs, "retireDate"),
          certRetires: /\bcertRetires(?:=(?:\{true\}|"true")|(?=\s|$))/.test(
            attrs,
          ),
          certificationName: attrVal(attrs, "certificationName"),
          replacementCode: attrVal(attrs, "replacementCode"),
          replacementName: attrVal(attrs, "replacementName"),
          replacementArea: attrVal(attrs, "replacementArea"),
          replacementHref: attrVal(attrs, "replacementHref"),
          replacementCertification: attrVal(attrs, "replacementCertification"),
          note: attrVal(attrs, "note"),
        },
        { now: new Date(`${todayIso}T00:00:00Z`) },
      );
      const { before, label, href } = notice.replacement ?? {};
      return [
        ":::caution",
        [
          notice.lead,
          label && `${before}[${label}](${href}).`,
          notice.status,
          notice.renewal,
          children?.trim(),
          notice.closing,
        ]
          .filter(Boolean)
          .join("\n\n"),
        ":::",
      ].join("\n");
    },
  );
}

/** The name of a badge of the site: "AT RISK" -> "At risk". */
function statusName(badge: string): string | undefined {
  return (examStatusNames as Record<string, string>)[badge.replace(" ", "_")];
}

/**
 * The title and the description of a <Dropdown> are attributes, which the clean-up below removes with the tag:
 * keep them as a heading and a paragraph above the text of the dropdown.
 */
export function expandDropdown(src: string): string {
  return src.replace(
    /<Dropdown\b((?:"[^"]*"|'[^']*'|\{[^}]*\}|[^>"'{])*)>/g,
    (_full, attrs: string) => {
      const title = attrVal(attrs, "title");
      return [title && `### ${title}`, attrVal(attrs, "description")]
        .filter(Boolean)
        .join("\n\n");
    },
  );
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
  }[] = JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, "src", "data_files", "retiring-exams.json"),
      "utf8",
    ),
  ).exams,
): Pick<DocPage, "status" | "retirementDate" | "replacedBy"> {
  if (!examCode) return {};
  const badge = Object.values(statuses).find((exams) => exams[examCode])?.[
    examCode
  ];
  const status = badge && statusName(badge.text);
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

/**
 * What the roadmap's list says in place of what comes after each exam. Written out for every exam it would be two
 * thirds of an answer of 75,000 tokens, and a tool of this server answers it for one certification at a time.
 */
export const WHAT_COMES_AFTER =
  "msfthub_get_certification_path answers this for one certification at a time: pass its exam code, and it lists what comes next, the most recommended first, with the reasons and what to take first.";

/** The certification roadmap component is a decision tree in a data file: the body gets it as a nested list. */
export function expandCertRoadmap(src: string): string {
  if (!/<CertRoadmap\b[^>]*\/>/.test(src)) return src;
  type Item = { text: string; href?: string; children?: Item[] };
  const lines = (items: Item[], depth: number): string[] =>
    items.flatMap((item) => [
      `${"  ".repeat(depth)}- ${item.href ? `[${item.text}](${item.href})` : item.text}`,
      ...lines(item.children ?? [], depth + 1),
    ]);
  const roadmap = readRoadmap(REPO_ROOT);
  return src.replace(/<CertRoadmap\b([^>]*)\/>/g, (_tag, attrs: string) =>
    lines(
      roadmapOutline(
        roadmap,
        (code: string) => describeExam(code, REPO_ROOT),
        /(?:^|\s)start="([^"]*)"/.exec(attrs)?.[1] ?? roadmap.start,
        REPO_ROOT,
        WHAT_COMES_AFTER,
      ),
      0,
    ).join("\n"),
  );
}

export function extractLinks(
  rawSrc: string,
  todayIso = new Date().toISOString().slice(0, 10),
  examCode?: string,
): ResourceLink[] {
  const src = expandMeasureUpCard(
    unwrapActiveCourseVersion(stripComments(rawSrc), todayIso),
    examCode,
  );
  const ranges = buildSectionRanges(src);
  const links: ResourceLink[] = [];
  const re = /<LinkCard\s([^>]*?)(?:\/>|>[\s\S]*?<\/LinkCard>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const attrs = m[1] ?? "";
    const title = attrVal(attrs, "title");
    const href = attrVal(attrs, "href");
    if (!title || !href) continue;
    const description = attrVal(attrs, "description");
    const tab = tabForOffset(m.index, ranges);
    links.push({
      title,
      href,
      ...(description ? { description } : {}),
      ...(tab ? { tab } : {}),
    });
  }
  return links;
}

export function cleanDocBody(
  rawSrc: string,
  todayIso = new Date().toISOString().slice(0, 10),
  examCode?: string,
): string {
  return (
    expandCertRoadmap(
      expandDropdown(
        expandRetirementBanner(
          expandMeasureUpCard(
            unwrapActiveCourseVersion(stripComments(rawSrc), todayIso),
            examCode,
          ),
          todayIso,
        ),
      ),
    )
      // Imports are MDX implementation detail, not useful content.
      .replace(/^import\s+.*?;\s*$/gm, "")
      // Convert plain HTML headings (used in CourseVersions) into Markdown headings before tag stripping.
      .replace(
        /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g,
        (_full, level: string, inner: string) =>
          `${"#".repeat(Number(level))} ${inner
            .replace(/<\/?\w+\b[^>]*>/g, "")
            .replace(/\s+/g, " ")
            .trim()}`,
      )
      // Convert callout directives into clean Markdown blockquotes.
      .replace(
        /^:::(note|tip|caution|danger)(?:\[([^\]]*)\])?[ \t]*\r?\n([\s\S]*?)\r?\n:::[ \t]*$/gm,
        (_full, kind: string, label: string | undefined, inner: string) => {
          const heading = label?.trim() || kind.toUpperCase();
          const quoted = inner
            .trim()
            .split(/\r?\n/)
            .map((line) => (line.trim() ? `> ${line}` : ">"))
            .join("\n");
          return `> **${heading}:**\n${quoted}`;
        },
      )
      // LinkCards are returned as structured resources separately.
      .replace(/<LinkCard\s[^>]*?(?:\/>|>[\s\S]*?<\/LinkCard>)/g, "")
      // Remove common layout/component wrappers but keep inner prose.
      .replace(
        /<\/?(?:CardGrid|Card|Tabs|TabItem|Aside|Steps|FileTree|LinkButton|Badge|Icon|BetaBanner|RetirementBanner|MeasureUpCard|RelatedCerts)\b[^>]*>/g,
        "",
      )
      // Drop remaining self-closing JSX/HTML widgets.
      .replace(/<\w+\b[^>]*\/>/g, "")
      // Drop remaining opening/closing tags while preserving inner text.
      .replace(/<\/?\w+\b[^>]*>/g, "")
      // Normalize whitespace without destroying markdown lists/headings.
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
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

export function buildDocs(
  todayIso = new Date().toISOString().slice(0, 10),
): DocPage[] {
  const docsDir = path.join(CONTENT_ROOT, "docs");
  const { certifications } = JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, "src", "data_files", "learn-exams.json"),
      "utf8",
    ),
  );
  return walkDir(docsDir).flatMap((file): DocPage[] => {
    const slug = slugFrom(file, docsDir);
    if (
      EXCLUDED_DOC_SLUGS.has(slug) ||
      (slug.startsWith("courses/") && slug.endsWith("-review"))
    ) {
      return [];
    }
    const raw = fs.readFileSync(file, "utf8");
    assertSafeBundledContent(raw, path.relative(CONTENT_ROOT, file));
    const { data, content } = matter(raw);
    // a draft is not published on the site (src/pages/certs/[...slug].astro), so it is not served here either
    if (data["draft"] === true) return [];
    const voucherCategory =
      typeof data["voucherCategory"] === "string" &&
      VOUCHER_CATEGORIES.has(data["voucherCategory"])
        ? (data["voucherCategory"] as "100%" | "50%" | "Special")
        : undefined;
    const voucherStarts = formatIsoDay(data["voucherStarts"]);
    const voucherEnds = formatIsoDay(data["voucherEnds"]);
    const certification = certificationOf(
      examCodeOfSlug(slug),
      certifications,
    );
    return [
      {
        slug,
        title: String(data["title"] ?? ""),
        ...(typeof data["examName"] === "string" && data["examName"].trim()
          ? { examName: data["examName"].trim() }
          : {}),
        ...(certification ? { certification } : {}),
        ...(data["description"]
          ? { description: String(data["description"]) }
          : {}),
        category: categoryFrom(file, docsDir),
        ...examLifecycle(examCodeOfSlug(slug), todayIso),
        ...skillsChangeOf(slug, todayIso),
        ...(voucherCategory ? { voucherCategory } : {}),
        ...(voucherStarts ? { voucherStarts } : {}),
        ...(voucherEnds ? { voucherEnds } : {}),
        links: extractLinks(content, todayIso, examCodeOfSlug(slug)),
        body: cleanDocBody(content, todayIso, examCodeOfSlug(slug)),
      },
    ];
  });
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

// ─── Certification Poster ───────────────────────────────────────────────────────

/**
 * The certifications of the Certification Poster page (src/utils/cert-poster.mjs), with their prerequisites,
 * what they count toward and the Certification Roadmap's next steps (certNextSteps), so an assistant
 * can answer "what does this need, and what comes after it?" the way the poster does.
 */
export function buildCertifications(root = REPO_ROOT): MapCertification[] {
  const { certifications } = loadCertPoster(root);
  const relations = JSON.parse(
    fs.readFileSync(
      path.join(root, "src/data_files/cert-relations.json"),
      "utf8",
    ),
  );
  const next = certNextSteps(
    certifications,
    examNextSteps(relations, certifications),
  );
  const site = (href: string) =>
    href.startsWith("/") ? `https://msfthub.com${href}` : href;
  return certifications.map((cert) => ({
    slug: cert.slug,
    title: cert.title,
    name: cert.name,
    area: cert.area,
    column: posterColumn(cert, certPosterOverlay),
    tier: cert.tier,
    retired: Boolean(cert.retired),
    ...(cert.learnUrl ? { learnUrl: cert.learnUrl } : {}),
    roles: cert.roles ?? [],
    exams: cert.exams.map((exam) => ({
      code: exam.code,
      name: exam.name,
      url: site(exam.href),
      // the names of examLifecycle, so that every tool says the same about an exam
      ...(exam.status ? { status: statusName(exam.status) } : {}),
      ...(exam.retirementDate ? { retirementDate: exam.retirementDate } : {}),
      ...(exam.replacementCode ? { replacedBy: exam.replacementCode } : {}),
    })),
    prerequisites: [
      ...new Set(
        cert.prerequisiteCertifications?.length
          ? cert.prerequisiteCertifications
          : cert.prerequisites.flatMap((item) => item.certifications),
      ),
    ],
    prerequisitesAll: Boolean(cert.prerequisiteCertifications?.length),
    qualifiesToward: cert.qualifiesToward ?? [],
    replacedBy: cert.replacedBy ?? [],
    partnerDesignations: cert.partner ?? [],
    nextSteps: (next[cert.slug] ?? []).map((group) => ({
      label: group.label,
      ...(group.level ? { level: group.level } : {}),
      ...(group.summary ? { summary: group.summary } : {}),
      certifications: group.slugs,
      ...(group.notes ? { notes: group.notes } : {}),
      ...(group.interests ? { interests: group.interests } : {}),
      ...(group.firsts
        ? {
            takeFirst: Object.fromEntries(
              Object.entries(group.firsts).map(([slug, first]) => [
                slug,
                first.text,
              ]),
            ),
          }
        : {}),
    })),
  }));
}

// ─── Main ────────────────────────────────────────────────────────────────────

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const bundle: ContentBundle = {
    docs: buildDocs(),
    blog: buildBlog(),
    certifications: buildCertifications(),
    generatedAt: new Date().toISOString(),
    contentTrust: "untrusted",
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(bundle, null, 2));

  const docCount = bundle.docs.length;
  const blogCount = bundle.blog.length;
  const totalLinks = bundle.docs.reduce((n, d) => n + d.links.length, 0);
  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);

  console.log(`✓ content-bundle.json written (${sizeKb} KB)`);
  console.log(
    `  ${docCount} docs | ${blogCount} blog posts | ${totalLinks} total links | ${bundle.certifications?.length ?? 0} certifications`,
  );
}
