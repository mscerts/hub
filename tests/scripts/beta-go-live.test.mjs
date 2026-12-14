import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { betaGoLiveLabel, shortRange } from "../../src/utils/beta-go-live.mjs";
import { examStatuses } from "../../src/data_files/exam-status.mjs";

const root = join(import.meta.dirname, "..", "..");
const day = (iso) => new Date(`${iso}T12:00:00Z`);

test("a beta exam shows the usual 10-12 week window until its last day", () => {
  // March 1, 2027 + 10 weeks = May 10, + 12 weeks = May 24 (the example of the beta notes)
  const entry = { betaStart: "2027-03-01" };
  assert.equal(
    betaGoLiveLabel(entry, day("2027-03-02")).text,
    "Expected to go live May 10 – May 24, 2027",
  );
  assert.equal(
    betaGoLiveLabel(entry, day("2027-05-24")).text,
    "Expected to go live May 10 – May 24, 2027",
  );
  assert.match(
    betaGoLiveLabel(entry, day("2027-03-02")).title,
    /10-12 weeks after the beta period begins \(March 1, 2027\): between May 10, 2027 and May 24, 2027/,
  );
});

test("a window across the new year names both years", () => {
  assert.equal(
    betaGoLiveLabel({ betaStart: "2026-10-14" }, day("2026-12-13")).text,
    "Expected to go live Dec 23, 2026 – Jan 6, 2027",
  );
  assert.equal(
    shortRange(
      new Date(Date.UTC(2026, 11, 23)),
      new Date(Date.UTC(2027, 0, 6)),
    ),
    "Dec 23, 2026 – Jan 6, 2027",
  );
});

test("after the window it says the exam is due to go live", () => {
  assert.equal(
    betaGoLiveLabel({ betaStart: "2027-03-01" }, day("2027-05-25")).text,
    "Due to go live, the usual window ended May 24, 2027",
  );
});

test("an exam Learn already lists as generally available says so", () => {
  assert.equal(
    betaGoLiveLabel(
      { betaStart: "2027-03-01", flaggedGA: true },
      day("2027-03-02"),
    ).text,
    "Now live on Learn",
  );
});

test("no line without a real beta start", () => {
  assert.equal(betaGoLiveLabel(undefined), null);
  assert.equal(betaGoLiveLabel({}), null);
  assert.equal(betaGoLiveLabel({ betaStart: "2027-02-31" }), null);
  assert.equal(betaGoLiveLabel({ betaStart: "soon" }), null);
});

test("every BETA exam of the landing list gets its line", () => {
  const { exams } = JSON.parse(
    readFileSync(join(root, "src/data_files/beta-exams.json"), "utf8"),
  );
  const entries = new Map(exams.map((exam) => [exam.code, exam]));
  for (const area of Object.values(examStatuses)) {
    for (const [code, status] of Object.entries(area)) {
      if (status.text !== "BETA") continue;
      assert.ok(
        betaGoLiveLabel(entries.get(code)),
        `${code} is BETA but has no expected go-live (a betaStart in beta-exams.json)`,
      );
    }
  }
});
