// scripts/lib/guide-date.mjs: the date a study guide states in a heading, as a day or as a month
// (docs/study-guide-changes.md, "The date of a version"). Offline.
import assert from "node:assert/strict";
import test from "node:test";
import { hasUnreadDate, statedDate } from "../../scripts/lib/guide-date.mjs";

const iso = (heading) => statedDate(heading)?.iso ?? null;

test("a day is read however Microsoft writes it", () => {
  for (const [heading, day] of [
    ["## Skills measured as of October 14, 2026", "2026-10-14"],
    ["Skills measured as of March 2, 2026", "2026-03-02"],
    ["Skills measured as of 14 October 2026", "2026-10-14"],
    ["Skills measured as of 1st March 2027", "2027-03-01"],
    ["Skills measured as of Oct 14, 2026", "2026-10-14"],
    ["Skills measured as of Sept. 9, 2026", "2026-09-09"],
    ["Skills measured as of October 14 2026", "2026-10-14"],
    ["Skills measured as of 2026-10-14", "2026-10-14"],
    ["Skills measured from January 14, 2027", "2027-01-14"],
    ["Skills measured (effective January 14, 2027)", "2027-01-14"],
    ["Skills measured starting on January 14, 2027", "2027-01-14"],
    ["Skills measured as of  October\u00a014,  2026", "2026-10-14"],
  ])
    assert.equal(iso(heading), day, heading);
});

test("a guide that names only the month has a month, never an invented day", () => {
  assert.deepEqual(statedDate("## Skills measured as of July 2026"), {
    text: "July 2026",
    iso: "2026-07",
  });
  assert.equal(iso("### Skills at a glance as of January 2026"), "2026-01");
  assert.equal(iso("Skills measured as of Jan 2026"), "2026-01");
});

test("a heading without a date has none, and 'prior to' is the date of the version after it", () => {
  for (const heading of [
    "## Skills measured",
    "Skills measured prior to May 1, 2026",
    "Skills measured prior to July 2026",
    "Skills measured as of Smarch 2026",
    "Skills measured as of February 31, 2027",
    "Skills measured as of 2026-13-01",
    "Skills measured in 2026",
  ])
    assert.equal(statedDate(heading), null, heading);
});

test("a year without a readable date is told apart from a heading that states no date", () => {
  for (const heading of [
    "Skills measured as of Q1 2027",
    "Skills measured as of February 31, 2027",
    "Skills measured, version 2027",
  ])
    assert.equal(hasUnreadDate(heading), true, heading);
  for (const heading of [
    "Skills measured",
    "Skills measured as of July 2026",
    "Skills measured prior to May 1, 2026",
  ])
    assert.equal(hasUnreadDate(heading), false, heading);
});
