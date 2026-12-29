// Tests for scripts/schedule-watch.mjs (docs/monitors/schedule-watch.md): made-up workflow files, an in-memory GitHub.

import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  ISSUE_TITLE,
  lateness,
  limitOf,
  longestPause,
  main,
  reportOf,
  scheduledJobs,
} from "../../scripts/schedule-watch.mjs";

const HOUR = 3_600_000;
const NOW = Date.parse("2027-03-10T22:25:00Z");
const run = (day, conclusion = "success", more = {}) => ({
  status: "completed",
  conclusion,
  created_at: `2027-03-${day}:00Z`,
  html_url: `https://github.com/o/r/actions/runs/${day.replace(/\D/g, "")}`,
  ...more,
});
const daily = {
  limit: limitOf(["0 7 * * *"]),
  now: NOW,
  byHand: () => undefined,
  changed: () => "2026-01-01T00:00:00Z",
};

test("the limit follows from the job's own timetable", () => {
  const hours = (...crons) => longestPause(crons) / HOUR;
  assert.equal(hours("0 7 * * *"), 24);
  assert.equal(hours("0 6 * * 1"), 168);
  assert.equal(hours("0 6 * * 1-5"), 72);
  assert.equal(hours("17 5 * * *", "17 11,17,23 * * *"), 6);
  assert.equal(hours("0 */6 * * *"), 6);
  // the first day of every second month: July and August
  assert.equal(hours("20 9 1 */2 *"), 62 * 24);
  // the 1st or a Monday: cron takes either
  assert.equal(hours("0 0 1 * 1"), 168);
  assert.equal(limitOf(["0 7 * * *"]) / HOUR, 54);
  assert.equal(limitOf(["0 6 * * 1"]) / HOUR, 222);
  assert.throws(() => longestPause(["0 25 * * *"]), /out of range/);
  assert.throws(() => longestPause(["0 7 * *"]), /not a cron line/);
  assert.throws(() => longestPause(["0 7 * * MON"]), /cannot read "MON"/);
  assert.throws(() => longestPause(["0 7 30 2 *"]), /not a timetable/);
});

test("the timetable of every workflow of the repository can be read", () => {
  const dir = new URL("../../.github/workflows/", import.meta.url);
  const jobs = scheduledJobs(
    readdirSync(dir).map((file) => ({
      file,
      text: readFileSync(new URL(file, dir), "utf8"),
    })),
  );
  assert.ok(jobs.length > 25);
  assert.ok(jobs.some((job) => job.file === "schedule-watch.yml"));
  for (const { file, name, crons } of jobs) {
    const hours = limitOf(crons) / HOUR;
    assert.ok(hours >= 30 && hours <= 70 * 24, `${file}: ${hours} hours`);
    assert.doesNotMatch(name, /^["']|\.yml$/);
  }
});

test("a workflow counts with its name and its schedule, not with a line that is commented out", () => {
  const jobs = scheduledJobs([
    {
      file: "a.yml",
      text: 'name: "News"\non:\n  schedule:\n    - cron: "17 5 * * *" # early\n    # - cron: "0 0 * * *"\n    - cron: \'17 11 * * *\'\n',
    },
    { file: "ci.yml", text: "name: CI\non:\n  push:\n" },
  ]);
  assert.deepEqual(jobs, [
    { file: "a.yml", name: "News", crons: ["17 5 * * *", "17 11 * * *"] },
  ]);
});

test("one failed run of a daily job says nothing, two in a row do", () => {
  const good = run("08T07:05");
  const first = run("09T07:05", "failure");
  const second = run("10T07:05", "failure");
  // the evening of the first failure
  assert.equal(
    lateness({ ...daily, now: NOW - 24 * HOUR, runs: [first, good] }),
    null,
  );
  assert.deepEqual(lateness({ ...daily, runs: [second, first, good] }), {
    good,
    bad: first,
  });
  // a run that is still going is neither good nor bad
  const going = run("10T22:00", null, { status: "in_progress" });
  assert.equal(
    lateness({ ...daily, runs: [going, second, first, good] }).bad,
    first,
  );
  // cancelled and timed out runs are bad ones
  const timeout = run("09T07:05", "timed_out");
  assert.equal(lateness({ ...daily, runs: [timeout, good] }).bad, timeout);
});

test("a run that was started again counts from its second start", () => {
  const again = run("07T07:05", "success", {
    run_started_at: "2027-03-10T09:00:00Z",
  });
  assert.equal(lateness({ ...daily, runs: [again] }), null);
});

test("a good run by hand counts", () => {
  const runs = [run("09T07:05", "failure"), run("07T07:05")];
  const byHand = () => run("10T12:00");
  assert.equal(lateness({ ...daily, runs, byHand }), null);
  // an old one is still the last good run
  const old = run("08T07:30");
  assert.deepEqual(lateness({ ...daily, runs, byHand: () => old }), {
    good: old,
    bad: runs[0],
  });
});

test("a job that GitHub does not start is overdue, one with a new timetable is not yet", () => {
  const weekly = [run("05T06:00")];
  assert.deepEqual(lateness({ ...daily, runs: weekly }), {
    good: weekly[0],
    bad: null,
  });
  const changed = () => "2027-03-10T08:00:00Z";
  assert.equal(lateness({ ...daily, runs: weekly, changed }), null);
  assert.equal(lateness({ ...daily, runs: [], changed }), null);
  assert.deepEqual(lateness({ ...daily, runs: [] }), { good: null, bad: null });
  // a change of the file does not hide runs that failed
  const failed = [run("09T07:05", "failure"), run("07T07:05")];
  assert.ok(lateness({ ...daily, runs: failed, changed }));
});

test("the issue names the job, its last good and its first bad run, and reads the same every day", () => {
  const late = [
    {
      file: "news.yml",
      name: "News | feeds",
      limit: limitOf(["0 7 * * *"]),
      good: run("07T07:05"),
      bad: run("08T07:05", "failure"),
    },
    {
      file: "esi.yml",
      name: "ESI",
      limit: limitOf(["17 5,11,17,23 * * *"]),
      good: null,
      bad: null,
    },
  ];
  const text = reportOf(late, { repo: "o/r" });
  assert.ok(
    text.includes(
      "| [News \\| feeds](https://github.com/o/r/actions/workflows/news.yml) | [March 7, 2027, 07:05 UTC](https://github.com/o/r/actions/runs/070705) | [March 8, 2027, 07:05 UTC](https://github.com/o/r/actions/runs/080705), failure | 2 days |",
    ),
    text,
  );
  assert.ok(
    text.includes("| none | none, GitHub did not start it | 36 hours |"),
  );
  assert.equal(reportOf([], { repo: "o/r" }), "");
});

const WORKFLOWS = {
  "news.yml": 'name: News\non:\n  schedule:\n    - cron: "0 7 * * *"\n',
  "links.yml": 'name: Links\non:\n  schedule:\n    - cron: "0 9 * * *"\n',
  "off.yml": 'name: Off\non:\n  schedule:\n    - cron: "0 5 * * *"\n',
  "schedule-watch.yml":
    'name: Schedule Watch\non:\n  schedule:\n    - cron: "0 22 * * *"\n',
  "ci.yml": "name: CI\non:\n  push:\n",
};

/** GitHub with these runs per workflow file; issues are kept in memory. */
function fakeGitHub(runs) {
  const issues = [];
  const asked = [];
  const gh = (args, input) => {
    const [command, sub] = args;
    if (command === "api") {
      const path = sub.replace("repos/o/r/", "");
      asked.push(path);
      if (path.startsWith("actions/workflows?"))
        return JSON.stringify(
          Object.keys(WORKFLOWS).map((file) => ({
            path: `.github/workflows/${file}`,
            state: file === "off.yml" ? "disabled_manually" : "active",
          })),
        );
      const file = /^actions\/workflows\/([^/]+)\/runs/.exec(path)?.[1];
      if (file)
        return JSON.stringify(
          path.includes("event=schedule") ? (runs[file] ?? []) : [],
        );
      if (path.startsWith("commits?")) return '["2026-01-01T00:00:00Z"]';
    }
    if (command === "label") return "";
    const open = issues.filter((issue) => issue.state === "open");
    if (sub === "list") return JSON.stringify(open);
    const issue = issues.find((one) => String(one.number) === args[2]);
    if (sub === "view") return JSON.stringify({ body: issue.body });
    if (sub === "create") {
      const title = args[args.indexOf("--title") + 1];
      issues.push({ number: 7, title, body: input, state: "open" });
      return "https://github.com/o/r/issues/7";
    }
    if (sub === "edit") issue.body = input;
    if (sub === "close") issue.state = "closed";
    return "";
  };
  return { gh, issues, asked };
}

async function world(t, runs, more = {}) {
  const dir = mkdtempSync(join(tmpdir(), "schedule-watch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(WORKFLOWS))
    writeFileSync(join(dir, file), text);
  const env = {
    WORKFLOWS_DIR: dir,
    GITHUB_REPOSITORY: "o/r",
    MIN_JOBS: "3",
    CREATE_ISSUES: "1",
    ERROR_FILE: join(dir, "error.md"),
    GITHUB_OUTPUT: join(dir, "output.txt"),
    ...more,
  };
  const github = fakeGitHub(runs);
  const lines = [];
  const check = (now = NOW, gh = github.gh) =>
    main(env, { gh, now, log: (line) => lines.push(line) });
  return { ...github, env, lines, check };
}

test("one issue: created for an overdue job, left alone the next day, closed after a good run", async (t) => {
  const runs = {
    "news.yml": [
      run("10T07:05", "failure"),
      run("09T07:05", "failure"),
      run("08T07:05"),
    ],
    "links.yml": [run("10T09:05")],
  };
  const { issues, asked, env, lines, check } = await world(t, runs);
  assert.equal(await check(), 0);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].title, ISSUE_TITLE);
  assert.match(issues[0].body, /\[News\]/);
  // neither the job in time, nor the one somebody disabled, nor this check itself
  assert.doesNotMatch(issues[0].body, /\[Links\]|\[Off\]|\[Schedule Watch\]/);
  assert.ok(!asked.some((path) => /off\.yml|schedule-watch\.yml/.test(path)));
  assert.ok(lines.includes("Disabled on GitHub: Off."));
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /check_failed=false/);

  runs["links.yml"].unshift(run("11T09:05"));
  runs["news.yml"].unshift(run("11T07:05", "failure"));
  assert.equal(await check(NOW + 24 * HOUR), 0);
  assert.equal(lines.at(-1), "Issue: the issue says so already.");

  runs["news.yml"].unshift(run("12T07:05"));
  runs["links.yml"].unshift(run("12T09:05"));
  assert.equal(await check(NOW + 48 * HOUR), 0);
  assert.equal(issues[0].state, "closed");
});

test("without CREATE_ISSUES, and in a dry run, the list is only printed", async (t) => {
  for (const more of [{ CREATE_ISSUES: "" }, { DRY_RUN: "1" }]) {
    const { issues, lines, check } = await world(t, {}, more);
    assert.equal(await check(), 0);
    assert.equal(issues.length, 0);
    assert.ok(lines.some((line) => line.startsWith("  News | last good run")));
  }
});

test("a check that cannot do its work says so and touches no issue", async (t) => {
  const { issues, env, check } = await world(t, {});
  const refused = () => {
    throw new Error("gh api failed: HTTP 403");
  };
  assert.equal(await check(NOW, refused), 1);
  assert.match(readFileSync(env.ERROR_FILE, "utf8"), /stopped: .*HTTP 403/);
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /check_failed=true/);
  env.MIN_JOBS = "10";
  assert.equal(await check(), 1);
  assert.match(readFileSync(env.ERROR_FILE, "utf8"), /expected at least 10/);
  assert.equal(issues.length, 0);
});
