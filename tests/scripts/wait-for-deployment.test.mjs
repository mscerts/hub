import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  DEPLOYMENT_CHECK,
  OWN_MINUTES,
  WAIT_MINUTES,
  waitForDeployment,
} from "../../scripts/wait-for-deployment.mjs";
import { loadWorkflows, root } from "./helpers/workflows.mjs";

const PUSH = "a".repeat(40);
const LATER = "b".repeat(40);
const LATEST = "c".repeat(40);

/** A GitHub whose deployments are functions of the minute; every pause is one minute. */
function world(deployments, later = []) {
  let minute = 0;
  const calls = [];
  const log = [];
  const gh = (args) => {
    calls.push(args[1]);
    if (args[1].includes("/compare/")) return later.join("\n");
    const commit = args[1].match(/commits\/(\w+)\//)[1];
    return deployments[commit]?.(minute) ?? "";
  };
  return {
    calls,
    log,
    minutes: () => minute,
    run: () =>
      waitForDeployment({
        gh,
        repo: "owner/site",
        commit: PUSH,
        now: () => minute * 60_000,
        pause: async () => {
          minute += 1;
        },
        log: (line) => log.push(line),
      }),
  };
}

test("waits until the deployment of the push has succeeded", async () => {
  const site = world({ [PUSH]: (minute) => (minute >= 3 ? "success" : "") });
  assert.equal(await site.run(), PUSH);
  assert.equal(site.minutes(), 3);
  assert.equal(
    site.calls[0],
    `repos/owner/site/commits/${PUSH}/check-runs?check_name=${encodeURIComponent(DEPLOYMENT_CHECK)}`,
  );
  assert.ok(site.calls.every((call) => !call.includes("/compare/")));
});

test("a later deployment counts when the push's own failed", async () => {
  const site = world(
    {
      [PUSH]: (minute) => (minute >= 2 ? "failure" : ""),
      [LATEST]: (minute) => (minute >= 5 ? "success" : ""),
    },
    [LATER, LATEST],
  );
  assert.equal(await site.run(), LATEST);
  assert.equal(site.minutes(), 5);
});

test("a later deployment counts when the push never got its own", async () => {
  const site = world({ [LATER]: () => "success" }, [LATER]);
  assert.equal(await site.run(), LATER);
  assert.equal(site.minutes(), OWN_MINUTES);
});

test("gives up with the state of the deployment when nothing goes live", async () => {
  const site = world({ [PUSH]: () => "failure" });
  await assert.rejects(site.run(), /not on the live site .* hub: failure\)/);
  assert.equal(site.minutes(), WAIT_MINUTES);
});

test("an answer that does not come is asked for again", async () => {
  const site = world({
    [PUSH]: (minute) => {
      if (minute < 2) throw new Error("HTTP 502");
      return "success";
    },
  });
  assert.equal(await site.run(), PUSH);
  assert.deepEqual(site.log.slice(0, 1), ["GitHub did not answer: HTTP 502"]);
});

test("the command line asks gh and needs a full commit id", () => {
  const dir = mkdtempSync(join(tmpdir(), "wait-"));
  try {
    const fake = join(dir, "gh.mjs");
    writeFileSync(fake, 'console.log("success");\n');
    const run = (commit) =>
      spawnSync(
        process.execPath,
        ["scripts/wait-for-deployment.mjs", "--commit", commit],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            GH_CLI_SCRIPT: fake,
            GITHUB_REPOSITORY: "owner/site",
          },
        },
      );
    const good = run(PUSH);
    assert.equal(good.status, 0, good.stderr);
    assert.match(
      good.stdout,
      new RegExp(`Live with the deployment of ${PUSH}`),
    );
    const bad = run("main");
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /full id of the commit/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("search engines hear of the pages after the wait, and no waiting run is dropped", () => {
  const { code } = loadWorkflows().find(({ name }) => name === "indexnow.yml");
  const at = (text) => {
    const index = code.indexOf(text);
    assert.notEqual(index, -1, `indexnow.yml lacks: ${text}`);
    return index;
  };
  assert.ok(at("name: Get changed content files") < at("wait-for-deployment"));
  assert.ok(at("wait-for-deployment") < at("name: Submit to IndexNow"));
  assert.doesNotMatch(code, /^\s*concurrency:/m);
  const timeout = Number(code.match(/timeout-minutes: (\d+)/)[1]);
  assert.ok(timeout > WAIT_MINUTES + 5, `the job stops after ${timeout}`);
  assert.equal(
    code.split("if: steps.changes.outputs.skip != 'true'").length,
    4,
  );
});
