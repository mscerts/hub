/**
 * The note for the people who took an exam as a beta exam: when their result comes, for as long as it is still to come
 * (src/utils/beta-results.mjs).
 *
 * Run with: node --test tests/scripts/beta-results.test.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { examStatuses } from "../../src/data_files/exam-status.mjs";
import {
  betaResultsDue,
  betaResultsMarkdown,
  betaResultsNote,
  lastResultDay,
} from "../../src/utils/beta-results.mjs";
import { statusNote } from "../../src/utils/status-note.mjs";

const day = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);
const badge = (fields) => ({
  azure: {
    "ZZ-100": {
      text: "NEW",
      variant: "success",
      since: "2026-12-28",
      leftBeta: true,
      ...fields,
    },
  },
});
const due = (today, fields = {}, code = "ZZ-100") => {
  const results = betaResultsDue(code, day(today), badge(fields));
  return results && iso(results.due);
};

test("the results take 10 business days: no weekends, no New Year's Day, no Christmas Day", () => {
  // Monday December 28: Tue, Wed, Thu, (Fri January 1), Mon to Fri, Mon, Tue
  assert.equal(iso(lastResultDay("2026-12-28")), "2027-01-12");
  assert.equal(iso(lastResultDay("2027-03-01")), "2027-03-15");
  // a Saturday counts from the next Monday on
  assert.equal(iso(lastResultDay("2027-03-06")), "2027-03-19");
  assert.equal(iso(lastResultDay("2026-12-18")), "2027-01-05");
});

test("the note is there from the day the exam goes live until the last day, then it goes by itself", () => {
  assert.equal(due("2026-12-28"), "2027-01-12");
  // a maintainer's day can start before the UTC day does
  assert.equal(due("2026-12-27"), "2027-01-12");
  assert.equal(due("2027-01-12"), "2027-01-12");
  assert.equal(due("2027-01-13"), null);
  const lastMinute = new Date("2027-01-12T23:59:00Z");
  assert.ok(betaResultsDue("ZZ-100", lastMinute, badge()));
});

test("only an exam that came out of beta has the note", () => {
  assert.equal(due("2026-12-29", { leftBeta: undefined }), null);
  assert.equal(due("2026-12-29", { leftBeta: false }), null);
  assert.equal(due("2026-12-29", { text: "BETA" }), null);
  assert.equal(due("2026-12-29", { since: "soon" }), null);
  assert.equal(due("2026-12-29", {}, "ZZ-200"), null);
  assert.equal(betaResultsDue(undefined, day("2026-12-29"), badge()), null);
  assert.equal(betaResultsNote("ZZ-200", day("2026-12-29"), badge()), null);
});

test("an exam whose results Microsoft announced for a later time says that time", () => {
  const statuses = badge({ since: "2027-01-05", betaResultWeeks: 8 });
  const note = (today) => betaResultsNote("ZZ-100", day(today), statuses);
  assert.match(
    note("2027-02-01")[1].text,
    /your result will take about 8 weeks to be released, so expect it by about March 2, 2027 in/,
  );
  assert.ok(note("2027-03-02"));
  assert.equal(note("2027-03-03"), null);
});

test("once the results are out the note says so, until the day the last ones are expected", () => {
  const out = { betaResultsOut: "2026-12-30" };
  assert.equal(due("2026-12-31", out), "2027-01-12");
  assert.equal(due("2027-01-13", out), null);
  // released long before the announced time: 10 business days from then on are enough
  const early = {
    since: "2027-01-05",
    betaResultWeeks: 8,
    betaResultsOut: "2027-01-26",
  };
  assert.equal(due("2027-01-27", early), "2027-02-09");
  // released later than expected: the note comes back
  const late = { betaResultsOut: "2027-01-20" };
  assert.equal(due("2027-01-20", late), "2027-02-03");
  assert.equal(due("2026-12-30", { betaResultsOut: "soon" }), "2027-01-12");

  const note = betaResultsNote("ZZ-100", day("2026-12-30"), badge(out));
  assert.equal(
    note.map(({ text }) => text).join(""),
    "Microsoft released the ZZ-100 beta results on December 30, 2026. If you took it as a beta exam, look for your result in your Learn profile. If it is not there by about January 12, 2027, see what to do about a missing result.",
  );
  const betaResults = betaResultsDue("ZZ-100", day("2026-12-30"), badge(out));
  assert.deepEqual(statusNote("NEW", { betaResults }), {
    text: "Beta results are out",
    title:
      "Microsoft released the results of the people who took this exam during the beta on Dec 30, 2026.",
  });
});

test("the note names the day, the 10 business days and where to look, the same on the page and in its copy", () => {
  const note = betaResultsNote("ZZ-100", day("2026-12-29"), badge());
  assert.equal(
    note.map(({ text }) => text).join(""),
    "ZZ-100 left beta on December 28, 2026. If you took it as a beta exam, your result will take up to 10 business days to be released, so expect it by about January 12, 2027 in your Learn profile. If it is not there by then, see what to do about a missing result.",
  );
  const copy = betaResultsMarkdown(note, "https://msfthub.com");
  assert.match(
    copy,
    /^> \*\*NOTE:\*\*\n>\n> \*\*ZZ-100 left beta on December 28, 2026\.\*\* If you/,
  );
  assert.match(
    copy,
    /\[Learn profile\]\(https:\/\/learn\.microsoft\.com\/users\/me\/credentials/,
  );
  assert.match(
    copy,
    /\(https:\/\/msfthub\.com\/certs\/guide\/examproblems\/#your-result-is-missing\)/,
  );
  assert.equal(betaResultsMarkdown(null), "");
});

test("the landing page's list says when the results come", () => {
  const betaResults = betaResultsDue("ZZ-100", day("2026-12-29"), badge());
  assert.equal(
    statusNote("NEW", { betaResults }).text,
    "Beta results by about Jan 12, 2027",
  );
  assert.equal(statusNote("NEW", { betaResults: null }), null);
});

test("the note's link leads to a heading of the help page", () => {
  const page = "src/content/docs/guide/examproblems.mdx";
  assert.ok(existsSync(page), `${page} is missing`);
  assert.match(readFileSync(page, "utf8"), /^## Your result is missing$/m);
});

test("the marker is only on NEW exams, and an exam the monitor saw leave beta has it", () => {
  const tracked = JSON.parse(
    readFileSync("src/data_files/beta-exams.json", "utf8"),
  ).exams;
  for (const exams of Object.values(examStatuses)) {
    for (const [code, status] of Object.entries(exams)) {
      if ("leftBeta" in status) {
        assert.equal(status.text, "NEW", `${code}: leftBeta belongs to NEW`);
        assert.equal(typeof status.leftBeta, "boolean", code);
      }
      if ("betaResultWeeks" in status) {
        assert.equal(status.leftBeta, true, code);
        assert.ok(Number.isInteger(status.betaResultWeeks), code);
      }
      if ("betaResultsOut" in status) {
        assert.equal(status.leftBeta, true, code);
        const out = day(status.betaResultsOut);
        assert.equal(iso(out), status.betaResultsOut, `${code}: a real day`);
        assert.ok(
          status.betaResultsOut >= status.since,
          `${code}: the results come after the exam has left beta`,
        );
      }
      if (
        status.text === "NEW" &&
        tracked.some((exam) => exam.code === code && exam.flaggedGA)
      ) {
        assert.ok(
          "leftBeta" in status,
          `${code} left beta: add leftBeta: true to its badge, so that its page tells the beta takers when their result comes`,
        );
      }
    }
  }
});
