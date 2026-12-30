// Properties of ALL workflows, and of the ones that push to main as one set: a
// monitor's own test can only compare itself with the others it knows about.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import * as prettier from "prettier";
import { bashSkipReason, findBash, runBash } from "./helpers/git-remote.mjs";
import {
  codeOf,
  commitStepsOf,
  jobsOf,
  listWorkflowFiles,
  loadWorkflows,
  pushesToMain,
  readText as read,
  root,
  scalar,
  workflowDir,
} from "./helpers/workflows.mjs";

const bash = findBash();

/** Every workflow file (.yml and .yaml) with its text, and whether it pushes to main. */
const workflows = loadWorkflows();
const pushing = workflows.filter((workflow) => workflow.pushes);

// A cron field as a sorted list of numbers: "5", "1,3", "1-3", "*" and steps
// ("every 6", "2-10 every 4").
function expand(field, min, max) {
  const out = new Set();
  for (const part of field.split(",")) {
    const step = part.match(/^(\*|\d+-\d+)\/(\d+)$/);
    if (part === "*") for (let n = min; n <= max; n++) out.add(n);
    else if (step) {
      const [from, to] =
        step[1] === "*" ? [min, max] : step[1].split("-").map(Number);
      for (let n = from; n <= to; n += Number(step[2])) out.add(n);
    } else if (/^\d+-\d+$/.test(part)) {
      const [from, to] = part.split("-").map(Number);
      for (let n = from; n <= to; n++) out.add(n);
    } else if (/^\d+$/.test(part)) out.add(Number(part));
    else throw new Error(`cannot read the cron field "${field}"`);
  }
  return [...out].sort((a, b) => a - b);
}

/** The (weekday, hour, minute) slots of every `- cron:` line of a workflow (day of month and month are taken as "every", the cautious reading). */
function slotsOf(workflow) {
  const slots = [];
  for (const match of workflow.code.matchAll(
    /^\s*- cron: "(\S+) (\S+) (\S+) (\S+) (\S+)"/gm,
  )) {
    const [, minute, hour, , , weekday] = match;
    for (const d of expand(weekday.replace(/^7$/, "0"), 0, 6)) {
      for (const h of expand(hour, 0, 23)) {
        for (const m of expand(minute, 0, 59)) {
          slots.push(
            `${d} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
          );
        }
      }
    }
  }
  return slots;
}

test("every workflow file is valid YAML", async () => {
  // GitHub rejects a workflow it cannot parse and runs nothing, and the
  // monitors' own tests read the steps with regular expressions, so a syntax
  // error would pass them all. A plain scalar with a colon and a space in it
  // (`run: node x --title "Monitor: stopped"`) is the classic mistake: it needs
  // a block scalar or quotes. Prettier's YAML parser throws on such a file.
  for (const workflow of workflows) {
    await assert.doesNotReject(
      prettier.format(workflow.source, { parser: "yaml" }),
      workflow.name,
    );
  }
  // And the parser does reject that mistake.
  await assert.rejects(
    prettier.format(
      [
        "steps:",
        "  - name: x",
        '    run: node a.mjs --title "Monitor: stopped"',
        "",
      ].join("\n"),
      { parser: "yaml" },
    ),
    /Nested mappings are not allowed/,
  );
});

const KNOWN_PUSHERS = [
  "applied-skills-monitor.yml",
  "archive-retired-exams.yml",
  "beta-exam-monitor.yml",
  "channel-watch.yml",
  "course-ended-pages.yml",
  "course-videos-monitor.yml",
  "data-days-watch.yml",
  "lab-registry-monitor.yml",
  "lab-repos-check.yml",
  "learn-content-watch.yml",
  "learn-courses-monitor.yml",
  "learn-url-check.yml",
  "link-checker.yml",
  "measureup-monitor.yml",
  "new-exam-monitor.yml",
  "partner-designations-monitor.yml",
  "retiring-exam-monitor.yml",
  "rss-publish.yml",
  "skills-hub-watch.yml",
  "source-watch.yml",
  "voucher-challenge-monitor.yml",
  "voucher-review.yml",
];

test("the workflows that push to main are the ones the other tests know about", () => {
  // The set is derived from `git push` in the files (.yml and .yaml) and compared
  // with the list above.
  const found = pushing.map((workflow) => workflow.name);
  const added = found.filter((name) => !KNOWN_PUSHERS.includes(name));
  const gone = KNOWN_PUSHERS.filter((name) => !found.includes(name));
  assert.deepEqual(
    found,
    KNOWN_PUSHERS,
    `a workflow that starts pushing must be listed here on purpose (the slot, retry, permission, issue-order and commit-step tests then cover it). Pushes but is not listed: [${added.join(", ")}]. Listed but no longer pushes: [${gone.join(", ")}]`,
  );
  // The step reader agrees: the workflows with a run script that pushes are these.
  assert.deepEqual(
    workflows
      .filter((workflow) => commitStepsOf(workflow).length > 0)
      .map((workflow) => workflow.name),
    found,
    "`git push` appears in a workflow outside the run script of a step (or in a layout the step reader does not understand)",
  );
});

test("no two workflows that push to main start in the same minute on the same weekday", () => {
  const owner = new Map();
  for (const workflow of pushing) {
    const slots = slotsOf(workflow);
    assert.ok(slots.length > 0, `${workflow.name} has a schedule`);
    for (const slot of slots) {
      const other = owner.get(slot);
      assert.ok(
        !other || other === workflow.name,
        `${workflow.name} and ${other} both start at ${slot} (weekday 0 = Sunday, UTC)`,
      );
      owner.set(slot, workflow.name);
    }
  }
});

test("the cron expansion reads lists, ranges, steps and the weekday forms the workflows use", () => {
  assert.deepEqual(expand("*", 0, 6), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(expand("1,3", 0, 6), [1, 3]);
  assert.deepEqual(expand("1-3", 0, 6), [1, 2, 3]);
  assert.deepEqual(expand("*/6", 0, 23), [0, 6, 12, 18]);
  assert.deepEqual(expand("2-10/4", 0, 23), [2, 6, 10]);
  assert.throws(() => expand("MON", 0, 6), /cannot read/);
  const fake = {
    code: '    - cron: "20 0 * * *"\n    - cron: "20 6 * * 1"\n',
  };
  const slots = slotsOf(fake);
  assert.equal(slots.length, 7 + 1);
  assert.ok(slots.includes("3 00:20") && slots.includes("1 06:20"));
});

test("every workflow that pushes retries the push on top of what landed on main meanwhile", () => {
  for (const workflow of pushing) {
    assert.match(
      workflow.code,
      /for attempt in 1 2 3; do\n\s+git pull --rebase && git push && exit 0\n\s+git rebase --abort 2>\/dev\/null \|\| true\n\s+sleep \$\(\(attempt \* 5\)\)\n\s+done\n\s+exit 1/,
      `${workflow.name} pushes without the three tries`,
    );
  }
  // The retry is what protects two runs that do start together: a scheduled run
  // is often started hours late (several hours, observed in this repository), so
  // the distinct minutes above are a convenience and this loop is the protection.
});

// What documents and comments may not claim. "No other workflow that pushes to
// main starts at minute 20" was false: source-watch (08:20) and
// learn-content-watch (09:20) start at minute 20 too.
const SLOT_CLAIM =
  /no other (?:pushing )?(?:workflow|monitor)[^.\n]*starts at minute \d+/i;

/**
 * AGENTS.md first, then every Markdown file under docs/ (recursive, in name
 * order). No file is listed by name: the guidance about the workflows moves
 * between AGENTS.md and the runbooks in docs/monitors/, and a new file there is
 * read the day it is added. Without a docs/ folder there is only AGENTS.md.
 */
function agentDocFiles(base = root) {
  const files = [join(base, "AGENTS.md")];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(path);
    }
  };
  walk(join(base, "docs"));
  return files;
}

/** AGENTS.md and every Markdown file under docs/ as one text (line endings normalised). */
const readAgentDocs = (base = root) =>
  agentDocFiles(base)
    .map((file) => read(file))
    .join("\n");

/** The files of AGENTS.md and docs/ whose text matches, relative to `base`: what a failure message names. */
const claimedIn = (pattern, base = root) =>
  agentDocFiles(base)
    .filter((file) => pattern.test(read(file)))
    .map((file) => relative(base, file).replace(/\\/g, "/"));

test("comments and documentation claim only what the slot test above enforces", () => {
  // What is true, and tested, is that no two workflows that push start at the
  // same time.
  for (const workflow of workflows) {
    assert.doesNotMatch(workflow.source, SLOT_CLAIM, workflow.name);
  }
  // The guidance lives in AGENTS.md and in the runbooks under docs/ and moves
  // between them, so all of it is read, whatever the files are called.
  if (SLOT_CLAIM.test(readAgentDocs())) {
    assert.fail(
      `${claimedIn(SLOT_CLAIM).join(", ")} claims that no other workflow starts at minute N, which is false: say that no two workflows that push start at the same time`,
    );
  }
  // The Skills Hub Watch states the true version.
  const skills = workflows.find(
    (workflow) => workflow.name === "skills-hub-watch.yml",
  );
  assert.match(
    skills.source,
    /No other workflow that pushes to main starts at the same time/,
  );
});

test("the docs the claim check reads are AGENTS.md and every Markdown file under docs/, however deep and whatever they are called", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "agent-docs-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const put = async (path, text) => {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), text);
  };
  await put("AGENTS.md", "agents text\n");
  await put("docs/top.md", "top text\n");
  await put("docs/monitors/a-name-nobody-listed.md", "runbook text\r\n");
  await put("docs/monitors/deeper/still/UPPER.MD", "deep text\n");
  // Not read: other file types, Markdown outside docs/ and another docs folder.
  await put("docs/notes.txt", "not markdown\n");
  await put("docs/monitors/figure.png", "not markdown either\n");
  await put("README.md", "outside docs\n");
  await put("src/docs/inner.md", "docs folder elsewhere\n");

  const text = readAgentDocs(base);
  for (const expected of [
    "agents text",
    "top text",
    "runbook text\n",
    "deep text",
  ]) {
    assert.ok(text.includes(expected), `"${expected.trim()}" was not read`);
  }
  for (const skipped of [
    "not markdown",
    "outside docs",
    "docs folder elsewhere",
  ]) {
    assert.ok(!text.includes(skipped), `"${skipped}" must not be read`);
  }
  assert.ok(!text.includes("\r"), "line endings are normalised");
  assert.deepEqual(
    agentDocFiles(base).map((file) => relative(base, file).replace(/\\/g, "/")),
    [
      "AGENTS.md",
      "docs/monitors/a-name-nobody-listed.md",
      "docs/monitors/deeper/still/UPPER.MD",
      "docs/top.md",
    ],
  );

  // What is true is accepted, the false claim is found in a file nobody listed,
  // and the files are named.
  assert.ok(!SLOT_CLAIM.test(text));
  await put(
    "docs/monitors/true.md",
    "No other workflow that pushes to `main` starts at the same time.\n",
  );
  assert.ok(!SLOT_CLAIM.test(readAgentDocs(base)));
  await put(
    "docs/monitors/deeper/still/a-new-runbook.md",
    "- No other workflow that pushes to `main` starts at minute 20.\n",
  );
  assert.ok(SLOT_CLAIM.test(readAgentDocs(base)));
  assert.deepEqual(claimedIn(SLOT_CLAIM, base), [
    "docs/monitors/deeper/still/a-new-runbook.md",
  ]);
  await put("AGENTS.md", "No other monitor that pushes starts at minute 5.\n");
  assert.deepEqual(claimedIn(SLOT_CLAIM, base), [
    "AGENTS.md",
    "docs/monitors/deeper/still/a-new-runbook.md",
  ]);

  // Without a docs/ folder there is only AGENTS.md.
  await rm(join(base, "docs"), { recursive: true });
  assert.equal(
    readAgentDocs(base),
    "No other monitor that pushes starts at minute 5.\n",
  );

  // And the real repository: AGENTS.md first, every file read exists.
  const real = agentDocFiles();
  assert.equal(real[0], join(root, "AGENTS.md"));
  assert.ok(real.every((file) => existsSync(file) && /\.md$/i.test(file)));
});

// Said once, and false: every workflow that pushes has the three tries (the test
// above), and GitHub often starts scheduled runs hours late, so a start minute of
// its own orders nothing. The protection is the retry; distinct minutes are only
// a convenience.
const FALSE_CLAIMS = [
  /\bwithout a retry\b/i,
  /\bno retry\b/i,
  /\bnever committed together\b/i,
  /\bso (?:both|all) can push\b/i,
  /\bcould make it fail\b/i,
  /\bwithout a long wait\b/i,
];

/** The lines of a text that make one of those claims, as "name:line: text". */
const falseClaimLines = (name, text) =>
  text
    .split("\n")
    .flatMap((line, index) =>
      FALSE_CLAIMS.some((claim) => claim.test(line))
        ? [`${name}:${index + 1}: ${line.trim()}`]
        : [],
    );

test("no workflow comment says that a pusher has no retry, or that its start minute keeps the pushes apart", () => {
  assert.deepEqual(
    workflows.flatMap((workflow) =>
      falseClaimLines(workflow.name, workflow.source),
    ),
    [],
    "these comments contradict the retry test and the way GitHub starts scheduled runs: say that the push retry is the protection and that distinct start minutes are only a convenience",
  );
  // The check finds the sentences that were removed from the comments, line by
  // line as they stood, and leaves the true ones alone.
  for (const line of [
    "# Mondays and pushes to main without a retry, so a push of this one in the",
    "# same minute could make it fail.",
    '- cron: "30 6 * * 1" # Monday 06:30 UTC (offset from the MeasureUp monitor so both can push)',
    '- cron: "0 8 * * 1" # Monday 08:00 UTC (offset from the other Monday monitors so all can push)',
    "# minute (a test keeps it that way), so two trackers are never committed together.",
    "# New Exam Monitor (06:45) push their trackers to main without a long wait.",
    "# the Applied Skills monitor has no retry",
  ]) {
    assert.equal(falseClaimLines("old.yml", line).length, 1, line);
  }
  for (const line of [
    "# Distinct start times are only a convenience, GitHub often starts runs hours late: the",
    "# push retry below, which every pusher has, is the protection.",
    "# No other workflow that pushes to main starts at the same time",
    "# retried on top of whatever landed meanwhile.",
    "# A push can land on main between the checkout and here: retry on top of it.",
  ]) {
    assert.deepEqual(falseClaimLines("ok.yml", line), [], line);
  }
});

// ---------------------------------------------------------------------------
// Supply chain, runner time, permissions, cancelling, and the order of issue and
// commit. Each rule is a function that returns the problems of one workflow; the
// tests assert that the real workflows have none and, further down, that the rule
// finds the mistake it exists for in a sample workflow.
// ---------------------------------------------------------------------------

function timeoutProblems(workflow) {
  const jobs = jobsOf(workflow.source);
  if (jobs.length === 0) {
    return [
      `${workflow.name}: no jobs were found (is the file still in Prettier's layout?)`,
    ];
  }
  return jobs
    .filter((job) => !/^[1-9]\d*$/.test(job.timeoutMinutes ?? ""))
    .map(
      (job) =>
        `${workflow.name}: job "${job.id}" has no timeout-minutes (GitHub's default is 360 minutes, so a hung step holds the runner for six hours)`,
    );
}

function pinProblems(workflow) {
  const problems = [];
  for (const [, ref, rest] of workflow.source.matchAll(
    /^\s*(?:- )?uses:[ \t]*(\S+)(.*)$/gm,
  )) {
    if (ref.startsWith("./")) continue; // an action of this repository
    if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref)) {
      problems.push(
        `${workflow.name}: "${ref}" is not pinned to a full 40-character commit SHA (a tag can be moved to other code, and these jobs hold tokens that can push to main)`,
      );
    } else if (!/^\s+#\s*v\d+(?:\.\d+){0,2}\s*$/.test(rest)) {
      problems.push(
        `${workflow.name}: "${ref}" has no "# vN" comment that names the version the SHA stands for`,
      );
    }
  }
  return problems;
}

function permissionProblems(workflow) {
  const problems = [];
  if (/^\s*contents:\s*write\b/m.test(workflow.code) && !workflow.pushes) {
    problems.push(
      `${workflow.name} has contents: write but never runs git push: only a job that pushes may hold a token that can push to main`,
    );
  }
  for (const job of jobsOf(workflow.source)) {
    const pushes = job.steps.some(
      (step) => step.run !== null && pushesToMain(codeOf(step.run)),
    );
    if (pushes && job.permissions.contents !== "write") {
      problems.push(
        `${workflow.name}: job "${job.id}" runs git push without contents: write, so the push would be refused`,
      );
    }
  }
  return problems;
}

// Everything on main is live a few minutes later, so the job token of a job that may push is worth
// more than anything else in a workflow. A job that also runs code from outside the repository (the
// npm packages of the site, a program that an action downloads) must not hand it to that code:
//   1. every checkout has persist-credentials: false (by default the token stays in .git/config,
//      where every later step can read it),
//   2. neither the job's env nor the step that runs the outside code names the token, and
//   3. an action that passes the job token on by default gets token: "".
// The steps that need it (the commit step, a step that opens an issue) name it in their own env and
// run git or a script of this repository.
const JOB_TOKEN = /github\.token|secrets\.GITHUB_TOKEN/;
/** A command of a package manager: at the start of a line, or after `&&`, `||`, `;`, `|` or `$(`. */
const PACKAGE_COMMAND =
  /(?:^|&&|[;|]|\$\()[ \t]*(?:(?:corepack|sudo)[ \t]+)?(?:pnpm|npm|npx|yarn|bunx?|pip3?|pipx|uvx?)[ \t]/m;
/** Actions that download a program and give it the job token unless the step sets `token`. */
const DOWNLOADING_ACTION = /^lycheeverse\/lychee-action@/;

const runsOutsideCode = (step) =>
  (step.run !== null && PACKAGE_COMMAND.test(codeOf(step.run))) ||
  DOWNLOADING_ACTION.test(step.uses?.ref ?? "");

function tokenProblems(workflow) {
  const problems = [];
  for (const job of jobsOf(workflow.source)) {
    if (job.permissions.contents !== "write") continue;
    const outside = job.steps.filter(runsOutsideCode);
    if (outside.length === 0) continue;
    const where = `${workflow.name}: job "${job.id}" may push to main and runs code from outside the repository`;
    for (const step of job.steps) {
      if (
        step.uses?.ref.startsWith("actions/checkout@") &&
        step.with["persist-credentials"] !== "false"
      ) {
        problems.push(
          `${where}, so its checkout needs persist-credentials: false (the default leaves the job token in .git/config)`,
        );
      }
    }
    if (Object.values(job.env).some((value) => JOB_TOKEN.test(value))) {
      problems.push(
        `${where}, so the env of the job must not hold the job token: name it in the env of the step that needs it`,
      );
    }
    for (const step of outside) {
      const name = step.name || step.uses?.ref || step.run;
      if (JOB_TOKEN.test(step.text)) {
        problems.push(`${where}: "${name}" must not get the job token`);
      }
      if (
        DOWNLOADING_ACTION.test(step.uses?.ref ?? "") &&
        step.with.token !== ""
      ) {
        problems.push(
          `${where}: "${name}" needs token: "" (the action passes the job token to the program by default)`,
        );
      }
    }
  }
  return problems;
}

function cancelProblems(workflow) {
  return workflow.pushes &&
    /^\s*cancel-in-progress:\s*true\b/m.test(workflow.code)
    ? [
        `${workflow.name} pushes to main and has cancel-in-progress: true: a newer run would cancel it between the issue and the tracker commit and the alert would be lost (use false: the newer run waits)`,
      ]
    : [];
}

function nodeVersionProblems(workflow) {
  const problems = [];
  if (/^\s*(?:- )?node-version:/m.test(workflow.code)) {
    problems.push(
      `${workflow.name} has a literal "node-version:" (use "node-version-file: .node-version": that file is the one place that names the Node version, so CI, the monitors and the engines of package.json cannot drift apart)`,
    );
  }
  for (const job of jobsOf(workflow.source)) {
    for (const step of job.steps) {
      if (
        step.uses?.ref.startsWith("actions/setup-node@") &&
        step.with["node-version-file"] !== ".node-version"
      ) {
        problems.push(
          `${workflow.name}: the setup-node step of job "${job.id}" must use node-version-file: .node-version`,
        );
      }
    }
  }
  return problems;
}

// A monitor that opens an issue about what it found AND records that in a
// tracker it commits must open the issue first. The tracker is what keeps the next
// run from reporting the same thing, so a tracker that is on main before the issue
// exists loses the alert for good when the issue step fails or the run is
// cancelled. The rule, precisely:
//   An ISSUE STEP is a step that opens or updates an issue: `uses:
//   peter-evans/create-issue-from-file`, a `run` with `gh issue ...`, a `run` with
//   `failure-issue.mjs raise`, or a step with the env CREATE_ISSUES (the monitor
//   script opens its issues itself, with gh).
//   A FAILURE REPORT is an issue step that says the check itself failed or
//   stopped: every `failure-issue.mjs raise` step (one issue with a stable title,
//   de-duplicated by that title and not by the tracker; the New Exam Monitor
//   raises "study guide check stopped" after its commit on purpose) and every
//   issue step whose `if` calls failure(). They may come after the commit.
//   An ALERT STEP is an issue step that is not a failure report: it tells what
//   the check found.
// In a job that has a commit step (a run script with `git push`) and an issue step:
//   1. every alert step comes BEFORE the commit step,
//   2. the commit step has no status-check function in its `if` (always(),
//      failure(), success(), cancelled()), so an earlier step that failed skips it, and
//   3. no alert step has continue-on-error (a failed issue step must stop the commit).
const STATUS_FUNCTION = /\b(?:always|failure|success|cancelled)\s*\(\s*\)/;

function issueMechanism(step) {
  const script = codeOf(step.run ?? "");
  if (step.uses?.ref.startsWith("peter-evans/create-issue-from-file@")) {
    return "create-issue-from-file";
  }
  if (/\bgh issue \w/.test(script)) return "gh issue";
  if (/failure-issue\.mjs raise\b/.test(script)) return "failure-issue raise";
  if (step.env.CREATE_ISSUES) return "CREATE_ISSUES";
  return null;
}

const isFailureReport = (step) =>
  issueMechanism(step) === "failure-issue raise" ||
  /\bfailure\s*\(\s*\)/.test(step.condition);

const isAlertStep = (step) =>
  issueMechanism(step) !== null && !isFailureReport(step);

function orderProblems(workflow) {
  const problems = [];
  for (const job of jobsOf(workflow.source)) {
    const commits = job.steps.filter(
      (step) => step.run !== null && pushesToMain(codeOf(step.run)),
    );
    if (commits.length === 0) continue;
    if (!job.steps.some((step) => issueMechanism(step) !== null)) continue;
    for (const commit of commits) {
      if (STATUS_FUNCTION.test(commit.condition)) {
        problems.push(
          `${workflow.name}: the commit step "${commit.name}" has a status-check function in its if (${commit.condition}), so it also runs after a failed issue step: the tracker would be on main and the alert lost`,
        );
      }
      for (const step of job.steps.filter(isAlertStep)) {
        if (step.index > commit.index) {
          problems.push(
            `${workflow.name}: "${step.name}" opens an issue AFTER the commit step "${commit.name}": when it fails or the run is cancelled the tracker is already on main and the alert is lost; open the issue first`,
          );
        }
        if (step.continueOnError) {
          problems.push(
            `${workflow.name}: "${step.name}" has continue-on-error, so a failed issue step would not stop the commit`,
          );
        }
      }
    }
  }
  return problems;
}

test("every job has a timeout-minutes", () => {
  assert.deepEqual(workflows.flatMap(timeoutProblems), []);
});

test("every action is pinned to a full commit SHA with a # vN comment", () => {
  assert.deepEqual(workflows.flatMap(pinProblems), []);
  assert.ok(
    workflows.some((workflow) =>
      /uses: \S+@[0-9a-f]{40} # v\d/.test(workflow.source),
    ),
    "no pinned action was found: is the pattern still reading the workflows?",
  );
});

test("contents: write is only for the jobs that push", () => {
  assert.deepEqual(workflows.flatMap(permissionProblems), []);
});

test("a job that may push keeps its token away from the packages and programs it runs", () => {
  assert.deepEqual(workflows.flatMap(tokenProblems), []);
  // The rule looked at something: these jobs may push and run outside code.
  const watched = workflows.flatMap((workflow) =>
    jobsOf(workflow.source)
      .filter(
        (job) =>
          job.permissions.contents === "write" &&
          job.steps.some(runsOutsideCode),
      )
      .map((job) => `${workflow.name} ${job.id}`),
  );
  assert.deepEqual(watched, [
    "archive-retired-exams.yml archive",
    "link-checker.yml external",
  ]);
});

test("a workflow that pushes to main is never cancelled half way", () => {
  assert.ok(pushing.length > 0);
  assert.deepEqual(workflows.flatMap(cancelProblems), []);
});

test("a monitor opens its issue before it commits its tracker, and a failed issue step skips the commit", () => {
  assert.deepEqual(pushing.flatMap(orderProblems), []);
  // The rule looked at something: the issue steps of the pushing workflows are recognised.
  const recognised = pushing
    .filter((workflow) =>
      jobsOf(workflow.source).some((job) => job.steps.some(isAlertStep)),
    )
    .map((workflow) => workflow.name);
  for (const legacy of [
    "applied-skills-monitor.yml",
    "beta-exam-monitor.yml",
    "voucher-challenge-monitor.yml",
  ]) {
    assert.ok(
      recognised.includes(legacy),
      `${legacy}: its issue step is not recognised, so the order rule checks nothing there`,
    );
  }
  assert.ok(
    recognised.length >= 11,
    `the order rule recognised an issue step in only ${recognised.length} of ${pushing.length} pushing workflows: ${recognised.join(", ")}`,
  );
});

test("every Node setup reads .node-version, and no workflow names a Node version itself", () => {
  assert.deepEqual(workflows.flatMap(nodeVersionProblems), []);
  const setups = workflows.flatMap((workflow) =>
    jobsOf(workflow.source).flatMap((job) =>
      job.steps.filter((step) =>
        step.uses?.ref.startsWith("actions/setup-node@"),
      ),
    ),
  );
  assert.ok(setups.length > 0, "no setup-node step was found");
  // .node-version is also what package.json promises in its engines.
  const major = Number(read(join(root, ".node-version")).trim().split(".")[0]);
  assert.ok(major > 0, ".node-version does not start with a version number");
  const { engines } = JSON.parse(read(join(root, "package.json")));
  assert.equal(
    engines.node,
    `>=${major} <${major + 1}`,
    "the engines of package.json and .node-version name different Node versions",
  );
});

test("the workflow files are found whatever their extension, .yml or .yaml", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "workflow-discovery-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ["b.yaml", "a.yml", "c.txt", "d.yml.bak", "e.md"]) {
    await writeFile(join(dir, name), "name: x\non: push\njobs: {}\n");
  }
  assert.deepEqual(listWorkflowFiles(dir), ["a.yml", "b.yaml"]);
  assert.deepEqual(
    loadWorkflows(dir).map((workflow) => workflow.name),
    ["a.yml", "b.yaml"],
  );
  // And the real folder is read the same way: every file that GitHub would run is in the set.
  assert.deepEqual(
    workflows.map((workflow) => workflow.name),
    listWorkflowFiles(workflowDir),
  );
  assert.ok(workflows.length > 0);
});

// Sample workflows in the layout the readers expect, for the tests of the rules.
const sample = (steps, header = ["    timeout-minutes: 10"]) => ({
  name: "sample.yml",
  source: [
    "name: Sample",
    "",
    "on:",
    "  workflow_dispatch:",
    "",
    "jobs:",
    "  check:",
    "    runs-on: ubuntu-latest",
    ...header,
    "    steps:",
    ...steps,
    "",
  ].join("\n"),
  get code() {
    return codeOf(this.source);
  },
  get pushes() {
    return pushesToMain(this.code);
  },
});
const CHECK = [
  "      - name: Check",
  "        id: check",
  "        run: node scripts/check.mjs",
];
const ISSUE_ACTION =
  "peter-evans/create-issue-from-file@fca9117c27cdc29c6c4db3b86c48e4115a786710 # v6";
const ISSUE = [
  "      - name: Create issue",
  "        if: steps.check.outputs.changes_found == 'true'",
  `        uses: ${ISSUE_ACTION}`,
  "        with:",
  "          title: Changes",
];
const commit = (
  condition = "steps.check.outputs.baseline_updated == 'true'",
) => [
  "      - name: Commit",
  `        if: ${condition}`,
  "        run: |",
  "          git add tracker.json",
  '          git commit -m "Update"',
  "          git pull --rebase && git push && exit 0",
];

test("the step reader understands the shapes the workflows use", () => {
  const { source } = sample(
    [
      `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7`,
      "",
      "      # A comment between two steps.",
      "      - name: Commit",
      "        id: commit",
      "        if: ${{ !cancelled() && steps.check.outputs.baseline_updated == 'true' }}",
      "        continue-on-error: true",
      "        env:",
      "          GH_TOKEN: ${{ github.token }}",
      '          CREATE_ISSUES: "1"',
      "        run: |",
      "          # a comment of the script",
      '          git commit -m "x"',
      "",
      "          for attempt in 1 2 3; do sleep $((attempt * 5)); done",
      "",
      "      - run: node scripts/x.mjs # why",
    ],
    [
      "    timeout-minutes: 15",
      "    permissions:",
      "      contents: write",
      "      issues: write",
      "    env:",
      "      REPORT_FILE: /tmp/r.md",
    ],
  );
  const [job] = jobsOf(source);
  assert.equal(job.id, "check");
  assert.equal(job.timeoutMinutes, "15");
  assert.deepEqual(job.permissions, { contents: "write", issues: "write" });
  assert.deepEqual(job.env, { REPORT_FILE: "/tmp/r.md" });
  assert.equal(job.steps.length, 3);
  const [checkout, step, plain] = job.steps;
  assert.deepEqual(checkout.uses, {
    ref: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    comment: "v7",
  });
  assert.equal(checkout.run, null);
  assert.equal(step.name, "Commit");
  assert.equal(step.id, "commit");
  assert.equal(
    step.condition,
    "${{ !cancelled() && steps.check.outputs.baseline_updated == 'true' }}",
  );
  assert.equal(step.continueOnError, true);
  assert.deepEqual(step.env, {
    GH_TOKEN: "${{ github.token }}",
    CREATE_ISSUES: "1",
  });
  assert.equal(
    step.run,
    '# a comment of the script\ngit commit -m "x"\n\nfor attempt in 1 2 3; do sleep $((attempt * 5)); done\n',
  );
  assert.equal(plain.run, "node scripts/x.mjs");
  assert.equal(plain.uses, null);
});

test("the rules find the mistakes they exist for", () => {
  const problemsOf = (rule, workflow) => rule(workflow).join("\n");

  // A job without timeout-minutes.
  assert.deepEqual(timeoutProblems(sample(CHECK)), []);
  assert.match(
    problemsOf(timeoutProblems, sample(CHECK, [])),
    /job "check" has no timeout-minutes/,
  );

  // Actions that are not pinned, or pinned without the version they stand for.
  const uses = (ref) => sample([`      - uses: ${ref}`]);
  assert.deepEqual(
    pinProblems(uses(`actions/checkout@${"a".repeat(40)} # v7`)),
    [],
  );
  assert.deepEqual(pinProblems(uses("./local-action")), []);
  for (const ref of [
    "actions/checkout@v7",
    "actions/checkout@main",
    `actions/checkout@${"a".repeat(39)} # v7`,
    "docker://alpine:3",
  ]) {
    assert.match(
      problemsOf(pinProblems, uses(ref)),
      /is not pinned to a full 40-character commit SHA/,
      ref,
    );
  }
  for (const rest of ["", " # latest", " # the checkout"]) {
    assert.match(
      problemsOf(
        pinProblems,
        uses(`actions/checkout@${"a".repeat(40)}${rest}`),
      ),
      /has no "# vN" comment/,
      rest,
    );
  }

  // contents: write without a push, and a push without contents: write.
  const writer = [
    "    timeout-minutes: 10",
    "    permissions:",
    "      contents: write",
  ];
  assert.deepEqual(
    permissionProblems(sample([...CHECK, ...commit()], writer)),
    [],
  );
  assert.match(
    problemsOf(permissionProblems, sample(CHECK, writer)),
    /has contents: write but never runs git push/,
  );
  assert.match(
    problemsOf(permissionProblems, sample([...CHECK, ...commit()])),
    /runs git push without contents: write/,
  );

  // The token of a job that may push, and code from outside the repository.
  const checkout = (...lines) => [
    `      - uses: actions/checkout@${"a".repeat(40)} # v7`,
    ...lines,
  ];
  const clean = checkout(
    "        with:",
    "          persist-credentials: false",
  );
  const install = (...lines) => [
    "      - name: Install",
    ...lines,
    "        run: pnpm install --frozen-lockfile",
  ];
  const lychee = (...lines) => [
    "      - name: Links",
    `        uses: lycheeverse/lychee-action@${"b".repeat(40)} # v2`,
    "        with:",
    "          fail: false",
    ...lines,
  ];
  const push = [
    "      - name: Commit",
    "        env:",
    "          GH_TOKEN: ${{ github.token }}",
    "        run: |",
    "          git push",
  ];
  const tokens = (steps, header = writer) =>
    problemsOf(tokenProblems, sample([...steps, ...push], header));
  assert.equal(tokens([...clean, ...install()]), "");
  assert.equal(tokens([...clean, ...lychee('          token: ""')]), "");
  // a job that runs only code of this repository may keep the default checkout, and so may a job
  // that cannot push
  assert.equal(tokens([...checkout(), ...CHECK]), "");
  assert.equal(
    tokens(
      [...checkout(), ...install(), ...lychee()],
      ["    timeout-minutes: 10", "    permissions:", "      contents: read"],
    ),
    "",
  );
  // a package manager that is only mentioned is not run
  assert.equal(
    tokens([
      ...checkout(),
      "      - name: Explain",
      "        run: |",
      "          # pnpm install would do it",
      '          echo "Locally, \\`pnpm build\\` shows what is wrong"',
    ]),
    "",
  );
  assert.match(
    tokens([...checkout(), ...install()]),
    /its checkout needs persist-credentials: false/,
  );
  assert.match(
    tokens([
      ...checkout("        with:", "          persist-credentials: true"),
      "      - run: node scripts/x.mjs && npx tool",
    ]),
    /its checkout needs persist-credentials: false/,
  );
  assert.match(
    tokens([
      ...clean,
      ...install("        env:", "          GH_TOKEN: ${{ github.token }}"),
    ]),
    /"Install" must not get the job token/,
  );
  assert.match(
    tokens(
      [...clean, ...install()],
      [
        ...writer,
        "    env:",
        "      GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
      ],
    ),
    /the env of the job must not hold the job token/,
  );
  for (const token of [[], ["          token: ${{ github.token }}"]]) {
    assert.match(
      tokens([...clean, ...lychee(...token)]),
      /"Links" needs token: ""/,
    );
  }

  // A workflow that pushes and cancels the run in progress.
  const concurrency = (value) => ({
    ...sample([...CHECK, ...commit()]),
    code: `concurrency:\n  group: x\n  cancel-in-progress: ${value}\n${codeOf(sample([...CHECK, ...commit()]).source)}`,
    pushes: true,
  });
  assert.deepEqual(cancelProblems(concurrency("false")), []);
  assert.match(
    problemsOf(cancelProblems, concurrency("true")),
    /pushes to main and has cancel-in-progress: true/,
  );

  // A literal Node version, and a setup that does not read the file.
  const setup = (...lines) =>
    sample([
      "      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7",
      "        with:",
      ...lines,
    ]);
  assert.deepEqual(
    nodeVersionProblems(setup("          node-version-file: .node-version")),
    [],
  );
  assert.match(
    problemsOf(nodeVersionProblems, setup("          node-version: 22")),
    /has a literal "node-version:"/,
  );
  assert.match(
    problemsOf(nodeVersionProblems, setup("          cache: pnpm")),
    /must use node-version-file: \.node-version/,
  );
});

test("the order rule accepts issue-first workflows and rejects the legacy order and a commit that survives a failed step", () => {
  const FAILURE_REPORT = [
    "      - name: Create issue if the check failed",
    "        if: failure() && steps.check.outputs.extraction_failed == 'true'",
    `        uses: ${ISSUE_ACTION}`,
  ];
  const RAISE = (condition) => [
    "      - name: Raise the stable issue",
    `        if: ${condition}`,
    "        run: |",
    '          node scripts/failure-issue.mjs raise --title "Failed" --file /tmp/e.md',
  ];
  const checkWithIssues = [
    "      - name: Check",
    "        id: check",
    "        env:",
    '          CREATE_ISSUES: "1"',
    "        run: node scripts/check.mjs",
  ];
  const problems = (steps) => orderProblems(sample(steps));

  // Accepted: the shapes of the 11 workflows that were issue-first, and of the 3 fixed ones.
  assert.deepEqual(problems([...CHECK, ...ISSUE, ...commit()]), []);
  assert.deepEqual(problems([...checkWithIssues, ...commit()]), []);
  assert.deepEqual(
    problems([...CHECK, ...ISSUE, ...commit(), ...FAILURE_REPORT]),
    [],
    "a report that the check failed may come after the commit",
  );
  assert.deepEqual(
    problems([
      ...CHECK,
      ...ISSUE,
      ...commit(),
      ...RAISE("steps.check.outputs.guide_check_failed == 'true'"),
    ]),
    [],
    "so may the stable-title issue of failure-issue.mjs raise",
  );
  assert.deepEqual(
    problems([
      ...CHECK,
      ...ISSUE,
      ...RAISE(
        "${{ !cancelled() && steps.check.outputs.extraction_failed == 'true' }}",
      ),
      ...commit(),
    ]),
    [],
  );
  // A pushing job without any issue step is not this rule's business.
  assert.deepEqual(problems([...CHECK, ...commit("always()")]), []);

  // The order of the three monitors before they were fixed: commit, then issue.
  assert.match(
    problems([...CHECK, ...commit(), ...ISSUE]).join("\n"),
    /"Create issue" opens an issue AFTER the commit step "Commit"/,
  );
  assert.match(
    problems([
      ...CHECK,
      ...commit(),
      "      - name: Open it with gh",
      "        run: gh issue create --title x --body-file /tmp/r.md",
    ]).join("\n"),
    /AFTER the commit step/,
  );
  assert.match(
    problems([
      ...CHECK,
      ...commit(),
      "      - name: Check again",
      "        env:",
      '          CREATE_ISSUES: "1"',
      "        run: node scripts/check.mjs",
    ]).join("\n"),
    /AFTER the commit step/,
  );
  // A commit that also runs after a failed step.
  for (const condition of [
    "always() && steps.check.outputs.baseline_updated == 'true'",
    "failure() && steps.check.outputs.baseline_updated == 'true'",
    "success() && steps.check.outputs.baseline_updated == 'true'",
    "${{ !cancelled() && steps.check.outputs.baseline_updated == 'true' }}",
  ]) {
    assert.match(
      problems([...CHECK, ...ISSUE, ...commit(condition)]).join("\n"),
      /status-check function in its if/,
      condition,
    );
  }
  // A failed issue step that does not stop the run.
  assert.match(
    problems([
      ...CHECK,
      ...ISSUE.slice(0, 3),
      "        continue-on-error: true",
      ...ISSUE.slice(3),
      ...commit(),
    ]).join("\n"),
    /has continue-on-error/,
  );
});

test("CI runs on pull requests, on pushes to main and by hand", () => {
  // A push made with GITHUB_TOKEN (the monitors') starts no workflow, so only
  // pushes of people run CI on main.
  const ci = workflows.find((workflow) => workflow.name === "ci.yml");
  assert.ok(ci, "no ci.yml");
  assert.match(ci.code, /^ {2}push:\n {4}branches: \[main\]$/m);
  assert.match(ci.code, /^ {2}pull_request:$/m);
  assert.match(ci.code, /^ {2}workflow_dispatch:$/m);
});

test("CI runs the script tests in a job of their own, which a formatting mistake cannot stop", () => {
  const ci = workflows.find((workflow) => workflow.name === "ci.yml");
  const jobs = ci.code.split(/^ {2}(?=[\w-]+:\n {4}name: )/m).slice(1);
  const having = (command) =>
    jobs.filter((job) => job.includes(`- run: ${command}\n`));
  assert.equal(having("pnpm format:check").length, 1);
  const [tests, ...more] = having("pnpm test:scripts");
  assert.ok(tests, "no job runs pnpm test:scripts");
  assert.deepEqual(more, []);
  assert.doesNotMatch(tests, /format:check|pnpm lint|^ {4}needs:/m);
});

test("RSS Publish runs after the video check and daily at 20:50 UTC, and cannot publish to staging", () => {
  const rss = workflows.find((workflow) => workflow.name === "rss-publish.yml");
  assert.ok(rss, "no rss-publish.yml");
  assert.match(
    rss.code,
    /^\s*- cron: "50 20 \* \* \*"$/m,
    "RSS Publish must run every day at 20:50 UTC (no other pusher starts at that slot)",
  );
  // An exam video is published the day it was found, however late GitHub starts the check.
  const videos = workflows.find(({ name }) => name === "channel-watch.yml");
  const [, name] = videos.code.match(/^name: (.+)$/m);
  assert.ok(
    rss.code.includes(
      `  workflow_run:\n    workflows:\n      - ${name}\n    types: [completed]\n    branches: [main]\n`,
    ),
    `RSS Publish must also run after ${name}`,
  );
  // A manual workflow_dispatch from a branch (staging) must not commit and push
  // the tracker from code main has not seen: the job itself is guarded.
  const [job] = jobsOf(rss.source);
  assert.match(
    job.text,
    /^ {4}if: github\.ref == 'refs\/heads\/main'$/m,
    "the publish job of RSS Publish must be guarded by if: github.ref == 'refs/heads/main' so a manual dispatch from another ref cannot publish",
  );
});

const deployMcp = () => read(join(workflowDir, "deploy-mcp.yml"));

/** Whether a push that changes this file deploys the MCP server again. */
function deployFilter() {
  const paths = deployMcp()
    .match(/^    paths:\n((?:      - .*\n)+)/m)[1]
    .trim()
    .split("\n")
    .map((line) => scalar(line.replace(/^\s*- /, "")));
  return (file) =>
    paths.some((path) =>
      new RegExp(
        `^${path
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*\*|\*/g, (star) => (star === "**" ? ".*" : "[^/]*"))}$`,
      ).test(file),
    );
}

test("the MCP server is deployed again when a file changes that its content is made from", () => {
  // the program that writes the server's content, everything it imports, and the data files they read by name
  const files = new Set();
  const follow = (file) => {
    if (files.has(file)) return;
    files.add(file);
    if (!/\.(?:mjs|ts)$/.test(file)) return;
    const source = read(join(root, file));
    for (const [, path] of source.matchAll(/\bfrom\s+"(\.[^"]+)"/g))
      follow(relative(root, join(root, dirname(file), path)));
    // the server takes its date format from this one, which only names its tracker in the messages of its checks
    if (file === join("scripts", "lib", "beta-note.mjs")) return;
    for (const [, name] of source.matchAll(/["/]([\w-]+\.json)"/g))
      if (existsSync(join(root, "src", "data_files", name)))
        files.add(`src/data_files/${name}`);
    for (const [, name] of source.matchAll(/\(REPO_ROOT, "([\w.-]+\.\w+)"\)/g))
      files.add(name);
  };
  const posix = (file) => file.replaceAll("\\", "/");
  follow("mcp-worker/scripts/bundle.ts");
  const matches = deployFilter();
  const made = [...files].map(posix);
  for (const name of [
    "astro.config.mjs",
    "src/data_files/cert-relations.json",
    "src/data_files/learn-exams.json",
    "src/data_files/measureup-products.json",
    "src/data_files/related-certs.ts",
    "src/data_files/retirement-schedule.json",
    "src/data_files/retiring-exams.json",
    "src/utils/guide-changes/state.mjs",
    "src/utils/markdown/serializeMdx.ts",
    "scripts/lib/course-next.mjs",
  ])
    assert.ok(made.includes(name), `the walk no longer finds ${name}`);
  assert.deepEqual(
    made.filter((file) => !matches(file)),
    [],
    "add these files to the paths of deploy-mcp.yml",
  );
  for (const folder of [
    "src/content/docs/azure/AZ-104.mdx",
    "src/content/archive/azure/AZ-800.mdx",
    "src/data_files/study-guide-history/AZ-104.json",
    "src/data_files/courses/AZ-104.json",
  ])
    assert.ok(matches(folder), folder);
});

test("the MCP server is deployed again after every bot that commits a file its content is made from, and once a day", () => {
  // A push made with GITHUB_TOKEN starts no workflow, so the path filter never
  // sees a bot's commit: a paused voucher stayed on the server for 30 hours once.
  const matches = deployFilter();
  // A folder that a bot adds ("git add src/content") counts through one file in it.
  const inside = (path) =>
    /\.\w+$/.test(path)
      ? [path]
      : readdirSync(join(root, path), { recursive: true }).map(
          (file) => `${path}/${String(file).replaceAll("\\", "/")}`,
        );
  const bots = pushing
    .filter((workflow) =>
      [...workflow.code.matchAll(/^\s*git add (.+)$/gm)]
        .flatMap(([, files]) => files.trim().split(/\s+/))
        .flatMap(inside)
        .some(matches),
    )
    .map((workflow) => scalar(workflow.code.match(/^name: (.+)$/m)[1]));
  assert.ok(bots.includes("Data Days Watch"), bots.join(", "));
  const code = codeOf(deployMcp());
  const [, named] = code.match(
    /^ {2}workflow_run:\n {4}workflows:\n((?: {6}- .*\n)+)/m,
  );
  assert.deepEqual(
    named
      .trim()
      .split("\n")
      .map((line) => scalar(line.replace(/^\s*- /, ""))),
    bots.sort(),
    "name exactly these bots under workflow_run in deploy-mcp.yml",
  );
  assert.match(
    code,
    /^ {4}types: \[completed\]\n {4}branches: \[main\]$/m,
    "after a run on main, whatever its result: a bot commits before a later step can fail",
  );
  assert.match(code, /^ {4}- cron: "15 0 \* \* \*"$/m);
  // whatever started the run, it deploys the newest main
  assert.match(code, /uses: actions\/checkout@.*\n {8}with:\n {10}ref: main$/m);
});

test(
  "after a bot, the MCP server is not deployed again when main is live since earlier the same day",
  { skip: bashSkipReason(bash) },
  async (t) => {
    const jobs = jobsOf(deployMcp());
    assert.match(
      jobs.find((job) => job.id === "deploy").text,
      /^ {4}needs: needed\n {4}if: needs\.needed\.outputs\.deploy == 'true'$/m,
    );
    const [step] = jobs.find((job) => job.id === "needed").steps;
    const dir = await mkdtemp(join(tmpdir(), "deploy-mcp-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const today = new Date().toISOString().slice(0, 10);
    // `gh` answers with the commit of main and with the last good deployment
    const decide = async (event, main, live) => {
      const output = join(dir, "output");
      await writeFile(output, "");
      const fake = `gh() { case "$2" in */commits/main) ${main};; *) ${live};; esac; }\n`;
      const run = await runBash(bash, fake + step.run, {
        cwd: dir,
        env: {
          GITHUB_EVENT_NAME: event,
          GITHUB_REPOSITORY: "mscerts/hub",
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: join(dir, "summary"),
        },
      });
      assert.equal(run.code, 0, run.stderr);
      return read(output).trim();
    };
    const same = `echo "aaa ${today}"`;
    assert.equal(
      await decide("workflow_run", "echo aaa", same),
      "deploy=false",
    );
    for (const [why, event, main, live] of [
      ["main moved", "workflow_run", "echo bbb", same],
      ["a new day", "workflow_run", "echo aaa", 'echo "aaa 2026-12-01"'],
      ["never deployed", "workflow_run", "echo aaa", 'echo " "'],
      ["GitHub does not answer", "workflow_run", "return 1", "return 1"],
      ["a push", "push", "echo aaa", same],
      ["the daily run", "schedule", "echo aaa", same],
      ["by hand", "workflow_dispatch", "echo aaa", same],
    ])
      assert.equal(await decide(event, main, live), "deploy=true", why);
  },
);

test("Dependabot keeps the pinned actions current, in one pull request", async () => {
  const text = read(join(root, ".github", "dependabot.yml"));
  await assert.doesNotReject(prettier.format(text, { parser: "yaml" }));
  assert.match(text, /^version: 2$/m);
  const entry = text
    .split(/^ {2}- /m)
    .find((part) => /^package-ecosystem: github-actions$/m.test(part));
  assert.ok(entry, "no update entry for the github-actions ecosystem");
  assert.match(entry, /^ {4}directory: "\/"$/m);
  assert.match(entry, /^ {4}schedule:\n {6}interval: weekly$/m);
  assert.match(entry, /^ {4}open-pull-requests-limit: 5$/m);
  assert.match(
    entry,
    /^ {4}groups:\n {6}[\w-]+:\n {8}patterns:\n {10}- "\*"$/m,
  );
});

test("Dependabot watches the npm packages of every workspace package, with a cooldown and without bundling major releases", () => {
  const text = read(join(root, ".github", "dependabot.yml"));
  const entry = text
    .split(/^ {2}- /m)
    .find((part) => /^package-ecosystem: npm$/m.test(part));
  assert.ok(entry, "no update entry for the npm ecosystem");
  assert.match(entry, /^ {4}schedule:\n {6}interval: weekly$/m);
  assert.match(entry, /^ {4}open-pull-requests-limit: 5$/m);
  // A week of waiting keeps a freshly published (or hijacked) release out of a
  // pull request; security updates ignore the cooldown.
  assert.match(entry, /^ {4}cooldown:\n {6}default-days: 7$/m);
  // Only minor and patch releases are grouped: a major release needs a person
  // to read the changelog, so it gets a pull request of its own.
  const group = entry.match(/^ {4}groups:\n {6}[\w-]+:\n((?: {8}.*\n?)+)/m);
  assert.ok(group, "no group for the npm updates");
  assert.match(group[1], /^ {8}update-types:\n {10}- minor\n {10}- patch$/m);
  assert.doesNotMatch(group[1], /\bmajor\b/);
  // Every package of the pnpm workspace is a directory Dependabot looks at,
  // so a package added to pnpm-workspace.yaml cannot go unwatched.
  const watched = [...entry.matchAll(/^ {6}- "([^"]+)"$/gm)].map((m) => m[1]);
  const workspace = read(join(root, "pnpm-workspace.yaml"));
  const packages = [...workspace.matchAll(/^ {2}- "([^"]+)"$/gm)].map((m) =>
    m[1] === "." ? "/" : `/${m[1]}`,
  );
  assert.ok(packages.length >= 2, "pnpm-workspace.yaml lists no packages");
  for (const directory of packages) {
    assert.ok(
      watched.includes(directory),
      `${directory} is a pnpm workspace package that Dependabot does not watch`,
    );
  }
});

test("the format scripts quote their globs so that cmd.exe, PowerShell and sh pass them on to Prettier alike", () => {
  const { scripts } = JSON.parse(read(join(root, "package.json")));
  const patterns = (name) =>
    scripts[name].replace(/^prettier --(?:write|check) /, "");
  for (const name of ["format", "format:check"]) {
    assert.doesNotMatch(
      scripts[name],
      /'/,
      `${name}: pnpm runs scripts with cmd.exe on Windows, which keeps single quotes as part of the pattern ("No files matching the pattern")`,
    );
    assert.doesNotMatch(
      scripts[name].replace(/"[^"]*"/g, ""),
      /[*?{}[\]]/,
      `${name}: a glob outside double quotes is expanded by sh and not at all by cmd.exe`,
    );
  }
  assert.equal(
    patterns("format"),
    patterns("format:check"),
    "format and format:check must cover the same files",
  );
  const covered = patterns("format").split(" ");
  for (const pattern of [
    '"scripts/**/*.mjs"',
    '"tests/**/*.mjs"',
    '".github/workflows/*.yml"',
    ".github/dependabot.yml",
    "package.json",
  ]) {
    assert.ok(covered.includes(pattern), `${pattern} is not formatted`);
  }
});

test("saving a content page in the contributor workspace does not reformat it", () => {
  // Prettier rewrites most of a page and turns the `{/*` of a commented-out tab into `{/\*`, so
  // that the build fails.
  assert.match(
    read(join(root, ".prettierignore")),
    /^src\/content\/\*\*\/\*\.mdx$/m,
  );
  const settings = JSON.parse(
    read(join(root, ".devcontainer/devcontainer.json")).replace(
      /^\s*\/\/.*$/gm,
      "",
    ),
  ).customizations.vscode.settings;
  assert.equal(settings["[mdx]"]["editor.formatOnSave"], false);
});

test("nothing uses linkinator any more, so it is not a dependency", () => {
  // The Link Checker runs lychee; linkinator crawled five pages and was dropped.
  const manifest = JSON.parse(read(join(root, "package.json")));
  assert.ok(
    !(
      "linkinator" in { ...manifest.dependencies, ...manifest.devDependencies }
    ),
    "linkinator is still in package.json: run pnpm remove linkinator",
  );
  assert.doesNotMatch(
    read(join(root, "pnpm-lock.yaml")),
    /linkinator/,
    "pnpm-lock.yaml still mentions linkinator",
  );
});
