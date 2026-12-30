#!/usr/bin/env node
// Finds pages of AI Skills Navigator that no longer exist.
//
// The exam pages link practice assessments there (`https://aiskillsnavigator.microsoft.com/credentials/cert-<id>`)
// and the lab pages link free labs (`/labs/lab-<id>`). The site answers HTTP 200 to every address, also to one that
// is gone or was never there, so lychee calls them all fine. (On 2026-12-30 two lab pages linked a lab that Microsoft
// had taken away.) The site itself reads its pages from a public catalog, which needs no sign-in and answers 404
// with "Content with ID '...' not found" for a page that is gone.
//
// This script runs between lychee and `scripts/link-failures.mjs`, like youtube-availability.mjs and
// levelup-availability.mjs: it reads the AI Skills Navigator links of lychee's report, asks the catalog about each page
// and adds the ones that are gone to the report's `error_map` as dead links. Everything after that is the existing Link
// Checker: reported after two runs on different days, in the one running issue.
//
// What counts as gone: HTTP 404 or 410 with the catalog's "not found", or an entry that says `deleted`. Any other answer
// (a 404 without that text, as after a move of the catalog, a 403, a 429, a 5xx, a timeout, a network error, an entry
// without the id that was asked for) says nothing: such a link is added as one without a clear answer, and the Link Checker
// asks a person to open it when that lasts ten days. More than MAX_GONE links gone, or (with at least 20 asked) more than
// MAX_GONE_SHARE of them, look like a change of the catalog, and nothing is added.
//
// Not asked about: the practice assessment on the archived page of a retired exam. It goes when the exam goes.
//
// Dependency-free Node. The report is only rewritten when a link is added to it.
//
// Environment (all optional):
//   LYCHEE_JSON                   lychee/external.json   the report to read and, when needed, rewrite
//   SKILLS_NAVIGATOR_CHECK        1                      0 switches the check off
//   SKILLS_NAVIGATOR_CATALOG_URL  (CATALOG_URL below)    tests send the requests to a local server
//   REQUEST_INTERVAL_MS           500
//   REQUEST_TIMEOUT_MS            20000
//   MAX_RUN_MS                    180000                 after this long the links not asked yet stay unanswered
//   MAX_GONE                      10
//   MAX_GONE_SHARE                0.25
//   DRY_RUN                       0                      1 prints what would change and writes nothing
//   GITHUB_STEP_SUMMARY           a file the job summary is appended to

import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  addFailedEntries,
  collectSuccessfulLinks,
  envNumber,
  looksLikeAChange,
  sleep,
} from "./lib/report-dead-links.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USER_AGENT = "msfthub-link-check (+https://msfthub.com)";
export const CATALOG_URL =
  "https://api.projectorono.microsoft.com/contentrec/v1/catalog";

/** The page an AI Skills Navigator address opens: { id } or null (the start page, any other page or site). */
export function navigatorPage(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  if (parsed.hostname.toLowerCase() !== "aiskillsnavigator.microsoft.com")
    return null;
  const match =
    /^(?:\/[a-z]{2}-[a-z]{2})?\/[a-z-]+\/([a-z]+-[0-9a-f]{16,})\/?$/i.exec(
      parsed.pathname,
    );
  return match ? { id: match[1].toLowerCase() } : null;
}

/** Whether a page of the built site is in the archive (retired exams and their labs, expired offers). */
const isArchived = (page) =>
  /(^|\/)certs\/archive\//.test(String(page).replace(/\\/g, "/"));

/**
 * The AI Skills Navigator links of a lychee report: Map of link -> { target, pages }, without the practice
 * assessments (`cert-...`) that only archived pages link.
 */
export function collectNavigatorLinks(report) {
  const links = collectSuccessfulLinks(report, navigatorPage);
  for (const [url, { target, pages }] of links)
    if (target.id.startsWith("cert-") && [...pages].every(isArchived))
      links.delete(url);
  return links;
}

/** What the catalog says about a page: "ok", "gone" or "unknown" (and why, for a gone one). */
export function pageVerdict(id, status, body = "") {
  let answer = null;
  try {
    answer = JSON.parse(body);
  } catch {
    /* no JSON: nothing can be said */
  }
  if (status === 404 || status === 410)
    return /not found/i.test(String(answer?.error?.message ?? ""))
      ? { verdict: "gone", why: `HTTP ${status}` }
      : { verdict: "unknown" };
  if (status !== 200 || answer?.id !== id) return { verdict: "unknown" };
  return answer.deleted === true
    ? { verdict: "gone", why: "marked as deleted" }
    : { verdict: "ok" };
}

/** The text that becomes the reason of the dead link in the issue. */
export const goneReason = (why) =>
  `AI Skills Navigator: this page no longer exists (Microsoft's catalog: ${why})`;

/** The same for a page the catalog gives no clear answer about. */
export function unansweredReason(status) {
  if (status === null) return "AI Skills Navigator: no answer of the catalog";
  return status === 200
    ? "AI Skills Navigator: the catalog answered something else"
    : `AI Skills Navigator: HTTP ${status} of the catalog`;
}

/**
 * Ask the catalog about every distinct page, one at a time. Returns Map of id -> { verdict, why?, status }
 * (status null for a network error, a timeout or a page that was not asked in time).
 */
export async function askCatalog(ids, options = {}) {
  const {
    catalogUrl = CATALOG_URL,
    intervalMs = 500,
    timeoutMs = 20_000,
    deadlineMs = 180_000,
    fetchImpl = fetch,
  } = options;
  const started = Date.now();
  const answers = new Map();
  for (const id of [...new Set(ids)].sort()) {
    if (answers.size > 0 && intervalMs > 0) await sleep(intervalMs);
    if (Date.now() - started > deadlineMs) {
      answers.set(id, { status: null, verdict: "unknown" });
      continue;
    }
    let status = null;
    let body = "";
    try {
      const response = await fetchImpl(
        `${catalogUrl.replace(/\/$/, "")}/${id}?language=en-US&fallbackPolicy=english`,
        {
          headers: { "user-agent": USER_AGENT, accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      body = await response.text();
      status = response.status;
    } catch {
      status = null;
    }
    answers.set(id, {
      status,
      ...(status === null
        ? { verdict: "unknown" }
        : pageVerdict(id, status, body)),
    });
  }
  return answers;
}

/**
 * Judge a whole report: ask about its AI Skills Navigator pages and add the gone ones. Returns { asked, gone, unknown,
 * tooMany, silent, added, links }: `silent` counts the entries added for pages without a clear answer, `added` those
 * for gone ones, of which none is added when too many look gone (`tooMany`).
 */
export async function checkReport(report, options = {}) {
  const { maxGone = 10, maxGoneShare = 0.25 } = options;
  const links = collectNavigatorLinks(report);
  const answers = await askCatalog(
    [...links.values()].map(({ target }) => target.id),
    options,
  );
  const count = (verdict) =>
    [...answers.values()].filter((answer) => answer.verdict === verdict).length;
  const asked = answers.size;
  const gone = count("gone");
  const tooMany = looksLikeAChange({ asked, gone }, { maxGone, maxGoneShare });
  const add = (verdict, entry) =>
    addFailedEntries(
      report,
      [...links]
        .map(([url, { target, pages }]) => ({
          url,
          pages,
          answer: answers.get(target.id),
        }))
        .filter(({ answer }) => answer.verdict === verdict)
        .map(({ url, pages, answer }) => ({ url, pages, ...entry(answer) })),
    );
  const silent = add("unknown", ({ status }) => ({
    code: status,
    text: unansweredReason(status),
  })).added;
  const dead = tooMany
    ? { added: 0, links: [] }
    : add("gone", ({ why }) => ({ code: 404, text: goneReason(why) }));
  return { asked, gone, unknown: count("unknown"), tooMany, silent, ...dead };
}

function summaryText({ asked, gone, unknown, tooMany, links }) {
  const lines = ["### AI Skills Navigator pages", ""];
  if (asked === 0)
    lines.push("No AI Skills Navigator link in the report to check.");
  else
    lines.push(
      `Asked Microsoft's catalog about ${asked} pages of AI Skills Navigator: ${gone} no longer exist, ${unknown} gave no clear answer.`,
    );
  if (tooMany)
    lines.push(
      "",
      "That many missing pages in one run looks like a change of the catalog, not that many removals. None was added to the report.",
    );
  else if (links.length > 0)
    lines.push(
      "",
      "Added to the report as dead links (reported after two runs on different days):",
      ...links.map((url) => `- ${url}`),
    );
  return `${lines.join("\n")}\n`;
}

export async function main(e = process.env) {
  if (e.SKILLS_NAVIGATOR_CHECK === "0") {
    console.log(
      "AI Skills Navigator check is switched off (SKILLS_NAVIGATOR_CHECK=0).",
    );
    return;
  }
  const file = resolve(ROOT, e.LYCHEE_JSON || "lychee/external.json");
  if (!existsSync(file)) {
    console.warn(
      `::warning::No lychee report at ${file}: no AI Skills Navigator check.`,
    );
    return;
  }
  let report;
  try {
    report = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    console.warn(
      `::warning::lychee's report is not valid JSON (${err.message}): no AI Skills Navigator check. The judging step will say what is wrong.`,
    );
    return;
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) return;
  const result = await checkReport(report, {
    catalogUrl: e.SKILLS_NAVIGATOR_CATALOG_URL || CATALOG_URL,
    intervalMs: envNumber(e.REQUEST_INTERVAL_MS, 500),
    timeoutMs: envNumber(e.REQUEST_TIMEOUT_MS, 20_000),
    deadlineMs: envNumber(e.MAX_RUN_MS, 180_000),
    maxGone: envNumber(e.MAX_GONE, 10),
    maxGoneShare: envNumber(e.MAX_GONE_SHARE, 0.25),
  });
  const text = summaryText(result);
  process.stdout.write(text);
  if (e.GITHUB_STEP_SUMMARY) appendFileSync(e.GITHUB_STEP_SUMMARY, `${text}\n`);
  if (result.tooMany)
    console.warn(
      `::warning::${result.gone} of ${result.asked} AI Skills Navigator pages look gone at once: not trusted, nothing added.`,
    );
  if (result.added + result.silent > 0 && e.DRY_RUN !== "1")
    writeFileSync(file, JSON.stringify(report));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // The check is an addition to the link check: its own failure never stops the judging
  main(process.env).catch((err) =>
    console.warn(
      `::warning::The AI Skills Navigator check failed: ${err.message}`,
    ),
  );
}
