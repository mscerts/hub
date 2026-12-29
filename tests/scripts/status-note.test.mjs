// The line under an exam's code in the landing page's list "Recent status changes" (src/utils/status-note.mjs). Offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { recentExamStatuses } from "../../src/data_files/exam-status.mjs";
import { statusNote } from "../../src/utils/status-note.mjs";

const root = join(import.meta.dirname, "..", "..");
const day = (iso) => new Date(`${iso}T12:00:00Z`);

test("a retiring exam shows its day, and from the day after it that it has retired", () => {
  const data = { retirementDate: "2027-02-01" };
  const text = (status, iso) => statusNote(status, data, day(iso)).text;
  assert.equal(text("RETIRING", "2026-12-29"), "Retires Feb 1, 2027");
  assert.equal(text("RETIRING", "2027-02-01"), "Retires Feb 1, 2027");
  assert.equal(text("RETIRING", "2027-02-02"), "Retired Feb 1, 2027");
  assert.equal(text("RETIRED", "2027-02-02"), "Retired Feb 1, 2027");
});

test("a retirement without a real day has no line", () => {
  assert.equal(statusNote("RETIRING"), null);
  assert.equal(statusNote("RETIRING", { retirementDate: "2027-02-31" }), null);
  assert.equal(statusNote("RETIRED", { retirementDate: "soon" }), null);
});

test("a beta exam shows its window, a potential one that nothing is confirmed, the others nothing", () => {
  assert.equal(
    statusNote("BETA", { beta: { betaStart: "2027-03-01" } }, day("2027-03-02"))
      .text,
    "Expected to go live May 10 – May 24, 2027",
  );
  assert.equal(statusNote("POTENTIAL").text, "Not confirmed by Microsoft");
  assert.equal(statusNote("NEW"), null);
  assert.equal(statusNote("UPCOMING"), null);
});

test("every retiring or retired exam of the list has its day", () => {
  const { exams } = JSON.parse(
    readFileSync(join(root, "src/data_files/retiring-exams.json"), "utf8"),
  );
  const dates = Object.fromEntries(
    exams.map((exam) => [exam.code, exam.retirementDate]),
  );
  for (const area of Object.values(recentExamStatuses(dates)))
    for (const [code, { text }] of Object.entries(area))
      if (text === "RETIRING" || text === "RETIRED")
        assert.ok(
          statusNote(text, { retirementDate: dates[code] }),
          `${code} is ${text} but has no day in retiring-exams.json`,
        );
});
