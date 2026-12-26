// scripts/study-guide-history-redate.mjs: the recorded dates of the study guide versions read again
// (docs/study-guide-changes.md, "The date of a version"), and the repository's own files, whose dates have to be
// what scripts/lib/guide-date.mjs reads. Offline.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  emptyHistory,
  readAllHistories,
  readHistory,
  recordVersion,
  writeHistory,
} from "../../scripts/lib/guide-history.mjs";
import {
  redated,
  redatedCourses,
} from "../../scripts/study-guide-history-redate.mjs";
import { domains, guide } from "../fixtures/study-guide-changes/guides.mjs";

const root = resolve(import.meta.dirname, "../..");
const script = join(root, "scripts/study-guide-history-redate.mjs");

/** Two versions of a guide that names the month, recorded while the reader did not know months. */
function unread() {
  let history = emptyHistory("DP-700");
  for (const [asOf, day] of [
    ["2026-07", "2026-10-15"],
    ["2027-03", "2026-12-20"],
  ])
    history = recordVersion(
      history,
      guide({ asOf, domains: domains() }),
      day,
    ).history;
  for (const version of history.versions) version.asOf = null;
  return history;
}

const course = (n, asOf) =>
  JSON.stringify(
    {
      code: "DP-700",
      inputs: {
        guideAsOf: "July 2026",
        guideVersion: { n, asOf, firstSeen: "2026-10-15" },
      },
    },
    null,
    2,
  ) + "\n";

test("every recorded date is what the text of its version says", () => {
  const wrong = readAllHistories(
    join(root, "src/data_files/study-guide-history"),
  ).flatMap((history) =>
    redated(history).changes.map(
      (c) =>
        `${history.code} version ${c.n}: ${c.from}, the guide says ${c.to}`,
    ),
  );
  assert.deepEqual(
    wrong,
    [],
    "run node scripts/study-guide-history-redate.mjs --write",
  );
});

test("redated reads each version again and leaves the rest of the history alone", () => {
  const before = unread();
  const { history, changes } = redated(before);
  assert.deepEqual(changes, [
    { n: 1, from: null, to: "2026-07" },
    { n: 2, from: null, to: "2027-03" },
  ]);
  assert.deepEqual(
    history.versions.map(({ asOf, ...rest }) => rest),
    before.versions.map(({ asOf, ...rest }) => rest),
  );
  assert.equal(before.versions[0].asOf, null, "the input is not modified");
  assert.deepEqual(redated(history).changes, []);
});

test("the command line writes the histories and the courses that name a corrected version, only with --write", () => {
  const dir = mkdtempSync(join(tmpdir(), "redate-"));
  try {
    const histories = join(dir, "histories");
    const courses = join(dir, "courses");
    mkdirSync(courses);
    writeHistory(histories, unread());
    writeFileSync(join(courses, "DP-700.json"), course(1, null));
    writeFileSync(join(courses, "DP-700.next.json"), course(2, null));
    writeFileSync(join(courses, "DP-600.json"), course(1, null));
    const run = (...args) =>
      execFileSync(
        process.execPath,
        [script, "--dir", histories, "--courses", courses, ...args],
        { encoding: "utf8" },
      );
    const text = (name) => readFileSync(join(courses, name), "utf8");

    const dry = run();
    assert.match(
      dry,
      /^DP-700: version 1: no date -> 2026-07, version 2: no date -> 2027-03; 2 course files\.$/m,
    );
    assert.match(dry, /3 files would change/);
    assert.equal(readHistory(histories, "DP-700").versions[0].asOf, null);
    assert.equal(text("DP-700.json"), course(1, null));

    assert.match(run("--write"), /3 files written/);
    assert.deepEqual(
      readHistory(histories, "DP-700").versions.map((v) => v.asOf),
      ["2026-07", "2027-03"],
    );
    assert.equal(text("DP-700.json"), course(1, "2026-07"));
    assert.equal(text("DP-700.next.json"), course(2, "2027-03"));
    assert.equal(text("DP-600.json"), course(1, null), "another exam's course");
    assert.match(run(), /Every recorded date is what the study guide says\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a course that names a version whose date stays is not touched", () => {
  const dir = mkdtempSync(join(tmpdir(), "redate-"));
  try {
    writeFileSync(join(dir, "DP-700.json"), course(1, "2026-07-01"));
    assert.deepEqual(
      redatedCourses(dir, "DP-700", [{ n: 2, from: null, to: "2027-03" }]),
      [],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
