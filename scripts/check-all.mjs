#!/usr/bin/env node
// Runs what CI runs (.github/workflows/ci.yml), side by side, and prints one summary.
//
//   pnpm check:all                    every step
//   pnpm check:all --skip build,mcp   leave steps out
//   pnpm check:all --only tests       run only the steps named
//   pnpm check:all --list             print the steps and exit
//
// One after the other the checks take about four minutes on a fast machine; side by
// side they take about as long as the slowest one. The steps are the CI jobs'
// commands, with one difference: CI's `pnpm lint` ends with `pnpm typecheck`
// (astro check), which `pnpm build` runs first anyway, so here it runs once, in the
// build. shellcheck and actionlint run when they are installed and are reported as
// skipped otherwise (CI installs them). Each step writes its output to a log file;
// a failed step prints its last lines, and the tests step the names of the failing
// tests. The exit code is 1 when a step failed.
//
// Nothing here pushes, commits or changes tracked files: `pnpm build` writes dist/
// and the MCP worker writes its ignored content bundle, as they do on their own.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");

/** Whether `command` can be started from the shell (it answers `--version`). */
export function onPath(command) {
  const result = spawnSync(`${command} --version`, {
    shell: true,
    stdio: "ignore",
    windowsHide: true,
    timeout: 30_000,
  });
  return result.status === 0;
}

/**
 * The steps, from the package's scripts. `lint` must be "<shell syntax check> &&
 * pnpm typecheck" and `build` must start with "astro check &&": the type check runs
 * once, in the build (tests/scripts/check-all.test.mjs keeps this true).
 */
export function stepsFor(scripts, { has = onPath } = {}) {
  const lintParts = scripts.lint.split(" && ");
  if (lintParts.at(-1) !== "pnpm typecheck") {
    throw new Error(
      `the lint script no longer ends with "pnpm typecheck": update scripts/check-all.mjs (${scripts.lint})`,
    );
  }
  if (!scripts.build.startsWith(`${scripts.typecheck} && `)) {
    throw new Error(
      `the build script no longer starts with the type check: update scripts/check-all.mjs (${scripts.build})`,
    );
  }
  const optional = (name, command) =>
    has(name)
      ? { name, command }
      : { name, command, skip: `${name} is not installed (CI runs it)` };
  return [
    { name: "format", command: "pnpm format:check" },
    { name: "lint", command: lintParts.slice(0, -1).join(" && ") },
    optional(
      "shellcheck",
      "shellcheck --severity=error scripts/*.sh scripts/pnpm-sandbox",
    ),
    optional("actionlint", "actionlint"),
    { name: "tests", command: "pnpm test:scripts" },
    { name: "build", command: "pnpm build" },
    {
      name: "mcp",
      command: "pnpm --dir mcp-worker check && pnpm --dir mcp-worker build",
    },
  ];
}

/** The names of the failing tests in the output of `node --test`. */
export function failingTests(output) {
  const start = output.lastIndexOf("✖ failing tests:");
  if (start === -1) return [];
  const names = [];
  for (const line of output.slice(start).split(/\r?\n/).slice(1)) {
    const match = line.match(/^✖ (.+?)(?: \([\d.]+ms\))?$/);
    if (!match) continue;
    const name = match[1];
    if (/\.test\.mjs$/.test(name) || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

/** The arguments: { list, only, skip }. */
export function parseArgs(args) {
  const options = { list: false, only: null, skip: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--list") options.list = true;
    else if (arg === "--only" || arg === "--skip") {
      const value = args[++i];
      if (!value)
        throw new Error(`${arg} needs a comma-separated list of steps`);
      const names = value.split(",").filter(Boolean);
      if (arg === "--only") options.only = names;
      else options.skip.push(...names);
    } else
      throw new Error(
        `unknown argument ${arg} (use --only <steps>, --skip <steps> or --list)`,
      );
  }
  return options;
}

/** The steps the options keep; an unknown step name is an error, and so is keeping none. */
export function selectSteps(steps, { only, skip }) {
  const known = new Set(steps.map((step) => step.name));
  for (const name of [...(only ?? []), ...skip]) {
    if (!known.has(name)) {
      throw new Error(
        `unknown step "${name}" (the steps are ${[...known].join(", ")})`,
      );
    }
  }
  const kept = steps.filter(
    (step) =>
      (only === null || only.includes(step.name)) && !skip.includes(step.name),
  );
  if (kept.length === 0) throw new Error("no step is left to run");
  return kept;
}

/** Runs one step in the shell, its output to `logFile`: { code, ms }. */
function runStep(step, { cwd, logFile }) {
  return new Promise((done) => {
    const started = Date.now();
    const log = createWriteStream(logFile);
    const child = spawn(step.command, {
      cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    const finish = (code) =>
      log.end(() => done({ code, ms: Date.now() - started }));
    child.on("error", (error) => {
      log.write(`\n${error}\n`);
      finish(-1);
    });
    child.on("close", (code) => finish(code ?? -1));
  });
}

/**
 * Runs the steps side by side. `run(step, { cwd, logFile })` is replaced in the
 * tests. Reports each step when it ends; resolves to the results in step order.
 */
export async function runSteps(
  steps,
  { cwd = root, logDir, run = runStep, report = () => {} } = {},
) {
  return Promise.all(
    steps.map(async (step) => {
      if (step.skip) {
        const result = { ...step, status: "skipped" };
        report(result);
        return result;
      }
      const logFile = join(logDir, `${step.name}.log`);
      const { code, ms } = await run(step, { cwd, logFile });
      const result = {
        ...step,
        status: code === 0 ? "passed" : "failed",
        code,
        ms,
        logFile,
      };
      report(result);
      return result;
    }),
  );
}

const seconds = (ms) => `${(ms / 1000).toFixed(0)}s`;

function line(result) {
  if (result.status === "skipped")
    return `- ${result.name}: skipped, ${result.skip}`;
  const mark = result.status === "passed" ? "✔" : "✖";
  const exit = result.status === "failed" ? `, exit ${result.code}` : "";
  return `${mark} ${result.name} (${seconds(result.ms)}${exit})`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { scripts } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const steps = selectSteps(stepsFor(scripts), options);
  if (options.list) {
    for (const step of steps) {
      console.log(
        `${step.name}: ${step.command}${step.skip ? ` (skipped: ${step.skip})` : ""}`,
      );
    }
    return 0;
  }
  const logDir = mkdtempSync(join(tmpdir(), "msfthub-check-"));
  console.log(
    `Running ${steps.map((step) => step.name).join(", ")} side by side; logs in ${logDir}`,
  );
  const started = Date.now();
  const results = await runSteps(steps, {
    logDir,
    report: (result) => console.log(line(result)),
  });
  const failed = results.filter((result) => result.status === "failed");
  console.log(
    `\nDone in ${seconds(Date.now() - started)}: ${results.length - failed.length} of ${results.length} steps passed or skipped.`,
  );
  for (const result of failed) {
    const output = readFileSync(result.logFile, "utf8");
    console.log(`\n--- ${result.name} failed (${result.logFile}) ---`);
    const tests = result.name === "tests" ? failingTests(output) : [];
    if (tests.length > 0) {
      console.log(`Failing tests (${tests.length}):`);
      for (const name of tests) console.log(`  ✖ ${name}`);
    } else {
      console.log(output.trimEnd().split(/\r?\n/).slice(-40).join("\n"));
    }
  }
  return failed.length > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`check-all: ${error.message}`);
      process.exit(2);
    },
  );
}
