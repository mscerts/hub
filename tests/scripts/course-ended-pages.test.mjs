// Tests of the weekly check for course pages that Microsoft marks as ended (docs/monitors/course-ended-pages.md).
// Fully offline: small course files, a small catalog and an in-memory `gh`.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ISSUE_LABEL,
  ISSUE_TITLE,
  TITLES_ISSUE_TITLE,
  endedPages,
  main,
  pagesOfCourses,
  reportOf,
  titlesReportOf,
} from "../../scripts/course-ended-pages.mjs";
import { fakeIssues } from "./helpers/issues.mjs";

const temp = mkdtempSync(join(tmpdir(), "course-ended-"));
after(() => rmSync(temp, { recursive: true, force: true }));
let made = 0;

const docs = (path) => ({ target: { kind: "docs", path }, title: "Stored" });
const course = (basics, picks) => ({
  domains: [
    {
      title: "Domain",
      groups: [
        {
          title: "Manage groups",
          foundations: basics.map(docs),
          tasks: [
            { key: "domain/group/task", text: "Do it", picks: picks.map(docs) },
          ],
        },
      ],
    },
  ],
});
const LEARN = "https://learn.microsoft.com";
const page = (path, title) => ({ url: `${LEARN}${path}`, title });

/** A folder of course files and a learnsync checkout with this catalog. */
function world(files, catalog) {
  const root = join(temp, String(++made));
  const courses = join(root, "courses");
  mkdirSync(courses, { recursive: true });
  mkdirSync(join(root, "data"));
  for (const [name, value] of Object.entries(files))
    writeFileSync(join(courses, `${name}.json`), JSON.stringify(value));
  const setCatalog = (list) =>
    writeFileSync(
      join(root, "data", "docs-catalog.json"),
      JSON.stringify(list),
    );
  setCatalog(catalog);
  writeFileSync(
    join(root, "data", "learn-catalog.json"),
    JSON.stringify({ modules: [] }),
  );
  const { gh, issues, calls } = fakeIssues();
  const run = async (env = {}, deps = {}) => {
    const lines = [];
    const code = await main(
      {
        COURSES_DIR: courses,
        LEARNSYNC_DIR: root,
        MIN_PAGES: "1",
        TODAY: "2026-12-29",
        CREATE_ISSUES: "1",
        ERROR_FILE: join(root, "error.md"),
        GITHUB_OUTPUT: join(root, "output"),
        RETRY_DELAY_MS: "0",
        ...env,
      },
      { gh, log: (line) => lines.push(line), ...deps },
    );
    return { code, out: lines.join("\n") };
  };
  return { root, courses, issues, calls, run, setCatalog };
}

test("the pages of a course are its basics and its tasks, of the course in force and the next one", () => {
  const { courses } = world(
    {
      "SC-300": course(["/a"], ["/b"]),
      "SC-300.next": course([], ["/c"]),
      "SC-300.previous": course([], ["/old"]),
      "DP-1000": course([], ["/b"]),
      notes: { domains: [] },
    },
    [],
  );
  const pages = pagesOfCourses(courses);
  assert.deepEqual([...pages.keys()].sort(), ["/a", "/b", "/c"]);
  assert.deepEqual(
    [...pages.get("/a")],
    [["SC-300", "Manage groups (basics)"]],
  );
  assert.deepEqual(
    [...pages.get("/b")],
    [
      ["DP-1000", "Do it"],
      ["SC-300", "Do it"],
    ],
  );
});

test("only Microsoft's own mark in the title counts, on a page that a course has", () => {
  const pages = new Map(
    ["/z", "/a", "/current", "/legacy-auth"].map((p) => [
      p,
      new Map([["SC-300", "Do it"]]),
    ]),
  );
  const ended = endedPages(pages, [
    page("/z", "Investigate incidents (Legacy) - Microsoft Defender XDR"),
    page("/a", "Deprecated memberOf preview for groups"),
    page("/current", "Create a group"),
    page("/legacy-auth", "Block legacy authentication"),
    page("/elsewhere", "Something (retired)"),
    { url: "https://example.com/z", title: "Another site (retired)" },
  ]);
  assert.deepEqual(
    ended.map((e) => e.path),
    ["/a", "/z"],
  );
  assert.deepEqual(ended[0].exams, [["SC-300", "Do it"]]);
});

test("the report names page, course and skill, and text from Learn stays text", () => {
  const body = reportOf([
    {
      path: "/a",
      title: "Deprecated | [x](https://evil.example) <b> @someone",
      exams: [
        ["MD-102", "Plan groups"],
        ["SC-300", "Manage groups"],
      ],
    },
  ]);
  assert.match(body, /^Microsoft's title of a page on our courses says/);
  assert.match(
    body,
    /\]\(https:\/\/learn\.microsoft\.com\/a\) \| MD-102 \| Plan groups \|/,
  );
  assert.match(body, /\| SC-300 \| Manage groups \|/);
  assert.doesNotMatch(body, /<b>|@someone|\]\(https:\/\/evil/);
  assert.match(body, /course-add\.mjs <CODE> --drop/);
});

test("one issue: created, left alone, rewritten when the list changes, closed when it is empty", async () => {
  const w = world({ "SC-300": course([], ["/a", "/b"]) }, [
    page("/a", "A (legacy)"),
    page("/b", "B"),
  ]);
  assert.match((await w.run()).out, /created the issue/);
  assert.equal(w.issues.length, 1);
  assert.equal(w.issues[0].title, ISSUE_TITLE);
  assert.equal(w.issues[0].label, ISSUE_LABEL);
  assert.match((await w.run()).out, /says so already/);
  assert.deepEqual(w.issues[0].comments, []);

  w.setCatalog([page("/a", "A (legacy)"), page("/b", "B (retired)")]);
  assert.match((await w.run()).out, /rewrote the issue/);
  assert.equal(w.issues.length, 1);
  assert.match(w.issues[0].body, /2 pages on our courses/);
  assert.match(w.issues[0].comments[0], /2 pages now/);

  w.setCatalog([page("/a", "A"), page("/b", "B")]);
  assert.match((await w.run()).out, /closed the issue/);
  assert.equal(w.issues[0].state, "closed");
  assert.match((await w.run()).out, /no issue is open/);
  assert.match(
    readFileSync(join(w.root, "output"), "utf8"),
    /check_failed=false/,
  );
  assert.ok(!existsSync(join(w.root, "error.md")));
});

test("new titles are written into the course files, unless it is a dry run or the issues cannot be written", async () => {
  const w = world({ "SC-300": course(["/a"], ["/b"]) }, [
    page("/a", "First | new <b> @name"),
    page("/b", "Stored"),
  ]);
  const file = join(w.courses, "SC-300.json");
  const titles = () =>
    [...readFileSync(file, "utf8").matchAll(/"title": ?"(\w+[^"]*)"/g)].map(
      ([, title]) => title,
    );
  const before = readFileSync(file, "utf8");
  const summary = join(w.root, "summary.md");
  const env = { WRITE_TITLES: "1", GITHUB_STEP_SUMMARY: summary };
  const updated = () =>
    /titles_updated=(\w+)\s*$/.exec(
      readFileSync(join(w.root, "output"), "utf8"),
    )?.[1];

  for (const off of [{ WRITE_TITLES: "" }, { DRY_RUN: "1" }]) {
    const { code, out } = await w.run({ ...env, ...off });
    assert.equal(code, 0);
    assert.match(out, /1 pages have a new title on Learn/);
    assert.equal(updated(), "false");
  }
  const noIssues = await w.run(env, {
    gh: () => {
      throw new Error("gh is down");
    },
  });
  assert.equal(noIssues.code, 1);
  assert.equal(updated(), "false");
  assert.equal(readFileSync(file, "utf8"), before);

  const { code, out } = await w.run(env);
  assert.equal(code, 0, out);
  assert.match(out, /Took 1 new titles over/);
  assert.equal(updated(), "true");
  assert.deepEqual(titles(), [
    "Domain",
    "Manage groups",
    "First | new <b> @name",
    "Stored",
  ]);
  const table = readFileSync(summary, "utf8");
  assert.match(table, /## New titles on the course pages: 1/);
  assert.match(table, /\| Stored \| \[First .*\]\(.*\/a\) \| SC-300 \|/);
  assert.doesNotMatch(table, /<b>|@name/);

  assert.match((await w.run(env)).out, /0 pages have a new title/);
  assert.equal(updated(), "false");
  assert.deepEqual(w.issues, []);
});

test("too many new titles at once are not taken over: a second issue asks a person, and goes when they are done", async () => {
  const w = world({ "SC-300": course(["/a"], ["/b"]) }, [
    page("/a", "First | new <b> @name"),
    page("/b", "Stored"),
  ]);
  const before = readFileSync(join(w.courses, "SC-300.json"), "utf8");
  const env = { MAX_TITLES: "1" };
  assert.match((await w.run(env)).out, /1 pages have a new title on Learn/);
  assert.deepEqual(w.issues, []);

  w.setCatalog([page("/a", "First | new <b> @name"), page("/b", "Second new")]);
  const many = await w.run({ ...env, WRITE_TITLES: "1" });
  assert.match(many.out, /Issue about titles: created the issue/);
  assert.equal(readFileSync(join(w.courses, "SC-300.json"), "utf8"), before);
  assert.match(
    readFileSync(join(w.root, "output"), "utf8"),
    /titles_updated=false\s*$/,
  );
  assert.deepEqual(
    w.issues.map((issue) => [issue.title, issue.label]),
    [[TITLES_ISSUE_TITLE, ISSUE_LABEL]],
  );
  const { body } = w.issues[0];
  assert.match(body, /^Microsoft has given 2 pages on our courses a new title/);
  assert.match(body, /node scripts\/course-titles\.mjs --write/);
  assert.match(
    body,
    /\| Stored \| \[Second new\]\(https:\/\/learn\.microsoft\.com\/b\) \| SC-300 \|/,
  );
  assert.doesNotMatch(body, /<b>|@name|First \| new/);

  w.setCatalog([page("/a", "Stored"), page("/b", "Second new")]);
  assert.match((await w.run(env)).out, /Issue about titles: closed the issue/);
  assert.equal(w.issues[0].state, "closed");
});

test("an issue about many titles shows the first fifty, so that GitHub takes it", () => {
  const changes = Array.from({ length: 351 }, (_, n) => ({
    path: `/azure/${n}`,
    from: "Old title of a page about something",
    to: "New title of the same page",
    codes: ["AZ-104", "AZ-305"],
  }));
  const body = titlesReportOf(changes);
  assert.equal(body.match(/^\| Old title/gm).length, 50);
  assert.match(body, /The first 50 /);
  assert.ok(body.length < 60_000);
  assert.doesNotMatch(titlesReportOf(changes.slice(0, 50)), /The first/);
});

test("a dry run and a run by hand print the list and touch no issue", async () => {
  const w = world({ "SC-300": course([], ["/a"]) }, [page("/a", "A (legacy)")]);
  for (const env of [{ DRY_RUN: "1" }, { CREATE_ISSUES: "" }]) {
    const { code, out } = await w.run(env);
    assert.equal(code, 0);
    assert.match(out, /1 that Microsoft marks as ended/);
    assert.match(out, /\/a \| A \(legacy\) \| SC-300/);
  }
  assert.deepEqual(w.calls, []);
});

test("a catalog that is too small or cannot be read stops the run and leaves the issue alone", async () => {
  const w = world({ "SC-300": course([], ["/a"]) }, [page("/a", "A")]);
  const small = await w.run({ MIN_PAGES: "2" });
  assert.equal(small.code, 1);
  assert.match(
    readFileSync(join(w.root, "error.md"), "utf8"),
    /has 1 pages, expected at least 2/,
  );
  assert.match(
    readFileSync(join(w.root, "output"), "utf8"),
    /check_failed=true/,
  );

  let asked = 0;
  const down = await w.run(
    { LEARNSYNC_DIR: "" },
    {
      fetchImpl: async () => {
        asked += 1;
        return { ok: false, status: 503 };
      },
    },
  );
  assert.equal(down.code, 1);
  assert.equal(asked, 3);
  assert.match(down.out, /docs-catalog\.json: HTTP 503/);
  assert.deepEqual(w.calls, []);

  const up = await w.run(
    { LEARNSYNC_DIR: "" },
    {
      fetchImpl: async () => ({
        ok: true,
        json: async () => [page("/a", "A")],
      }),
    },
  );
  assert.equal(up.code, 0);
});

test("the courses of this repository can be read, and no stored title has the mark", () => {
  const dir = fileURLToPath(
    new URL("../../src/data_files/courses", import.meta.url),
  );
  const pages = pagesOfCourses(dir);
  assert.ok(pages.size > 5000, `${pages.size} pages`);
  assert.ok(pages.has("/entra/identity/users/groups-dynamic-rule-advanced"));
});
