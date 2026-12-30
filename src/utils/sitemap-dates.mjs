// The time a page last changed, for the sitemap (astro.config.mjs). A search engine reads a page again sooner when that
// time is new, and stops believing it when it is wrong, so a page only gets one when we know it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const git = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    timeout: 60_000,
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Pages whose own file stays the same while what they show changes: the lists of pages, and the maps made from data. */
const LISTS = new Set([
  "/certs/labs/",
  "/certs/vouchers/",
  "/certs/guide/roadmap/",
  "/certs/guide/certification-poster/",
  "/certs/mega-diagram/",
]);

/**
 * The file a page is written in, in small letters like its address, or null. For the start page, the exam index and the
 * News page, which are put together from many files, it is a file that does not exist.
 */
export function sourceFile(pathname) {
  if (LISTS.has(pathname)) return null;
  const [, folder, page] = /^\/(certs|news)\/(.+)\/$/.exec(pathname) ?? [];
  if (page) return `src/content/${folder === "news" ? "blog" : "docs"}/${page}.mdx`;
  return `src/pages/${pathname.split("/").filter(Boolean).join("/")}.astro`;
}

/**
 * Cloudflare Pages copies only the newest commit, and in such a copy every file looks as if that commit had written it.
 * The commits before it, without their files, are fetched in about a second.
 */
export function fetchHistory(cwd) {
  if (git(cwd, "rev-parse", "--is-shallow-repository").trim() !== "true") return;
  const head = git(cwd, "rev-parse", "HEAD").trim();
  git(cwd, "fetch", "--quiet", "--unshallow", "--filter=blob:none", "--no-tags", "origin", head);
}

/**
 * When each file of the pages last changed on this branch: small-letter path -> Date. A change that came with a pull
 * request counts from the day it was merged. The oldest commit of a cut history is left out, because it has every file.
 */
export function lastChanges(cwd) {
  const cutFile = resolve(cwd, git(cwd, "rev-parse", "--git-path", "shallow").trim());
  const cut = new Set(existsSync(cutFile) ? readFileSync(cutFile, "utf8").split("\n") : []);
  const log = git(
    cwd, "-c", "core.quotepath=off", "log", "--first-parent", "-m", "--no-renames", "--name-only",
    "--format=commit %H %ct", "--", "src/content/docs", "src/content/blog", "src/pages",
  );
  const changes = new Map();
  let seconds = 0;
  for (const line of log.split("\n")) {
    const commit = /^commit ([0-9a-f]{40,64}) (\d+)$/.exec(line);
    if (commit) seconds = cut.has(commit[1]) ? 0 : Number(commit[2]);
    else if (line && seconds > (changes.get(line.toLowerCase()) ?? 0)) changes.set(line.toLowerCase(), seconds);
  }
  return new Map([...changes].map(([file, time]) => [file, new Date(time * 1000)]));
}

/** What gives the sitemap the time of an address, or undefined. Without a history the sitemap goes without times. */
export function pageDates({ cwd = process.cwd(), onServer = Boolean(process.env.CF_PAGES), warn = console.warn } = {}) {
  let changes = new Map();
  try {
    if (onServer) fetchHistory(cwd);
  } catch (error) {
    warn(`[sitemap] the older commits could not be fetched: ${String(error.message).split("\n")[0]}`);
  }
  try {
    changes = lastChanges(cwd);
  } catch (error) {
    warn(`[sitemap] no dates, the history could not be read: ${String(error.message).split("\n")[0]}`);
  }
  return (address) => changes.get(sourceFile(new URL(address).pathname))?.toISOString();
}
