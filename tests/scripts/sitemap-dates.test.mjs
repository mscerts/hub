// The times in the sitemap (src/utils/sitemap-dates.mjs), on scratch repositories: the build of the live site starts from
// a copy with only the newest commit, in which every file looks new.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { pageDates, sourceFile } from "../../src/utils/sitemap-dates.mjs";

const at = (path) => `https://msfthub.com${path}`;

/** Runs git in a folder, on a given day. */
const git = (cwd, day, ...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: join(cwd, "no-such-file"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.org",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.org",
      ...(day && {
        GIT_AUTHOR_DATE: `${day}T10:00:00+02:00`,
        GIT_COMMITTER_DATE: `${day}T10:00:00+02:00`,
      }),
    },
  });

function commit(cwd, day, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  git(cwd, day, "add", "-A");
  git(cwd, day, "commit", "-q", "-m", `Changes of ${day}`);
}

/** A repository with four days of changes, one of which came with a pull request that was merged later. */
function repository(folder) {
  mkdirSync(folder);
  git(folder, "2026-10-01", "init", "-q", "-b", "main");
  commit(folder, "2026-10-01", {
    "src/content/docs/azure/AZ-104.mdx": "one",
    "src/content/docs/azure/AZ-900.mdx": "one",
    "src/content/docs/labs.mdx": "one",
    "src/content/blog/first-post.mdx": "one",
    "src/pages/privacy.astro": "one",
  });
  git(folder, null, "checkout", "-q", "-b", "change");
  commit(folder, "2026-10-05", { "src/content/docs/azure/AZ-104.mdx": "two" });
  git(folder, null, "checkout", "-q", "main");
  commit(folder, "2026-10-08", { "src/pages/privacy.astro": "two" });
  git(folder, "2026-10-12", "merge", "-q", "--no-ff", "-m", "Merge", "change");
  commit(folder, "2026-10-20", { "README.md": "not a page" });
}

/** Runs a check in a folder of its own and removes it afterwards. */
function inScratch(check) {
  const folder = mkdtempSync(join(tmpdir(), "sitemap-dates-"));
  try {
    repository(join(folder, "hub"));
    return check(join(folder, "hub"), folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** What Cloudflare Pages does: a new repository with the newest commit and nothing before it. */
function copyOfNewestCommit(hub, folder) {
  const copy = join(folder, "copy");
  mkdirSync(copy);
  git(copy, null, "init", "-q");
  git(copy, null, "remote", "add", "origin", pathToFileURL(hub).href);
  const head = git(hub, null, "rev-parse", "HEAD").trim();
  git(copy, null, "fetch", "-q", "--depth", "1", "origin", head);
  git(copy, null, "reset", "-q", "--hard", "FETCH_HEAD");
  return copy;
}

const noWarning = (text) => assert.fail(text);

test("every page is looked up in its own file, and a list of pages in none", () => {
  assert.equal(
    sourceFile("/certs/azure/az-104/"),
    "src/content/docs/azure/az-104.mdx",
  );
  assert.equal(
    sourceFile("/certs/labs/azure/az-104/"),
    "src/content/docs/labs/azure/az-104.mdx",
  );
  assert.equal(sourceFile("/certs/welcome/"), "src/content/docs/welcome.mdx");
  assert.equal(sourceFile("/news/a-post/"), "src/content/blog/a-post.mdx");
  assert.equal(sourceFile("/privacy/"), "src/pages/privacy.astro");
  assert.equal(sourceFile("/certs/labs/"), null);
  assert.equal(sourceFile("/certs/vouchers/"), null);
  // What these show comes from the data files, so their own file says nothing about their last change.
  assert.equal(sourceFile("/certs/guide/roadmap/"), null);
  assert.equal(sourceFile("/certs/guide/certification-poster/"), null);
  assert.equal(sourceFile("/certs/mega-diagram/"), null);
});

test("a page has the time of its last change, a merged one that of the merge", () => {
  inScratch((hub) => {
    const date = pageDates({ cwd: hub, onServer: false, warn: noWarning });
    assert.equal(date(at("/certs/azure/az-104/")), "2026-10-12T08:00:00.000Z");
    assert.equal(date(at("/certs/azure/az-900/")), "2026-10-01T08:00:00.000Z");
    assert.equal(date(at("/news/first-post/")), "2026-10-01T08:00:00.000Z");
    assert.equal(date(at("/privacy/")), "2026-10-08T08:00:00.000Z");
    for (const list of ["/", "/certs/", "/certs/labs/", "/news/"])
      assert.equal(date(at(list)), undefined, list);
  });
});

test("the copy with only the newest commit gives no time, and the right ones after the older commits are fetched", () => {
  inScratch((hub, folder) => {
    const copy = copyOfNewestCommit(hub, folder);
    const cut = pageDates({ cwd: copy, onServer: false, warn: noWarning });
    assert.equal(cut(at("/certs/azure/az-104/")), undefined);
    assert.equal(cut(at("/privacy/")), undefined);
    const whole = pageDates({ cwd: copy, onServer: true, warn: noWarning });
    assert.equal(whole(at("/certs/azure/az-104/")), "2026-10-12T08:00:00.000Z");
    assert.equal(whole(at("/privacy/")), "2026-10-08T08:00:00.000Z");
  });
});

test("when the older commits cannot be fetched or there is no repository, the sitemap goes without times", () => {
  inScratch((hub, folder) => {
    const copy = copyOfNewestCommit(hub, folder);
    git(copy, null, "remote", "remove", "origin");
    const warnings = [];
    const date = pageDates({
      cwd: copy,
      onServer: true,
      warn: (text) => warnings.push(text),
    });
    assert.equal(date(at("/privacy/")), undefined);
    assert.match(
      warnings.join("\n"),
      /^\[sitemap\] the older commits could not/,
    );

    const none = [];
    const empty = join(folder, "empty");
    mkdirSync(empty);
    writeFileSync(join(empty, ".git"), "gitdir: nowhere\n"); // Not a repository, whatever lies above it.
    const nothing = pageDates({
      cwd: empty,
      onServer: false,
      warn: (text) => none.push(text),
    });
    assert.equal(nothing(at("/privacy/")), undefined);
    assert.match(none.join("\n"), /^\[sitemap\] no dates/);
  });
});
