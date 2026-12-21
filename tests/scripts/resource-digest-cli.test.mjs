import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

// The CLI over scratch repositories: no network, no real worktree of this
// repository is touched (every command runs with cwd set to the fixture), and
// nothing is written by the script itself: the fixtures are the only writes.

const ROOT = resolve(import.meta.dirname, "../..");
const CLI = join(ROOT, "scripts", "resource-digest.mjs");
const GIT = ["-c", "user.name=T", "-c", "user.email=t@example.com"];

function sh(repo, args) {
  return execFileSync("git", GIT.concat(args), { cwd: repo, encoding: "utf8" });
}

/** A scratch repo with one exam page; extra cards move it forward. */
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), "resource-digest-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const docs = join(repo, "src", "content", "docs", "azure");
  mkdirSync(docs, { recursive: true });
  const card = (title, href) =>
    `<LinkCard title="${title}" href="${href}" />\n`;
  const page = (...cards) =>
    `---\ntitle: AZ-800 Study Materials\n---\n<Tabs>\n<TabItem label="Text">\n${cards.join("")}</TabItem>\n</Tabs>\n`;
  writeFileSync(join(docs, "AZ-800.mdx"), page());
  sh(repo, ["add", "-A"]);
  sh(repo, ["commit", "-qm", "base"]);
  const base = sh(repo, ["rev-parse", "HEAD"]).trim();
  writeFileSync(
    join(docs, "AZ-800.mdx"),
    page(
      card(
        "Course",
        "https://learn.microsoft.com/training/courses/az-800t00?WT.mc_id=studentamb_165290",
      ),
    ),
  );
  sh(repo, ["add", "-A"]);
  sh(repo, ["commit", "-qm", "card"]);
  const next = sh(repo, ["rev-parse", "HEAD"]).trim();
  return { repo, base, next };
}

function run(repo, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: repo,
    encoding: "utf8",
  });
}

test("a new card between ancestor commits is reported as an addition", () => {
  const { repo, base, next } = fixture();
  const result = run(repo, ["--from", base, "--to", next]);
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(result.stdout);
  assert.deepEqual(record.from, base);
  assert.deepEqual(record.to, next);
  assert.deepEqual(record.additions, [
    {
      url: "https://learn.microsoft.com/training/courses/az-800t00?WT.mc_id=studentamb_165290",
      title: "Course",
      pages: ["/certs/azure/az-800/"],
    },
  ]);
});

test("the same commit twice is silent: no additions", () => {
  const { repo, next } = fixture();
  const result = run(repo, ["--from", next, "--to", next]);
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(result.stdout);
  assert.deepEqual(record.additions, []);
});

test("a second run of the same comparison repeats the same record", () => {
  const { repo, base, next } = fixture();
  assert.deepEqual(
    JSON.parse(run(repo, ["--from", base, "--to", next]).stdout),
    JSON.parse(run(repo, ["--from", base, "--to", next]).stdout),
  );
});

test("without --from the baseline is silent and from is null", () => {
  const { repo, next } = fixture();
  const result = run(repo, ["--to", next]);
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(result.stdout);
  assert.equal(record.from, null);
  assert.deepEqual(record.additions, []);
});

test("a from that is not an ancestor of to is rejected", () => {
  const { repo, base } = fixture();
  // A second root commit on an orphan branch shares no history with base.
  execFileSync("git", GIT.concat(["checkout", "-q", "--orphan", "other"]), {
    cwd: repo,
  });
  execFileSync("git", ["rm", "-rqf", "."], { cwd: repo });
  mkdirSync(join(repo, "src", "content", "docs"), { recursive: true });
  writeFileSync(
    join(repo, "src", "content", "docs", "README.mdx"),
    "---\ntitle: Other\n---\nNot an exam page.\n",
  );
  sh(repo, ["add", "-A"]);
  sh(repo, ["commit", "-qm", "orphan"]);
  const orphan = sh(repo, ["rev-parse", "HEAD"]).trim();
  const result = run(repo, ["--from", base, "--to", orphan]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not an ancestor/);
  assert.equal(result.stdout, "");
});

test("missing and malformed refs are rejected", () => {
  const { repo, next, base } = fixture();
  // A well-formed 40-hex id of an object the repository does not have.
  const missing = "a".repeat(40);
  const absent = run(repo, ["--from", missing, "--to", next]);
  assert.notEqual(absent.status, 0);
  assert.equal(absent.stdout, "");
  // Short and branch names are not accepted, only full ids.
  const short = run(repo, ["--from", next.slice(0, 12), "--to", next]);
  assert.notEqual(short.status, 0);
  const branch = run(repo, ["--from", "HEAD", "--to", next]);
  assert.notEqual(branch.status, 0);
  // The same holds for --to.
  assert.notEqual(run(repo, ["--to", "main"]).status, 0);
  assert.notEqual(run(repo, ["--to", next.slice(0, 40) + "0"]).status, 0);
  // A missing value or an unknown argument fails too.
  assert.notEqual(run(repo, ["--from", base, "--to"]).status, 0);
  assert.notEqual(run(repo, ["--to", next, "extra"]).status, 0);
  assert.notEqual(run(repo, []).status, 0);
});

test("the CLI writes nothing: the fixture stays at its HEAD", () => {
  const { repo, next } = fixture();
  run(repo, ["--from", next, "--to", next]);
  assert.equal(sh(repo, ["status", "--porcelain"]), "");
  assert.equal(sh(repo, ["rev-parse", "HEAD"]).trim(), next);
});
