// AGENTS.md and the files it sends an agent to (docs/pages/, docs/*.md, docs/monitors/). AGENTS.md is loaded into every
// session, so it holds only what every task needs. It grew from 57 KB to 148 KB in three months, because every rule for
// one kind of page went into it; on 2026-12-30 those went into files of their own. Offline.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file) =>
  readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");

/** Every file under a folder with one of the endings, relative to the repository, with forward slashes. */
function filesUnder(dir, endings) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const path = join(root, dir, e.name);
    const name = relative(root, path).replace(/\\/g, "/");
    if (e.isDirectory())
      return e.name === "node_modules" ? [] : filesUnder(name, endings);
    return endings.some((end) => e.name.endsWith(end)) ? [name] : [];
  });
}

const LIMIT_KB = 64;

test("AGENTS.md stays short enough to be read in every session", () => {
  const kb = statSync(join(root, "AGENTS.md")).size / 1024;
  assert.ok(
    kb <= LIMIT_KB,
    `AGENTS.md has ${Math.round(kb)} KB, the limit is ${LIMIT_KB} KB. Move rules that only one kind of work needs into the file for it (the table under "Read Before You Start"), or make a new file there and list it.`,
  );
});

test('"Read Before You Start" lists every file of rules, and only files that exist', () => {
  const agents = read("AGENTS.md");
  const from = agents.indexOf("## Read Before You Start\n");
  assert.ok(from > 0);
  const listed = [
    ...agents
      .slice(from, agents.indexOf("\n---\n", from))
      .matchAll(/`(docs\/[\w./-]+\.md)`/g),
  ].map((m) => m[1]);
  for (const file of listed) assert.ok(existsSync(join(root, file)), file);
  // the runbooks of the course tools are linked from docs/courses.md, those of the monitors from their index
  const rules = filesUnder("docs", [".md"]).filter(
    (file) => !/^docs\/(course-[\w-]+\.md|monitors\/(?!README))/.test(file),
  );
  assert.deepEqual(
    rules.filter((file) => !listed.includes(file)),
    [],
  );
  const courses = read("docs/courses.md");
  for (const file of filesUnder("docs", [".md"]))
    if (/^docs\/course-/.test(file))
      assert.ok(courses.includes(`(${posix.basename(file)}`), file);
  const index = read("docs/monitors/README.md");
  for (const file of filesUnder("docs/monitors", [".md"]))
    if (!file.endsWith("README.md"))
      assert.ok(index.includes(`(${posix.basename(file)}`), file);
});

/** What each line of a file starts with, without the marks of a heading, a list or bold text. */
const starts = (text) =>
  text.split("\n").map((line) =>
    line
      .replace(/\*\*/g, "")
      .replace(/^[\s#>*_|\-\d.]+/, "")
      .toLowerCase(),
  );

/**
 * The places a text sends its reader to, as [file, section]: `AGENTS.md > Sidebar`, AGENTS.md > URL Formats,
 * `docs/monitors/measureup.md` > "Working the list" and "Voucher Pages" in `docs/pages/vouchers.md`.
 */
function references(source) {
  const text = source
    .replace(/\\`/g, "`")
    .replace(/\n[ \t]*(?:\/\/|\*)[ \t]*/g, " ");
  const found = [];
  for (const m of text.matchAll(
    /`([\w./-]+\.md)(?:#[\w-]+)? > ([^`>]+?)(?: > ([^`]+))?`/g,
  ))
    for (const section of m.slice(2).filter(Boolean))
      found.push([m[1], section.trim()]);
  for (const m of text.matchAll(/(?<!`)(AGENTS\.md) > ([A-Z][\w&/ -]+)/g))
    found.push([m[1], m[2].trim()]);
  for (const m of text.matchAll(/([\w./-]+\.md)[`)]* ?> ?"([^"]+)"/g))
    found.push([m[1], m[2]]);
  for (const m of text.matchAll(
    /"([^"\n]{3,60})" in (?:\[[^\]]*\]\()?`?([\w./-]+\.md)/g,
  ))
    found.push([m[2], m[1]]);
  return found;
}

/** The references of `source`, a text in the file `from`, that lead nowhere. */
function deadReferences(source, from) {
  return references(source).flatMap(([path, section]) => {
    const file = [
      path,
      posix.normalize(posix.join(posix.dirname(from), path)),
      `docs/${path}`,
      `docs/monitors/${path}`,
    ].find((candidate) => existsSync(join(root, candidate)));
    const known =
      file &&
      starts(read(file)).some((line) => line.startsWith(section.toLowerCase()));
    return known ? [] : [`${from}: ${path} > ${section}`];
  });
}

test("a text that sends the reader to a section names one that exists", () => {
  // the check itself
  assert.deepEqual(
    references(
      'see `AGENTS.md > Sidebar` and (AGENTS.md > URL Formats), "Lab Page\n * Workflow" in docs/pages/labs.md, `docs/monitors/measureup.md` > "Working the list"',
    ),
    [
      ["AGENTS.md", "Sidebar"],
      ["AGENTS.md", "URL Formats"],
      ["docs/monitors/measureup.md", "Working the list"],
      ["docs/pages/labs.md", "Lab Page Workflow"],
    ],
  );
  assert.deepEqual(
    deadReferences(
      '`AGENTS.md > Voucher Pages`, "Voucher Pages" in `docs/pages/vouchers.md`, "Ended offers" in `docs/pages/vouchers.md`',
      "docs/x.md",
    ),
    ["docs/x.md: AGENTS.md > Voucher Pages"],
  );

  const files = [
    "AGENTS.md",
    ...filesUnder("docs", [".md"]),
    ...filesUnder("scripts", [".mjs"]),
    ...filesUnder("src/utils", [".mjs", ".ts"]),
    ...filesUnder("src/data_files", [".mjs", ".ts"]),
    ...filesUnder(".github", [".yml"]),
    ...filesUnder("mcp-worker/src", [".ts"]),
    ...filesUnder("mcp-worker/scripts", [".ts"]),
    "src/content.config.ts",
  ];
  assert.deepEqual(
    files.flatMap((file) => deadReferences(read(file), file)),
    [],
  );
});

test("a link from one of these files to another opens a file that exists", () => {
  const dead = [];
  for (const file of ["AGENTS.md", ...filesUnder("docs", [".md"])]) {
    const text = read(file).replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
    for (const [, target] of text.matchAll(
      /\]\((?!https?:|\/|#|mailto:)([^)\s#]+)(?:#[^)\s]*)?\)/g,
    ))
      if (!existsSync(join(root, dirname(file), target)))
        dead.push(`${file}: ${target}`);
  }
  assert.deepEqual(dead, []);
});
