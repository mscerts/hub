#!/usr/bin/env node
/**
 * Schedule Watch (docs/monitors/schedule-watch.md): scheduled workflows that have had no good run for too long.
 *
 *   node scripts/schedule-watch.mjs
 *
 * A monitor opens an issue when its own script notices a problem. When the script crashes, the job runs out of time, a
 * push is rejected three times or GitHub stops starting the job, there is only a red mark on the Actions page, or
 * nothing at all. Once a day this asks GitHub for the last good run of every workflow with a schedule and keeps ONE
 * issue with the ones that are overdue: created with the first one, rewritten with a comment when the list changes,
 * closed when it is empty.
 *
 * How long a job may go without a good run follows from its own timetable: the longest pause between two planned runs,
 * a day on top (two days for a job that runs less than once a day), and six hours because GitHub often starts a job
 * late. So one failed run of a daily job says nothing, two in a row do. A good run by hand counts as well. A workflow
 * that somebody disabled on GitHub is left out.
 *
 * Nothing is written into the repository.
 *
 * Environment: CREATE_ISSUES=1 (without it the list is only printed), DRY_RUN=1 (the same, whatever CREATE_ISSUES
 * says), GH_TOKEN (`actions: read`, `contents: read`, `issues: write`), GITHUB_REPOSITORY, WORKFLOWS_DIR, ERROR_FILE,
 * GITHUB_OUTPUT (`check_failed`), GH_CLI_SCRIPT (tests only).
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeOutput } from "./lib/actions.mjs";
import { makeGh } from "./lib/gh.mjs";
import { keepListIssue } from "./lib/list-issue.mjs";

export const ISSUE_TITLE = "Scheduled jobs without a good run";
export const ISSUE_LABEL = "bug";
// this check itself: it is running, so its last good run says nothing
const SELF = "schedule-watch.yml";
// fewer workflows with a schedule than this and the folder is not the repository's
const MIN_JOBS = 10;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The values of one field of a cron line: "*", "5", "1,15", "9-17", "*\/6". */
function valuesOf(field, low, high) {
  const values = new Set();
  for (const part of field.split(",")) {
    const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new Error(`cannot read "${part}" in a cron line`);
    const step = Number(m[3] ?? 1);
    const from = m[1] === undefined ? low : Number(m[1]);
    const to =
      m[2] !== undefined
        ? Number(m[2])
        : m[1] === undefined || m[3]
          ? high
          : from;
    if (step < 1 || from < low || to > high)
      throw new Error(`"${part}" in a cron line is out of range`);
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

/** The longest pause in milliseconds between two planned runs of these cron lines (UTC). */
export function longestPause(crons) {
  const start = Date.UTC(2026, 0, 1);
  const times = [];
  for (const cron of crons) {
    const fields = cron.trim().split(/\s+/);
    if (fields.length !== 5) throw new Error(`"${cron}" is not a cron line`);
    const minutes = valuesOf(fields[0], 0, 59);
    const hours = valuesOf(fields[1], 0, 23);
    const days = valuesOf(fields[2], 1, 31);
    const months = valuesOf(fields[3], 1, 12);
    const weekdays = valuesOf(fields[4], 0, 7);
    if (weekdays.has(7)) weekdays.add(0);
    // two years, so that every pause between months is in it
    for (let i = 0; i < 731; i++) {
      const day = new Date(start + i * DAY);
      if (!months.has(day.getUTCMonth() + 1)) continue;
      const byDate = days.has(day.getUTCDate());
      const byWeekday = weekdays.has(day.getUTCDay());
      // cron takes either of them when both are given
      const both = fields[2] !== "*" && fields[4] !== "*";
      if (both ? !byDate && !byWeekday : !byDate || !byWeekday) continue;
      for (const hour of hours)
        for (const minute of minutes)
          times.push(day.getTime() + hour * HOUR + minute * 60_000);
    }
  }
  times.sort((a, b) => a - b);
  let longest = 0;
  for (let i = 1; i < times.length; i++)
    longest = Math.max(longest, times[i] - times[i - 1]);
  if (!longest) throw new Error(`"${crons.join('", "')}" is not a timetable`);
  return longest;
}

/** How long a job with this timetable may go without a good run, in milliseconds. */
export function limitOf(crons) {
  const pause = longestPause(crons);
  return pause + (pause <= DAY ? DAY : 2 * DAY) + 6 * HOUR;
}

/** { file, name, crons } of every workflow file with a schedule. */
export function scheduledJobs(files) {
  const jobs = [];
  for (const { file, text } of files) {
    const crons = [...text.matchAll(/^\s*-\s*cron:\s*(["'])(.+?)\1/gm)].map(
      (m) => m[2],
    );
    if (crons.length === 0) continue;
    const name = /^name:\s*(.+?)\s*$/m.exec(text)?.[1] ?? file;
    jobs.push({ file, name: name.replace(/^(["'])(.*)\1$/, "$2"), crons });
  }
  return jobs;
}

const startOf = (run) => Date.parse(run.run_started_at ?? run.created_at);
const isGood = (run) => run.conclusion === "success";

/**
 * null for a job in time, else what the issue says about it: { good, bad }, its last good run and the first bad one
 * after it (either can be missing). `runs` are its scheduled runs, newest first. Two more questions are asked only when
 * they matter: `byHand` is the last good run by hand, and `changed` the day its file was last changed, because a job
 * with a new timetable has not had its first run yet.
 */
export function lateness({ runs, limit, now, byHand, changed }) {
  const inTime = (run) => run && now - startOf(run) <= limit;
  const done = runs.filter((run) => run.status === "completed");
  let good = done.find(isGood) ?? null;
  if (inTime(good)) return null;
  const manual = byHand();
  if (inTime(manual)) return null;
  if (manual && (!good || startOf(manual) > startOf(good))) good = manual;
  const bad = done.filter(
    (run) => !isGood(run) && (!good || startOf(run) > startOf(good)),
  );
  if (bad.length === 0 && now - Date.parse(changed()) <= limit) return null;
  return { good, bad: bad.at(-1) ?? null };
}

const moment = (run) =>
  `${new Date(startOf(run)).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "long", timeStyle: "short", hour12: false }).replace(" at ", ", ")} UTC`;
const span = (ms) =>
  ms < 2 * DAY
    ? `${Math.round(ms / HOUR)} hours`
    : `${Math.floor(ms / DAY)} days`;

/** The text of the issue, "" when no job is overdue. `late` = [{ file, name, limit, good, bad }]. */
export function reportOf(late, { repo, server = "https://github.com" }) {
  if (late.length === 0) return "";
  const page = (file) => `${server}/${repo}/actions/workflows/${file}`;
  const rows = late.map(({ file, name, limit, good, bad }) => {
    const last = good ? `[${moment(good)}](${good.html_url})` : "none";
    const first = bad
      ? `[${moment(bad)}](${bad.html_url}), ${bad.conclusion}`
      : "none, GitHub did not start it";
    return `| [${name.replace(/\|/g, "\\|")}](${page(file)}) | ${last} | ${first} | ${span(limit)} |`;
  });
  return [
    "These jobs run on a timetable and have had no good run for longer than they may. A job that crashes, or that GitHub does not start, only shows on the Actions page.",
    "",
    "| Job | Last good run | First bad run after it | May go without |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "**What to do**",
    "",
    "1. Open the bad run and read the step with the red mark. A job without a bad run was not started: look at its page.",
    "2. Fix the cause, then start the job with **Run workflow** on its page, or wait for its next run.",
    "3. A job that is no longer wanted: take the `schedule` out of its file, or disable it on its page.",
    "",
    "The daily check closes this issue once every job has had a good run again. Runbook: `docs/monitors/schedule-watch.md`.",
  ].join("\n");
}

const RUN_FIELDS = "{status, conclusion, created_at, run_started_at, html_url}";

/** The overdue jobs, in the order of their files, and the ones somebody disabled. */
export function checkJobs({ jobs, gh, repo, now }) {
  const ask = (path, jq) => {
    const out = gh(["api", `repos/${repo}/${path}`, "--jq", jq]);
    try {
      return JSON.parse(out);
    } catch {
      throw new Error(`GitHub's answer to ${path} is not JSON`);
    }
  };
  const states = new Map(
    ask("actions/workflows?per_page=100", "[.workflows[] | {path, state}]").map(
      ({ path, state }) => [path.split("/").pop(), state],
    ),
  );
  const late = [];
  const disabled = [];
  for (const { file, name, crons } of jobs) {
    if (file === SELF) continue;
    if (states.get(file) === "disabled_manually") {
      disabled.push(name);
      continue;
    }
    const runs = (query) =>
      ask(
        `actions/workflows/${file}/runs?${query}`,
        `[.workflow_runs[] | ${RUN_FIELDS}]`,
      );
    const limit = limitOf(crons);
    const found = lateness({
      runs: runs("event=schedule&per_page=50"),
      limit,
      now,
      byHand: () =>
        runs("event=workflow_dispatch&status=success&per_page=1")[0],
      changed: () =>
        ask(
          `commits?path=.github/workflows/${file}&per_page=1`,
          "[.[].commit.committer.date]",
        )[0],
    });
    if (found) late.push({ file, name, limit, ...found });
  }
  return { late, disabled };
}

export async function main(env = process.env, deps = {}) {
  const { log = console.log, now = Date.now() } = deps;
  const output = (failed) =>
    env.GITHUB_OUTPUT &&
    writeOutput(env.GITHUB_OUTPUT, { check_failed: String(failed) });
  try {
    const gh = deps.gh ?? makeGh({ ghCliScript: env.GH_CLI_SCRIPT });
    const repo = env.GITHUB_REPOSITORY || "mscerts/hub";
    const dir = env.WORKFLOWS_DIR || join(".github", "workflows");
    const jobs = scheduledJobs(
      readdirSync(dir)
        .filter((file) => /\.ya?ml$/.test(file))
        .sort()
        .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") })),
    );
    const least = Number(env.MIN_JOBS ?? MIN_JOBS);
    if (jobs.length < least)
      throw new Error(
        `found ${jobs.length} workflows with a schedule in ${dir}, expected at least ${least}`,
      );
    const { late, disabled } = checkJobs({ jobs, gh, repo, now });
    log(
      `${jobs.length} workflows with a schedule, ${late.length} without a good run for too long.`,
    );
    for (const { name, good, bad, limit } of late)
      log(
        `  ${name} | last good run: ${good ? moment(good) : "none"} | first bad run after it: ${bad ? moment(bad) : "none"} | may go without for ${span(limit)}`,
      );
    if (disabled.length) log(`Disabled on GitHub: ${disabled.join(", ")}.`);
    if (env.CREATE_ISSUES === "1" && env.DRY_RUN !== "1") {
      const done = keepListIssue({
        gh,
        title: ISSUE_TITLE,
        label: ISSUE_LABEL,
        body: reportOf(late, { repo, server: env.GITHUB_SERVER_URL }),
        changed: `The list changed: ${late.length} ${late.length === 1 ? "job is" : "jobs are"} overdue now.`,
        empty: "Every scheduled job has had a good run again.",
        today: new Date(now).toISOString().slice(0, 10),
      });
      log(`Issue: ${done}.`);
    }
    output(false);
    return 0;
  } catch (error) {
    const message = `The daily check for scheduled jobs without a good run stopped: ${error.message}`;
    log(message);
    if (env.ERROR_FILE) writeFileSync(env.ERROR_FILE, `${message}\n`);
    output(true);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
