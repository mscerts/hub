#!/usr/bin/env node
/**
 * Course Ended Pages (docs/monitors/course-ended-pages.md): pages on our courses that Microsoft has marked as ended.
 *
 *   node scripts/course-ended-pages.mjs
 *
 * Microsoft says in the title of a page that what it describes has ended or was replaced: "(legacy)", "(retired)",
 * "Deprecated ...". A course never takes such a page (scripts/lib/course-classic.mjs), but the mark can come after the
 * course was built. Once a week this compares the pages of every course (src/data_files/courses, without the previous
 * courses) with the titles in learnsync's documentation catalog, and keeps ONE issue with the pages to replace:
 * created with the first one, rewritten with a comment when the list changes, closed when the list is empty.
 *
 * Nothing is written into the repository and nothing is asked of Learn. Failsafe: a catalog that cannot be read or has
 * fewer than MIN_PAGES pages stops the run with exit code 1 and leaves the issue alone.
 *
 * Environment: CREATE_ISSUES=1 (without it the list is only printed), DRY_RUN=1 (the same, whatever CREATE_ISSUES
 * says), GH_TOKEN (`issues: write`), COURSES_DIR, LEARNSYNC_DIR (a checkout of mscerts/learnsync; else its raw file on
 * GitHub), LEARNSYNC_RAW, MIN_PAGES (default 50000), ERROR_FILE, GITHUB_OUTPUT (`check_failed`), TODAY, GH_CLI_SCRIPT
 * (tests only).
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { closeOpenIssues } from "./failure-issue.mjs";
import { writeOutput } from "./lib/actions.mjs";
import { isClassic } from "./lib/course-classic.mjs";
import { eachPick } from "./lib/course-format.mjs";
import { learnPath } from "./lib/course-scope.mjs";
import { ensureLabel, listOpenIssues, makeGh } from "./lib/gh.mjs";

export const ISSUE_TITLE = "Courses: pages that Microsoft marks as ended";
export const ISSUE_LABEL = "courses";
const LABEL_LOOK = {
  color: "0e8a16",
  description: "The study guide courses of the exams",
};
const RAW = "https://raw.githubusercontent.com/mscerts/learnsync/main/data";

/** The pages of the courses: Map path -> Map exam code -> the task that has it. Previous courses are history. */
export function pagesOfCourses(dir) {
  const pages = new Map();
  for (const name of readdirSync(dir).sort()) {
    const code = /^([A-Z]{2,3}-\d{3,4})(\.next)?\.json$/.exec(name)?.[1];
    if (!code) continue;
    const course = JSON.parse(readFileSync(join(dir, name), "utf8"));
    for (const { group, task, pick } of eachPick(course)) {
      const { path } = pick.target;
      if (!pages.has(path)) pages.set(path, new Map());
      const where = task.foundation ? `${group.title} (basics)` : task.text;
      if (!pages.get(path).has(code)) pages.get(path).set(code, where);
    }
  }
  return pages;
}

/** The pages whose title on Learn says that they have ended: [{ path, title, exams: [[code, task]] }], by address. */
export function endedPages(pages, catalog) {
  const ended = [];
  for (const { url, title } of catalog) {
    if (!url?.startsWith("https://learn.microsoft.com/")) continue;
    const path = learnPath(url);
    if (pages.has(path) && isClassic({ title, path }))
      ended.push({ path, title, exams: [...pages.get(path)] });
  }
  return ended.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Text from Learn in a table cell: no markup, no mention, no new cell. */
const cell = (text) =>
  String(text)
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\|[\]<>`*_@#]/g, (c) => `&#${c.charCodeAt(0)};`)
    .trim();

export const reportOf = (ended) =>
  [
    `Microsoft's title of ${ended.length === 1 ? "a page" : `${ended.length} pages`} on our courses says that what it describes has ended or was replaced.`,
    "",
    "| Page | Course | Skill |",
    "| --- | --- | --- |",
    ...ended.flatMap(({ path, title, exams }) =>
      exams.map(
        ([code, task]) =>
          `| [${cell(title)}](https://learn.microsoft.com${path}) | ${code} | ${cell(task)} |`,
      ),
    ),
    "",
    "For each page, open it: the note at its top usually links the current one. Then change the course, which keeps the choice for every rebuild:",
    "",
    "```bash",
    "node scripts/course-add.mjs <CODE> --drop <address of the ended page> --reason <why> --write",
    "node scripts/course-add.mjs <CODE> --task <task key> --page <address of the current page> --quote <a sentence of it> --write",
    "```",
    "",
    "The check runs every week and closes this issue when no course has such a page any more ([runbook](https://github.com/mscerts/hub/blob/main/docs/monitors/course-ended-pages.md)).",
    "",
  ].join("\n");

async function readCatalog({ env, fetchImpl }) {
  if (env.LEARNSYNC_DIR)
    return JSON.parse(
      readFileSync(
        join(env.LEARNSYNC_DIR, "data", "docs-catalog.json"),
        "utf8",
      ),
    );
  const url = `${env.LEARNSYNC_RAW || RAW}/docs-catalog.json`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.message}`);
      await new Promise((done) =>
        setTimeout(done, Number(env.RETRY_DELAY_MS ?? 5000)),
      );
    }
  }
}

/** Puts the issue into the state the list asks for. Returns what was done. */
export function keepIssue({ gh, ended, today }) {
  const [open] = listOpenIssues(gh, {
    title: ISSUE_TITLE,
    label: ISSUE_LABEL,
    body: true,
  });
  if (!ended.length) {
    if (!open) return "no issue is open";
    const { failures } = closeOpenIssues({
      gh,
      title: ISSUE_TITLE,
      label: ISSUE_LABEL,
      comment: `No course has a page that Microsoft marks as ended (checked on ${today}).`,
    });
    if (failures.length) throw new Error(failures.join("; "));
    return "closed the issue";
  }
  const body = reportOf(ended);
  if (!open) {
    ensureLabel(gh, ISSUE_LABEL, LABEL_LOOK);
    const about = ["--title", ISSUE_TITLE, "--label", ISSUE_LABEL];
    gh(["issue", "create", ...about, "--body-file", "-"], body);
    return "created the issue";
  }
  if (open.body?.trim() === body.trim()) return "the issue says so already";
  gh(["issue", "edit", String(open.number), "--body-file", "-"], body);
  gh(
    ["issue", "comment", String(open.number), "--body-file", "-"],
    `The list changed on ${today}: it has ${ended.length} ${ended.length === 1 ? "page" : "pages"} now.`,
  );
  return "rewrote the issue";
}

export async function main(env = process.env, deps = {}) {
  const { fetchImpl = globalThis.fetch, log = console.log } = deps;
  const output = (failed) =>
    env.GITHUB_OUTPUT &&
    writeOutput(env.GITHUB_OUTPUT, { check_failed: String(failed) });
  try {
    const catalog = await readCatalog({ env, fetchImpl });
    const least = Number(env.MIN_PAGES ?? 50_000);
    if (!Array.isArray(catalog) || catalog.length < least)
      throw new Error(
        `learnsync's documentation catalog has ${catalog?.length ?? "no"} pages, expected at least ${least}`,
      );
    const pages = pagesOfCourses(
      env.COURSES_DIR || join("src", "data_files", "courses"),
    );
    const ended = endedPages(pages, catalog);
    log(
      `${pages.size} pages on the courses, ${ended.length} that Microsoft marks as ended.`,
    );
    for (const { path, title, exams } of ended)
      log(`  ${path} | ${title} | ${exams.map(([code]) => code).join(", ")}`);
    if (env.CREATE_ISSUES === "1" && env.DRY_RUN !== "1") {
      const gh = deps.gh ?? makeGh({ ghCliScript: env.GH_CLI_SCRIPT });
      const today = env.TODAY || new Date().toISOString().slice(0, 10);
      log(`Issue: ${keepIssue({ gh, ended, today })}.`);
    }
    output(false);
    return 0;
  } catch (error) {
    const message = `The weekly check for ended course pages stopped: ${error.message}`;
    log(message);
    if (env.ERROR_FILE) writeFileSync(env.ERROR_FILE, `${message}\n`);
    output(true);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
