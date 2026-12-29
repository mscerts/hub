#!/usr/bin/env node
/**
 * Give the cards of our courses the titles their pages have on Microsoft Learn now (docs/courses.md > "Titles").
 *
 *   node scripts/course-titles.mjs [CODE...] [--write]
 *
 * Compares the titles in the course files (src/data_files/courses, the previous and the upcoming course too) and in the
 * decision lists (src/data_files/course-decisions) with learnsync's catalogs, for the exams named or for all of them, and
 * prints the ones that changed. With --write the files get Learn's titles and the course pages are written again.
 *
 * A title that marks the page as ended, or as an exercise, is not taken: a course cannot have such a page, so somebody
 * has to decide what takes its place. It is printed.
 *
 * Environment: LEARNSYNC_DIR (a checkout of mscerts/learnsync; else ../learnsync, else its files on GitHub).
 * Exit code: 0 done, 1 a course page could not be written, 2 usage or input problem.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main as renderMain } from "./course-file.mjs";
import { learnsyncDir } from "./course-source.mjs";
import { eachPick } from "./lib/course-format.mjs";
import { retitle, titleReader } from "./lib/course-titles.mjs";
import { readCatalogs } from "./lib/learnsync-catalog.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "Usage: node scripts/course-titles.mjs [CODE...] [--write]";

/**
 * The titles in the files under `data` (the folders courses and course-decisions) that Learn has changed (`titleNow`
 * of titleReader). Returns { pages, changes, held, files }: how many pages the courses have, the new titles as
 * [{ path, from, to, codes }], those a course cannot take ([{ path, from, to, why, codes }]), and the files with their new
 * content as [{ file, code, value, course }]. Writes nothing.
 */
export function compareTitles({ data, titleNow, codes = null }) {
  const pages = new Set();
  const found = { changes: new Map(), held: new Map() };
  const files = [];
  for (const folder of ["courses", "course-decisions"]) {
    const dir = join(data, folder);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const [, code] =
        /^([A-Z]{2,3}-\d{3,4})(?:\.next|\.previous)?\.json$/.exec(name) ?? [];
      if (!code || (codes && !codes.includes(code))) continue;
      const file = join(dir, name);
      const before = JSON.parse(readFileSync(file, "utf8"));
      for (const { pick } of eachPick(before)) pages.add(pick.target.path);
      const { value, ...lists } = retitle(before, titleNow);
      for (const [kind, list] of Object.entries(lists))
        for (const change of list) {
          const known = found[kind].get(change.path);
          if (known) known.codes.add(code);
          else
            found[kind].set(change.path, { ...change, codes: new Set([code]) });
        }
      if (lists.changes.length)
        files.push({ file, code, value, course: folder === "courses" });
    }
  }
  const sorted = (map) =>
    [...map.values()]
      .map((change) => ({ ...change, codes: [...change.codes].sort() }))
      .sort((a, b) => (a.path < b.path ? -1 : 1));
  return {
    pages: pages.size,
    changes: sorted(found.changes),
    held: sorted(found.held),
    files,
  };
}

/** Writes the files of compareTitles and renders the pages of their courses. Returns the codes whose page failed. */
export async function writeTitles({ files, root, env, error }) {
  for (const { file, value } of files)
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  const quiet = { env, root, log() {}, error, write() {} };
  const failed = [];
  for (const code of new Set(
    files.filter((f) => f.course).map((f) => f.code),
  )) {
    const name = `${code.toLowerCase()}.mdx`;
    const page = join(root, "src", "content", "docs", "courses", name);
    if (!existsSync(page)) continue;
    if ((await renderMain(["render", code, "--out", page], quiet)) !== 0)
      failed.push(code);
  }
  return failed;
}

export async function main(argv, deps = {}) {
  const {
    env = process.env,
    root = repoRoot,
    log = console.log,
    error = console.error,
    fetchImpl,
  } = deps;
  const write = argv.includes("--write");
  const codes = argv.filter((a) => a !== "--write").map((a) => a.toUpperCase());
  const data = join(root, "src", "data_files");
  const unknown = codes.filter(
    (code) => !existsSync(join(data, "courses", `${code}.json`)),
  );
  if (unknown.length) {
    error(`There is no course for ${unknown.join(", ")}.\n${USAGE}`);
    return 2;
  }
  let titleNow;
  try {
    titleNow = titleReader(
      await readCatalogs({
        env: { ...env, LEARNSYNC_DIR: learnsyncDir({ root, env }) },
        fetchImpl,
      }),
    );
  } catch (e) {
    error(`Cannot read learnsync's catalogs: ${e.message}`);
    return 2;
  }
  const { pages, changes, held, files } = compareTitles({
    data,
    titleNow,
    codes: codes.length ? codes : null,
  });
  for (const { path, from, to, codes: where } of changes)
    log(`${where.join(", ")} | ${path}\n  ${from}\n  ${to}`);
  for (const { path, to, why, codes: where } of held)
    log(`${where.join(", ")} | ${path}\n  not taken, ${why}: ${to}`);
  log(
    `${changes.length} of ${pages} pages have a new title on Learn${changes.length && !write ? " (--write takes them over)" : ""}.`,
  );
  if (!write) return 0;
  return (await writeTitles({ files, root, env, error })).length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));
