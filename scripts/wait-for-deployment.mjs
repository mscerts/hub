#!/usr/bin/env node
/**
 * Waits until a push is on the live site. The IndexNow workflow starts with the
 * push, but Cloudflare needs 2 to 13 minutes to build and deploy it: search engines
 * that were told at once found the old page, or none at all.
 *
 *   node scripts/wait-for-deployment.mjs --commit <sha>
 *
 * Cloudflare reports every deployment as a check of the commit ("Cloudflare Pages:
 * hub"). The push is live when that check has succeeded for its commit or, when its
 * own deployment failed or never came, for a later commit of main, which has the
 * same pages.
 *
 * Environment: GH_TOKEN (the job token), GITHUB_REPOSITORY, GH_CLI_SCRIPT (tests
 * only: a Node script run instead of the `gh` CLI).
 *
 * Exit code: 0 when the push is live, 1 when it is not after WAIT_MINUTES.
 */

import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { makeGh } from "./lib/gh.mjs";

export const DEPLOYMENT_CHECK = "Cloudflare Pages: hub";
/** How long to wait; the timeout of the job has to be longer. */
export const WAIT_MINUTES = 40;
/** How long to wait for the push's own deployment before a later one counts. */
export const OWN_MINUTES = 15;
const EVERY_SECONDS = 20;

/** "success", another conclusion of the deployment, or "" while there is none. */
function deployment(gh, repo, commit) {
  return gh([
    "api",
    `repos/${repo}/commits/${commit}/check-runs?check_name=${encodeURIComponent(DEPLOYMENT_CHECK)}`,
    "--jq",
    '.check_runs[0].conclusion // ""',
  ]);
}

/** The commits of main after this one, the newest first. */
function laterCommits(gh, repo, commit) {
  const list = gh([
    "api",
    `repos/${repo}/compare/${commit}...main`,
    "--jq",
    ".commits[].sha",
  ]);
  return list.split("\n").filter(Boolean).reverse();
}

/** The commit whose deployment put the push on the live site. */
export async function waitForDeployment({
  gh,
  repo,
  commit,
  now = Date.now,
  pause = () => sleep(EVERY_SECONDS * 1000),
  log = console.log,
}) {
  const start = now();
  const minutes = () => (now() - start) / 60_000;
  let last = "";
  while (minutes() < WAIT_MINUTES) {
    try {
      const own = deployment(gh, repo, commit);
      if (own !== last) log(`${DEPLOYMENT_CHECK}: ${own}`);
      last = own;
      if (own === "success") return commit;
      if (own || minutes() >= OWN_MINUTES) {
        const later = laterCommits(gh, repo, commit).find(
          (sha) => deployment(gh, repo, sha) === "success",
        );
        if (later) return later;
      }
    } catch (error) {
      // A single answer that does not come is no reason to give up.
      log(`GitHub did not answer: ${error.message}`);
    }
    await pause();
  }
  throw new Error(
    `${commit} is not on the live site after ${WAIT_MINUTES} minutes (${DEPLOYMENT_CHECK}: ${last || "no result"}). Run this job again after the next deployment.`,
  );
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const commit = argv[0] === "--commit" ? argv[1] : undefined;
  if (!/^[0-9a-f]{40}$/.test(commit ?? ""))
    throw new Error("--commit needs the full id of the commit.");
  if (!env.GITHUB_REPOSITORY) throw new Error("GITHUB_REPOSITORY is not set.");
  const live = await waitForDeployment({
    gh: makeGh({ ghCliScript: env.GH_CLI_SCRIPT }),
    repo: env.GITHUB_REPOSITORY,
    commit,
  });
  console.log(`Live with the deployment of ${live}.`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
