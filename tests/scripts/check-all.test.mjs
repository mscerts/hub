// scripts/check-all.mjs runs the CI checks side by side. These tests keep its steps
// equal to what .github/workflows/ci.yml runs, and check the runner with fake steps
// (no build, no test suite: they would take minutes and run the suite inside itself).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  failingTests,
  parseArgs,
  runSteps,
  selectSteps,
  stepsFor,
} from "../../scripts/check-all.mjs";
import { jobsOf, readText, root } from "./helpers/workflows.mjs";

const { scripts } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
const installed = () => true;
const missing = () => false;

const scratch = mkdtempSync(join(tmpdir(), "check-all-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

test("package.json runs the script as pnpm check:all", () => {
  assert.equal(scripts["check:all"], "node scripts/check-all.mjs");
});

test("every command the CI workflow runs is a step, and the type check runs once, in the build", () => {
  const steps = stepsFor(scripts, { has: installed });
  const commands = steps.map((step) => step.command);
  const ci = jobsOf(readText(join(root, ".github", "workflows", "ci.yml")));
  const ran = ci.flatMap((job) =>
    job.steps
      .filter((step) => step.run && !/^pnpm install\b/.test(step.run))
      .filter((step) => !/^\s*sudo |apt-get|curl /m.test(step.run))
      .map((step) => ({
        command: step.run.trim(),
        dir: step.text.match(/^ {8}working-directory: (\S+)\s*$/m)?.[1] ?? null,
      })),
  );
  assert.ok(ran.length >= 6, "the CI workflow's commands were not found");
  for (const { command, dir } of ran) {
    if (command === "pnpm lint") {
      // lint = shell syntax check + typecheck; the typecheck is the build's first command
      const [syntax] = scripts.lint.split(" && pnpm typecheck");
      assert.ok(commands.includes(syntax), "the shell syntax check is a step");
      assert.ok(scripts.build.startsWith(`${scripts.typecheck} && `));
      continue;
    }
    if (dir) {
      const local = command.replace(/^pnpm /, `pnpm --dir ${dir} `);
      assert.ok(
        commands.some((c) => c.split(" && ").includes(local)),
        `CI runs "${command}" in ${dir}, which no step runs`,
      );
      continue;
    }
    assert.ok(
      commands.includes(command),
      `CI runs "${command}", which no step runs`,
    );
  }
});

test("stepsFor refuses a lint or build script it would check wrongly", () => {
  assert.throws(
    () =>
      stepsFor(
        { ...scripts, lint: "bash -n scripts/*.sh" },
        { has: installed },
      ),
    /no longer ends with "pnpm typecheck"/,
  );
  assert.throws(
    () => stepsFor({ ...scripts, build: "astro build" }, { has: installed }),
    /no longer starts with the type check/,
  );
});

test("a linter that is not installed is skipped and says so", () => {
  const steps = stepsFor(scripts, { has: missing });
  for (const name of ["shellcheck", "actionlint"]) {
    assert.match(
      steps.find((step) => step.name === name).skip,
      /not installed/,
    );
  }
  assert.equal(
    stepsFor(scripts, { has: installed }).filter((step) => step.skip).length,
    0,
  );
});

test("--only and --skip choose steps, and an unknown name or nothing left is an error", () => {
  const steps = stepsFor(scripts, { has: installed });
  assert.deepEqual(
    selectSteps(steps, parseArgs(["--only", "tests,format"])).map(
      (s) => s.name,
    ),
    ["format", "tests"],
  );
  assert.ok(
    !selectSteps(steps, parseArgs(["--skip", "build", "--skip", "mcp"]))
      .map((s) => s.name)
      .some((name) => name === "build" || name === "mcp"),
  );
  assert.throws(
    () => selectSteps(steps, parseArgs(["--only", "deploy"])),
    /unknown step "deploy"/,
  );
  // Nothing checked must not look like everything passed.
  for (const args of [
    ["--only", "lint", "--skip", "lint"],
    ["--only", ","],
  ])
    assert.throws(
      () => selectSteps(steps, parseArgs(args)),
      /no step is left to run/,
      args.join(" "),
    );
  assert.throws(() => parseArgs(["--only"]), /needs a comma-separated list/);
  assert.throws(() => parseArgs(["--fast"]), /unknown argument/);
  assert.equal(parseArgs(["--list"]).list, true);
});

test("the steps run side by side, a failure is reported with its exit code and a skip runs nothing", async () => {
  const node = JSON.stringify(process.execPath);
  const wait = (ms, code = 0) =>
    `${node} -e "setTimeout(() => { console.log('done'); process.exit(${code}); }, ${ms})"`;
  const steps = [
    { name: "a", command: wait(800) },
    { name: "b", command: wait(800, 3) },
    {
      name: "c",
      command: "this-command-does-not-exist",
      skip: "not installed",
    },
  ];
  const reported = [];
  const started = Date.now();
  const results = await runSteps(steps, {
    cwd: scratch,
    logDir: scratch,
    report: (result) => reported.push(result.name),
  });
  const elapsed = Date.now() - started;
  // one after the other would be 1600 ms and more; side by side about 800 plus start-up
  assert.ok(
    elapsed < 1500,
    `the steps took ${elapsed} ms: they did not run side by side`,
  );
  assert.deepEqual(
    results.map((r) => [r.name, r.status, r.code]),
    [
      ["a", "passed", 0],
      ["b", "failed", 3],
      ["c", "skipped", undefined],
    ],
  );
  assert.equal(readFileSync(results[1].logFile, "utf8").trim(), "done");
  assert.deepEqual(reported.sort(), ["a", "b", "c"]);
});

test("the failing tests are read from the summary of node --test, without files and repeats", () => {
  const output = [
    "✔ passes (1.2ms)",
    "✖ fails early (3ms)",
    "ℹ fail 2",
    "",
    "✖ failing tests:",
    "",
    "test at tests\\scripts\\a.test.mjs:10:1",
    "✖ fails early (3ms)",
    "  AssertionError [ERR_ASSERTION]: no",
    "",
    "test at tests\\scripts\\b.test.mjs:5:1",
    "✖ tests\\scripts\\b.test.mjs (90ms)",
    "✖ a describe block (1200.5ms)",
    "✖ fails early (3ms)",
  ].join("\n");
  assert.deepEqual(failingTests(output), ["fails early", "a describe block"]);
  assert.deepEqual(failingTests("✔ all good"), []);
});
