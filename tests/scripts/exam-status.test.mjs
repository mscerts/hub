import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  NEW_BADGE_DAYS,
  NEW_BADGE_SKEW_DAYS,
  RETIRED_LISTED_DAYS,
  examStatusNames,
  examStatusStyles,
  examStatuses,
  isExamStatusVisible,
  isPotentialExam,
  recentExamStatuses,
  visibleExamStatuses,
} from "../../src/data_files/exam-status.mjs";

const root = join(import.meta.dirname, "..", "..");
const NEW = (since, extra = {}) => ({
  text: "NEW",
  variant: "success",
  since,
  ...extra,
});
const BETA = { text: "BETA", variant: "tip" };
const RETIRING = { text: "RETIRING", variant: "danger" };
const RETIRED = { text: "RETIRED", variant: "note" };
const POTENTIAL = { text: "POTENTIAL", variant: "note", since: "2026-12-22" };

// The examples below read this copy, not the data file: an exam that leaves
// beta, retires or loses its badge is an ordinary edit of the file and must not
// fail a test (the Archive Retired Exams workflow runs these before it
// commits). The tests that say "of the data file" check its real entries.
const SAMPLE = {
  azure: {
    "AI-300": NEW("2026-09-24"),
    "AI-500": NEW("2026-09-30"),
    "AZ-400": RETIRING,
    "AZ-401": BETA,
    "AZ-800": RETIRED,
    "AZ-801": RETIRED,
    "AZ-802": NEW("2026-09-24"),
    "DP-800": NEW("2026-09-24"),
    "DP-1000": POTENTIAL,
  },
  github: { "GH-600": NEW("2026-09-24"), "GH-700": BETA },
  microsoft365: { "MS-102": RETIRED },
  office: {},
};

test("a NEW badge is shown for 90 days: the since day is day 0, the 90th day hides it", () => {
  assert.equal(NEW_BADGE_DAYS, 90);
  const status = NEW("2026-09-30");
  assert.equal(isExamStatusVisible(status, "2026-09-30"), true, "day 0");
  assert.equal(isExamStatusVisible(status, "2026-12-28"), true, "day 89");
  assert.equal(isExamStatusVisible(status, "2026-12-29"), false, "day 90");
  assert.equal(isExamStatusVisible(status, "2027-06-01"), false, "much later");
  // a Date works like its UTC day, whatever the time of day
  assert.equal(
    isExamStatusVisible(status, new Date("2026-12-28T23:59:59Z")),
    true,
  );
  assert.equal(
    isExamStatusVisible(status, new Date("2026-12-29T00:00:00Z")),
    false,
  );
});

test("a NEW badge without a real since day, or dated more than a day ahead, is never shown", () => {
  for (const since of [
    undefined,
    null,
    "",
    "2026-9-24",
    "2026-02-31",
    "24 September 2026",
    "2026-09-24T00:00:00Z",
    20260924,
  ]) {
    assert.equal(
      isExamStatusVisible(NEW(since), "2026-10-15"),
      false,
      String(since),
    );
  }
  assert.equal(isExamStatusVisible(NEW("2026-10-17"), "2026-10-15"), false);
  assert.equal(isExamStatusVisible(NEW("2026-10-15"), "2026-10-15"), true);
});

test("a since day one day ahead counts as today: a maintainer's calendar day can start before the UTC day", () => {
  assert.equal(NEW_BADGE_SKEW_DAYS, 1);
  // 23:57 UTC on October 15 is already October 16 in Prague (UTC+2)
  assert.equal(isExamStatusVisible(NEW("2026-10-16"), "2026-10-15"), true);
  assert.equal(
    isExamStatusVisible(NEW("2026-10-16"), new Date("2026-10-15T23:57:00Z")),
    true,
  );
  assert.equal(isExamStatusVisible(NEW("2026-10-17"), "2026-10-15"), false);
  // the 90 days still count from the since day
  assert.equal(isExamStatusVisible(NEW("2026-10-16"), "2027-01-13"), true);
  assert.equal(isExamStatusVisible(NEW("2026-10-16"), "2027-01-14"), false);
});

test("every other status is always shown, and a bad today is an error, not 'never'", () => {
  for (const text of [
    "BETA",
    "RETIRING",
    "RETIRED",
    "AT RISK",
    "UPCOMING",
    "POTENTIAL",
  ]) {
    assert.equal(
      isExamStatusVisible({ text, variant: "tip" }, "2030-01-01"),
      true,
      text,
    );
  }
  assert.throws(
    () => isExamStatusVisible(NEW("2026-09-24"), "next week"),
    /Not a date/,
  );
});

test("visibleExamStatuses keeps the shape, drops expired NEW entries and the since field", () => {
  const shown = visibleExamStatuses("2026-10-15", SAMPLE);
  assert.deepEqual(Object.keys(shown), Object.keys(SAMPLE));
  assert.deepEqual(shown.azure["AI-500"], { text: "NEW", variant: "success" });
  assert.ok(
    !Object.values(shown).some((exams) =>
      Object.values(exams).some((status) => "since" in status),
    ),
    "since never reaches the badge",
  );
  assert.deepEqual(shown.azure["AZ-400"], RETIRING);
  // three and a half months on, every NEW is gone and the rest stays
  const later = visibleExamStatuses("2027-02-01", SAMPLE);
  for (const [area, exams] of Object.entries(SAMPLE)) {
    for (const [code, status] of Object.entries(exams)) {
      assert.equal(
        code in later[area],
        status.text !== "NEW",
        `${code} on 2027-02-01`,
      );
    }
  }
});

test("the NEW entries of the data file are valid: a real past since day, success variant, an existing exam page", () => {
  // today's UTC day plus the skew a maintainer's own calendar day can have
  const today = new Date(Date.now() + NEW_BADGE_SKEW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const news = Object.entries(examStatuses).flatMap(([area, exams]) =>
    Object.entries(exams)
      .filter(([, status]) => status.text === "NEW")
      .map(([code, status]) => ({ area, code, status })),
  );
  for (const { area, code, status } of news) {
    assert.equal(status.variant, "success", `${code}: variant`);
    assert.ok(
      /^\d{4}-\d{2}-\d{2}$/.test(status.since) &&
        new Date(`${status.since}T00:00:00Z`).toISOString().slice(0, 10) ===
          status.since,
      `${code}: since "${status.since}" is not a real YYYY-MM-DD day (the badge would never show)`,
    );
    assert.ok(
      status.since <= today,
      `${code}: since ${status.since} is more than a day ahead of today (UTC), so the badge would not show yet`,
    );
    const page = join(root, "src", "content", "docs", area, `${code}.mdx`);
    assert.ok(existsSync(page), `${code}: ${page} does not exist`);
  }
  // since belongs to NEW and to POTENTIAL (checked in potential-exam.test.mjs): another
  // status that carries it is a copy-paste mistake
  for (const [area, exams] of Object.entries(examStatuses)) {
    for (const [code, status] of Object.entries(exams)) {
      if (!["NEW", "POTENTIAL"].includes(status.text)) {
        assert.ok(
          !("since" in status),
          `${area}/${code}: only NEW and POTENTIAL have since`,
        );
      }
    }
  }
});

test("every status text has a name, a style and a case on the landing page, and the pages read the statuses through the filtered lists", () => {
  const texts = new Set(
    Object.values(examStatuses).flatMap((exams) =>
      Object.values(exams).map((status) => status.text),
    ),
  );
  const landing = readFileSync(
    join(
      root,
      "src",
      "components",
      "sections",
      "landing",
      "QuickLinksCenter.astro",
    ),
    "utf8",
  );
  for (const text of texts) {
    const key = text.replace(" ", "_");
    assert.ok(key in examStatusNames, `${text} has no examStatusNames entry`);
    assert.ok(key in examStatusStyles, `${text} has no examStatusStyles entry`);
    assert.ok(
      landing.includes(`case "${text}":`),
      `${text} has no case in getStatusClass of QuickLinksCenter.astro (it would show in the neutral grey)`,
    );
  }
  // an expired NEW badge (sidebar and landing list) and an old RETIRED exam
  // (landing list) only go away if the places use the filtered lists
  assert.match(landing, /recentExamStatuses\(/);
  assert.doesNotMatch(landing, /visibleExamStatuses/);
  assert.doesNotMatch(landing, /Object\.entries\(examStatuses\)/);
  const sidebar = readFileSync(
    join(root, "src", "data_files", "docs-sidebar.ts"),
    "utf8",
  );
  assert.match(sidebar, /visibleExamStatuses\(\)/);
  assert.doesNotMatch(sidebar, /statuses = examStatuses\[/);
});

test("the Beta Exam Monitor's GA issue tells the maintainer to set NEW with a since day", () => {
  const script = readFileSync(
    join(root, "scripts", "beta-exam-check.mjs"),
    "utf8",
  );
  assert.match(script, /text: "NEW", variant: "success", since: /);
  assert.match(script, /hides by itself after 90 days/);
});

test("a RETIRED exam is listed on the landing page for 90 days after its retirement date, the date itself being day 0", () => {
  assert.equal(RETIRED_LISTED_DAYS, 90);
  const dates = { "AZ-800": "2026-09-30", "AZ-801": "2026-09-30" };
  const listed = (today) =>
    Object.keys(recentExamStatuses(dates, today, SAMPLE).azure).filter((code) =>
      ["AZ-800", "AZ-801"].includes(code),
    );
  assert.deepEqual(listed("2026-10-15"), ["AZ-800", "AZ-801"]);
  assert.deepEqual(listed("2026-12-28"), ["AZ-800", "AZ-801"], "day 89");
  assert.deepEqual(listed("2026-12-29"), [], "day 90");
  assert.deepEqual(listed(new Date("2026-12-28T23:59:59Z")), [
    "AZ-800",
    "AZ-801",
  ]);
  assert.deepEqual(listed(new Date("2026-12-29T00:00:00Z")), []);
});

test("the landing list keeps every other status and drops a RETIRED exam without a real, reached retirement date", () => {
  const dates = {
    "AZ-800": "2026-09-30",
    // AZ-400 is RETIRING, not RETIRED: it stays, whatever its date says
    "AZ-400": "2027-02-01",
    // a date that is not a day never lists a RETIRED badge
    "AZ-801": "2026-02-31",
  };
  const list = recentExamStatuses(dates, "2026-10-15", SAMPLE);
  assert.deepEqual(list.azure["AZ-800"], RETIRED);
  assert.equal("AZ-801" in list.azure, false, "an invalid date");
  assert.deepEqual(list.azure["AZ-400"], RETIRING);
  assert.deepEqual(list.azure["AI-500"], { text: "NEW", variant: "success" });
  assert.deepEqual(list.azure["AZ-401"], BETA);
  assert.deepEqual(Object.keys(list), Object.keys(SAMPLE));
  // no tracker at all, or a RETIRED exam still ahead of its date
  const listsAz800 = (retirementDates, today) =>
    "AZ-800" in recentExamStatuses(retirementDates, today, SAMPLE).azure;
  assert.equal(listsAz800({}, "2026-10-15"), false);
  assert.equal(listsAz800(undefined, undefined), false);
  assert.equal(listsAz800({ "AZ-800": "2026-12-01" }, "2026-10-15"), false);
  // the sidebar keeps the badge: only the landing list expires
  assert.deepEqual(
    visibleExamStatuses("2027-06-01", SAMPLE).azure["AZ-800"],
    RETIRED,
  );
  assert.equal(listsAz800(dates, "2027-06-01"), false);
});

test("the landing list keeps the order its statuses are written in: by area, then by exam", () => {
  const list = recentExamStatuses(
    { "AZ-800": "2026-09-30" },
    "2026-10-15",
    SAMPLE,
  );
  assert.deepEqual(Object.keys(list), Object.keys(SAMPLE));
  const shown = (area) => Object.keys(list[area]);
  // nothing is capped or reordered: every exam that is not expired or an
  // unlisted RETIRED one is there
  assert.deepEqual(shown("azure"), [
    "AI-300",
    "AI-500",
    "AZ-400",
    "AZ-401",
    "AZ-800",
    "AZ-802",
    "DP-800",
    "DP-1000",
  ]);
  // MS-102 is RETIRED and has no date in this tracker copy, so the landing
  // list leaves it out
  assert.deepEqual(shown("microsoft365"), []);
});

/** The retirement dates of retiring-exams.json by exam code, as the landing page reads them. */
function trackedRetirementDates() {
  const tracker = JSON.parse(
    readFileSync(
      join(root, "src", "data_files", "retiring-exams.json"),
      "utf8",
    ),
  );
  return Object.fromEntries(
    tracker.exams.map((exam) => [exam.code, exam.retirementDate]),
  );
}

test("both lists show the statuses of the data file, in its order, and leave out only what the rules leave out", () => {
  const dates = trackedRetirementDates();
  for (const days of [0, 45, 90, 400]) {
    const day = new Date(Date.now() + days * 86_400_000);
    const visible = visibleExamStatuses(day);
    const recent = recentExamStatuses(dates, day);
    assert.deepEqual(Object.keys(visible), Object.keys(examStatuses));
    assert.deepEqual(Object.keys(recent), Object.keys(examStatuses));
    for (const [area, exams] of Object.entries(examStatuses)) {
      const kept = Object.keys(exams).filter((code) =>
        isExamStatusVisible(exams[code], day),
      );
      assert.deepEqual(Object.keys(visible[area]), kept, `${area} +${days}`);
      const listed = Object.keys(recent[area]);
      assert.deepEqual(
        listed,
        kept.filter(
          (code) => exams[code].text !== "RETIRED" || listed.includes(code),
        ),
        `${area} +${days}: only a RETIRED exam may be missing on the landing page`,
      );
    }
  }
});

test("every RETIRED badge of the data file has a tracker entry with a retirement date that has passed", () => {
  const dates = trackedRetirementDates();
  const today = new Date().toISOString().slice(0, 10);
  const retired = Object.entries(examStatuses).flatMap(([area, exams]) =>
    Object.entries(exams)
      .filter(([, status]) => status.text === "RETIRED")
      .map(([code]) => ({ area, code })),
  );
  for (const { code } of retired) {
    assert.match(
      dates[code] ?? "",
      /^\d{4}-\d{2}-\d{2}$/,
      `${code}: RETIRED but retiring-exams.json has no retirementDate for it (the landing list would never show it)`,
    );
    assert.ok(
      dates[code] < today,
      `${code}: RETIRED, but its retirement date ${dates[code]} has not passed`,
    );
  }
  // and the landing page reads those dates from the tracker
  const landing = readFileSync(
    join(
      root,
      "src",
      "components",
      "sections",
      "landing",
      "QuickLinksCenter.astro",
    ),
    "utf8",
  );
  assert.match(landing, /from "@data\/retiring-exams\.json"/);
  assert.match(landing, /exam\.retirementDate/);
});

test("a potential exam is one that carries the POTENTIAL badge, and the landing page says that it is not confirmed", () => {
  const potential = Object.values(examStatuses).flatMap((exams) =>
    Object.keys(exams).filter((code) => exams[code].text === "POTENTIAL"),
  );
  for (const code of potential) assert.equal(isPotentialExam(code), true, code);
  // another status, no status, no such exam
  for (const code of ["AZ-401", "AZ-104", "XX-999", "", undefined]) {
    assert.equal(isPotentialExam(code), false, String(code));
  }
  const landing = readFileSync(
    join(root, "src/components/sections/landing/QuickLinksCenter.astro"),
    "utf8",
  );
  assert.match(
    landing,
    /status === "POTENTIAL"[\s\S]{0,80}Not confirmed by Microsoft/,
  );
});

test("the sidebar lists a page under a four-digit code, the code of a potential exam", () => {
  const sidebar = readFileSync(
    join(root, "src", "data_files", "docs-sidebar.ts"),
    "utf8",
  );
  const pattern =
    /\.filter\(\(code\) => \/(\^\[A-Z\]\S+)\/\.test\(code\)\)/.exec(
      sidebar,
    )?.[1];
  assert.ok(pattern, "the code filter of buildExamItems was not found");
  const listed = new RegExp(pattern);
  for (const code of ["DP-1000", "AZ-104"]) assert.match(code, listed);
  for (const code of ["AZ-10", "AZ-10400", "index"]) {
    assert.doesNotMatch(code, listed);
  }
});

test("every exam that carries a status has its page, so the landing list and sidebar never link a deleted exam", () => {
  for (const [area, exams] of Object.entries(examStatuses)) {
    for (const code of Object.keys(exams)) {
      const live = join(root, "src", "content", "docs", area, `${code}.mdx`);
      const archived = join(
        root,
        "src",
        "content",
        "archive",
        area,
        `${code}.mdx`,
      );
      assert.ok(
        existsSync(live) || existsSync(archived),
        `${area}/${code}: ${live} does not exist (and neither does the archived copy)`,
      );
    }
  }
});
