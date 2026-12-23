import assert from "node:assert/strict";
import test from "node:test";
import {
  contentChangeSentence,
  courseContent,
  courseContentChanges,
} from "../../src/utils/guide-changes/course-content.mjs";

const pick = (kind, path) => ({ target: { kind, path } });
const course = (...groups) => ({
  domains: [{ groups }],
});
const group = (tasks, foundations = []) => ({ tasks, foundations });
const task = (...picks) => ({ picks });

test("a course's content is the pages it links, once each, fundamentals included", () => {
  const c = course(
    group(
      [
        task(pick("module", "/m/a"), pick("docs", "/d/a")),
        task(pick("module", "/m/a")),
      ],
      [pick("module", "/m/f")],
    ),
  );
  assert.deepEqual(
    [...courseContent(c)].sort(),
    ["docs|/d/a", "module|/m/a", "module|/m/f"].sort(),
  );
  assert.equal(courseContent({}).size, 0);
});

test("the changes count pages gained and lost per kind, and a page that only moved counts for nothing", () => {
  const before = course(
    group([
      task(pick("module", "/m/a"), pick("docs", "/d/a")),
      task(pick("module", "/m/b"), pick("docs", "/d/b")),
    ]),
  );
  const after = course(
    group([task(pick("module", "/m/a"))]),
    group([
      task(
        pick("docs", "/d/b"),
        pick("docs", "/d/c"),
        pick("module", "/m/c"),
        pick("module", "/m/d"),
        pick("github", "/g/x"),
      ),
    ]),
  );
  assert.deepEqual(courseContentChanges(before, after), {
    modules: { added: 2, removed: 1 },
    docs: { added: 1, removed: 1 },
    other: { added: 1, removed: 0 },
  });
});

test("the counts are said in plain words, for the upcoming course and for the course in force", () => {
  const both = {
    modules: { added: 3, removed: 1 },
    docs: { added: 8, removed: 5 },
    other: { added: 0, removed: 0 },
  };
  assert.equal(
    contentChangeSentence(both),
    "Compared with the previous course, the course adds 3 Microsoft Learn modules and 8 documentation pages and drops 1 Microsoft Learn module and 5 documentation pages.",
  );
  assert.equal(
    contentChangeSentence(both, "upcoming"),
    "Compared with the current course, the upcoming course adds 3 Microsoft Learn modules and 8 documentation pages and drops 1 Microsoft Learn module and 5 documentation pages.",
  );
  assert.equal(
    contentChangeSentence({ docs: { added: 1, removed: 0 } }),
    "Compared with the previous course, the course adds 1 documentation page.",
  );
  assert.equal(
    contentChangeSentence({ modules: { added: 0, removed: 2 } }),
    "Compared with the previous course, the course drops 2 Microsoft Learn modules.",
  );
  assert.equal(
    contentChangeSentence({ other: { added: 2, removed: 1 } }),
    "Compared with the previous course, the course adds 2 GitHub repositories and drops 1 GitHub repository.",
  );
  const none = { modules: { added: 0, removed: 0 } };
  assert.equal(
    contentChangeSentence(none),
    "The course keeps the same modules and documentation pages: none were added or removed.",
  );
  assert.equal(
    contentChangeSentence(none, "upcoming"),
    "The upcoming course has the same modules and documentation pages as the current one.",
  );
  assert.equal(contentChangeSentence(undefined), "");
});

test("every recorded content change names a course, a guide version and whole counts", async () => {
  const { existsSync, readFileSync } = await import("node:fs");
  const record = JSON.parse(
    readFileSync(
      new URL("../../src/data_files/course-changes.json", import.meta.url),
      "utf8",
    ),
  );
  for (const [code, versions] of Object.entries(record)) {
    assert.ok(
      existsSync(
        new URL(`../../src/data_files/courses/${code}.json`, import.meta.url),
      ),
      `${code}: no such course`,
    );
    for (const [n, entry] of Object.entries(versions)) {
      assert.ok(Number(n) >= 2, `${code}: version ${n}`);
      assert.ok(entry.from === null || entry.from < Number(n), code);
      for (const kind of ["modules", "docs", "other"])
        for (const side of ["added", "removed"])
          assert.ok(
            Number.isInteger(entry[kind]?.[side]) && entry[kind][side] >= 0,
            `${code} ${n}: ${kind}.${side}`,
          );
    }
  }
});

test("a page of the PostgreSQL manual counts as documentation", () => {
  const before = course(group([task(pick("docs", "/d/a"))]));
  const after = course(
    group([
      task(
        pick("docs", "/d/a"),
        pick("postgresql", "/docs/current/x.html"),
        pick("postgresql", "/docs/current/y.html"),
      ),
    ]),
  );
  assert.deepEqual(courseContentChanges(before, after), {
    modules: { added: 0, removed: 0 },
    docs: { added: 2, removed: 0 },
    other: { added: 0, removed: 0 },
  });
});
