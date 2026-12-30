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
 * It also takes over the new titles that Learn gave our pages (course-titles.mjs): with WRITE_TITLES=1 the course files,
 * the decision lists and the course pages are written, and the workflow commits them. More than MAX_TITLES at once look
 * like a change of the catalog and not like the work of a week: nothing is written then, and a second issue asks a
 * person to look.
 *
 * Nothing is asked of Learn. Failsafe: a catalog that cannot be read or has fewer than MIN_PAGES pages stops the run with
 * exit code 1, writes nothing and leaves the issues alone.
 *
 * Environment: CREATE_ISSUES=1 (without it the list is only printed), WRITE_TITLES=1 (take the new titles over), DRY_RUN=1
 * (neither of the two), GH_TOKEN (`issues: write`), COURSES_DIR, LEARNSYNC_DIR (a checkout of mscerts/learnsync; else its
 * raw files on GitHub), LEARNSYNC_RAW, MIN_PAGES (default 50000), MAX_TITLES (default 100), ERROR_FILE, GITHUB_OUTPUT
 * (`check_failed`, `titles_updated`), GITHUB_STEP_SUMMARY, TODAY, GH_CLI_SCRIPT (tests only).
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compareTitles, writeTitles } from "./course-titles.mjs";
import { appendStepSummary, writeOutput } from "./lib/actions.mjs";
import { isClassic } from "./lib/course-classic.mjs";
import { eachPick } from "./lib/course-format.mjs";
import { learnPath } from "./lib/course-scope.mjs";
import { titleReader } from "./lib/course-titles.mjs";
import { makeGh } from "./lib/gh.mjs";
import { readCatalogs } from "./lib/learnsync-catalog.mjs";
import { keepListIssue } from "./lib/list-issue.mjs";

export const ISSUE_TITLE = "Courses: pages that Microsoft marks as ended";
export const TITLES_ISSUE_TITLE = "Courses: old page titles on the cards";
export const ISSUE_LABEL = "courses";
const LABEL_LOOK = {
  color: "0e8a16",
  description: "The study guide courses of the exams",
};
/** The issue about titles shows this many rows: GitHub takes 65,536 characters, and the command prints them all. */
const TITLES_SHOWN = 50;

/** The new titles as a table: what our card says, what Learn says, and the courses. */
const titleRows = (changes) => [
  "| On our card | On Learn now | Course |",
  "| --- | --- | --- |",
  ...changes.map(
    ({ path, from, to, codes }) =>
      `| ${cell(from)} | [${cell(to)}](https://learn.microsoft.com${path}) | ${codes.join(", ")} |`,
  ),
];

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

export const titlesReportOf = (changes) =>
  [
    `Microsoft has given ${changes.length} pages on our courses a new title. That is more than usual for a week, so the program that takes new titles over has changed nothing. The links work.`,
    "",
    "1. Look at the list below. Are these real titles? Then take them over:",
    "",
    "   ```bash",
    "   node scripts/course-titles.mjs --write",
    "   ```",
    "",
    "2. Look through the diff. Most titles only have other words. When a page is about something else now, open it: does it still fit the skill? If it does not, take it off with `node scripts/course-add.mjs <CODE> --drop`.",
    "",
    changes.length > TITLES_SHOWN
      ? `The first ${TITLES_SHOWN} (the command without \`--write\` prints them all):`
      : "The pages:",
    "",
    ...titleRows(changes.slice(0, TITLES_SHOWN)),
    "",
    "The check runs every week and closes this issue when there are fewer again ([runbook](https://github.com/mscerts/hub/blob/main/docs/monitors/course-ended-pages.md)).",
    "",
  ].join("\n");

export async function main(env = process.env, deps = {}) {
  const { fetchImpl = globalThis.fetch, log = console.log } = deps;
  const output = (values) =>
    env.GITHUB_OUTPUT && writeOutput(env.GITHUB_OUTPUT, values);
  try {
    const { docs: catalog, modules } = await readCatalogs({ env, fetchImpl });
    const least = Number(env.MIN_PAGES ?? 50_000);
    if (!Array.isArray(catalog) || catalog.length < least)
      throw new Error(
        `learnsync's documentation catalog has ${catalog?.length ?? "no"} pages, expected at least ${least}`,
      );
    const dir = env.COURSES_DIR || join("src", "data_files", "courses");
    const pages = pagesOfCourses(dir);
    const ended = endedPages(pages, catalog);
    log(
      `${pages.size} pages on the courses, ${ended.length} that Microsoft marks as ended.`,
    );
    for (const { path, title, exams } of ended)
      log(`  ${path} | ${title} | ${exams.map(([code]) => code).join(", ")}`);
    const { changes, files } = compareTitles({
      data: dirname(dir),
      titleNow: titleReader({ docs: catalog, modules }),
    });
    const many = changes.length > Number(env.MAX_TITLES ?? 100);
    log(`${changes.length} pages have a new title on Learn.`);
    if (env.CREATE_ISSUES === "1" && env.DRY_RUN !== "1") {
      const gh = deps.gh ?? makeGh({ ghCliScript: env.GH_CLI_SCRIPT });
      const today = env.TODAY || new Date().toISOString().slice(0, 10);
      const about = { gh, label: ISSUE_LABEL, look: LABEL_LOOK, today };
      const done = keepListIssue({
        ...about,
        title: ISSUE_TITLE,
        body: ended.length ? reportOf(ended) : "",
        changed: `The list changed on ${today}: it has ${ended.length} ${ended.length === 1 ? "page" : "pages"} now.`,
        empty: `No course has a page that Microsoft marks as ended (checked on ${today}).`,
      });
      log(`Issue: ${done}.`);
      const doneTitles = keepListIssue({
        ...about,
        title: TITLES_ISSUE_TITLE,
        body: many ? titlesReportOf(changes) : "",
        changed: `The list changed on ${today}: ${changes.length} pages have a new title now.`,
        empty: `${changes.length} pages have a new title now, few enough for the program (checked on ${today}).`,
      });
      log(`Issue about titles: ${doneTitles}.`);
    }
    // After the issues: a run that could not write them changes no page either.
    const update =
      env.WRITE_TITLES === "1" &&
      env.DRY_RUN !== "1" &&
      !many &&
      files.length > 0;
    if (update) {
      const failed = await writeTitles({
        files,
        root: resolve(dir, "..", "..", ".."),
        env,
        error: log,
      });
      if (failed.length)
        throw new Error(
          `the course page of ${failed.join(", ")} could not be written with the new titles`,
        );
      log(`Took ${changes.length} new titles over.`);
      appendStepSummary(
        env.GITHUB_STEP_SUMMARY,
        [
          `## New titles on the course pages: ${changes.length}`,
          "",
          ...titleRows(changes),
          "",
        ].join("\n"),
      );
    }
    output({ check_failed: "false", titles_updated: String(update) });
    return 0;
  } catch (error) {
    const message = `The weekly check for ended course pages stopped: ${error.message}`;
    log(message);
    if (env.ERROR_FILE) writeFileSync(env.ERROR_FILE, `${message}\n`);
    output({ check_failed: "true", titles_updated: "false" });
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
