#!/usr/bin/env node
/**
 * Review CLI for the resource digest (scripts/lib/resource-digest.mjs).
 * Reads the active exam and lab MDX of two commits straight out of the object
 * database (git ls-tree and git cat-file --batch; no checkout, no worktree,
 * nothing written) and prints the additions between them as review JSON on
 * stdout:
 *
 *   node scripts/resource-digest.mjs --from <40-hex> --to <40-hex>
 *   node scripts/resource-digest.mjs --to <40-hex>
 *
 * Both arguments must be full 40-hex commit ids; --from must be an ancestor of
 * --to. Without --from there is no previous snapshot, so the result is the
 * silent baseline: additions []. The script invents nothing and writes
 * nothing; every failure is a message on stderr and a non-zero exit.
 *
 * Offline tests: tests/scripts/resource-digest-cli.test.mjs (scratch repos).
 */

import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { collectResources, diffResources } from "./lib/resource-digest.mjs";

const HEX40 = /^[0-9a-f]{40}$/;

function fail(message) {
  process.stderr.write(`resource-digest: ${message}\n`);
  process.exit(1);
}

function git(args, options = {}) {
  return execFileSync("git", args, {
    encoding: "buffer",
    maxBuffer: 1 << 28,
    ...options,
  });
}

function parseArgs(argv) {
  const args = { from: null, to: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--from" || arg === "--to") {
      if (value === undefined || value.startsWith("--")) {
        fail(`${arg} needs a commit id`);
      }
      args[arg.slice(2)] = value;
      i += 1;
    } else {
      fail(`unknown argument ${arg}`);
    }
  }
  if (!args.to) fail("--to <40-hex commit id> is required");
  if (args.from && !HEX40.test(args.from))
    fail("--from must be a 40-hex commit id");
  if (!HEX40.test(args.to)) fail("--to must be a 40-hex commit id");
  return args;
}

function commitExists(repo, sha) {
  git(["rev-parse", "--quiet", "--verify", `${sha}^{commit}`], { cwd: repo });
}

function checkAncestry(repo, from, to) {
  try {
    git(["merge-base", "--is-ancestor", from, to], { cwd: repo });
  } catch (error) {
    const status = error.status;
    if (status === 1) {
      fail(`--from ${from} is not an ancestor of --to ${to}`);
    }
    fail(`git merge-base failed for ${from} ${to} (exit ${status ?? "?"})`);
  }
}

/** The scoped .mdx paths of a commit, straight from the tree (no checkout). */
function scopedPaths(repo, sha) {
  const raw = git(["ls-tree", "-r", "-z", sha, "--", "src/content/docs"], {
    cwd: repo,
  });
  const paths = [];
  for (const entry of raw.toString().split("\0")) {
    if (!entry) continue;
    const meta = entry.slice(0, entry.indexOf("\t"));
    const path = entry.slice(entry.indexOf("\t") + 1);
    if (meta.split(" ")[1] !== "blob" || !path.endsWith(".mdx")) continue;
    paths.push([path, meta.split(" ")[2]]);
  }
  return paths;
}

/** Blob contents of the given object ids, one batch read (bounded). */
function readBlobs(repo, oids) {
  const texts = new Map();
  if (oids.length === 0) return texts;
  const raw = git(["cat-file", "--batch"], {
    cwd: repo,
    input: Buffer.from(oids.map((oid) => `${oid}\n`).join("")),
  });
  let cursor = 0;
  for (const oid of oids) {
    const lineEnd = raw.indexOf(0x0a, cursor);
    if (lineEnd === -1)
      throw new Error(`git cat-file --batch: short answer for ${oid}`);
    const header = raw.subarray(cursor, lineEnd).toString();
    const [answered, type, size] = header.split(" ");
    if (answered !== oid || type !== "blob" || !/^\d+$/.test(size)) {
      throw new Error(
        `git cat-file --batch: unexpected answer ${header} for ${oid}`,
      );
    }
    const start = lineEnd + 1;
    const length = Number(size);
    texts.set(oid, raw.subarray(start, start + length).toString());
    cursor = start + length + 1; // the content is followed by its own newline
  }
  return texts;
}

/** collectResources() over the scoped docs of one commit. */
function snapshot(repo, sha) {
  const entries = scopedPaths(repo, sha);
  const texts = readBlobs(
    repo,
    entries.map(([, oid]) => oid),
  );
  return collectResources(
    entries.map(([path, oid]) => ({ path, text: texts.get(oid) })),
  );
}

/**
 * The review record for one repository, as a pure function of its arguments so
 * the tests can call it directly: {from, to, additions}. from is null without
 * --from (the silent baseline).
 */
export function review(repo, { from, to }) {
  commitExists(repo, to);
  if (from) {
    commitExists(repo, from);
    checkAncestry(repo, from, to);
  }
  const before = from ? snapshot(repo, from) : null;
  const after = snapshot(repo, to);
  return {
    from: from ?? null,
    to,
    additions: diffResources(before, after),
  };
}

function main(argv) {
  const args = parseArgs(argv);
  const record = review(process.cwd(), args);
  process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
}

const invoked = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;
if (invoked) {
  main(process.argv.slice(2));
}
