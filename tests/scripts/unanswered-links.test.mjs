// Links that never give the external link check a clear answer (scripts/lib/unanswered-links.mjs): counted in days, listed
// on the tenth, left alone for half a year once a person has opened them. Fully offline: an in-memory `gh`.
import assert from "node:assert/strict";
import test from "node:test";
import {
  OPEN_AGAIN_DAYS,
  UNANSWERED_DAYS,
  UNANSWERED_ISSUE_TITLE,
  advanceUnanswered,
  buildUnansweredBody,
  dueLinks,
  keepUnansweredIssue,
} from "../../scripts/lib/unanswered-links.mjs";
import { fakeIssues } from "./helpers/issues.mjs";

const A = "https://a.example/course";
const B = "https://b.example/post";
const silent = (...urls) =>
  new Map(
    urls.map((url) => [url, { url, kind: "warning", reason: "403 Forbidden" }]),
  );

/** The check of one day after another, with the records and the issues it leaves behind. */
function world() {
  const github = fakeIssues();
  let records = {};
  return {
    ...github,
    get records() {
      return records;
    },
    day(today, ...urls) {
      const result = keepUnansweredIssue({
        gh: github.gh,
        enabled: true,
        label: "broken-link",
        look: { color: "d93f0b", description: "x" },
        records: advanceUnanswered(records, silent(...urls), today),
        today,
        placesOf: () => ["src/a.mdx"],
      });
      records = result.records;
      return result.note;
    },
  };
}

test("a link is due on its tenth day without a clear answer, and one clear answer starts the count again", () => {
  assert.equal(UNANSWERED_DAYS, 10);
  let records = advanceUnanswered({}, silent(A, B), "2027-01-01");
  assert.deepEqual(records[A], {
    firstSeen: "2027-01-01",
    reason: "403 Forbidden",
  });
  // the first day and reason stay, so that nothing changes in the tracker from day to day
  const other = new Map([
    [A, { url: A, kind: "warning", reason: "timed out" }],
  ]);
  assert.deepEqual(advanceUnanswered(records, other, "2027-01-02"), {
    [A]: records[A],
  });
  assert.deepEqual(dueLinks(records, "2027-01-09"), []);
  assert.deepEqual(
    dueLinks(records, "2027-01-10").map(({ url }) => url),
    [A, B],
  );
  // B answered on the 5th, and a dead link is a clear answer too
  const dead = [B, { url: B, kind: "broken", reason: "404 Not Found" }];
  for (const results of [silent(A), new Map([...silent(A), dead])]) {
    const next = advanceUnanswered(records, results, "2027-01-05");
    assert.deepEqual(Object.keys(next), [A]);
  }
  records = advanceUnanswered(
    advanceUnanswered(records, silent(A), "2027-01-05"),
    silent(A, B),
    "2027-01-06",
  );
  assert.deepEqual(
    dueLinks(records, "2027-01-10").map(({ url }) => url),
    [A],
  );
});

test("one issue lists the links: created once, rewritten when the list changes, closed when it is empty", () => {
  const { day, issues } = world();
  day("2027-01-01", A, B);
  assert.equal(day("2027-01-09", A, B), "no issue is open");
  assert.equal(day("2027-01-10", A, B), "created the issue");
  assert.equal(issues[0].title, UNANSWERED_ISSUE_TITLE);
  assert.equal(day("2027-01-11", A, B), "the issue says so already");
  assert.equal(day("2027-01-12", A), "rewrote the issue");
  assert.ok(!issues[0].body.includes(B));
  assert.equal(issues[0].comments.length, 1);
  assert.equal(day("2027-01-13"), "closed the issue");
});

test("a person who closes the issue has opened its links: they are left alone for half a year, a new one is not", () => {
  assert.equal(OPEN_AGAIN_DAYS, 180);
  const checks = world();
  checks.day("2027-01-01", A);
  checks.day("2027-01-05", A, B);
  assert.equal(checks.day("2027-01-10", A, B), "created the issue");
  checks.closeByHand("2027-01-11");
  assert.equal(checks.day("2027-01-12", A, B), "no issue is open");
  assert.equal(checks.records[A].opened, "2027-01-11");
  assert.equal(checks.records[B].opened, undefined, "it was not listed yet");
  // B is due two days later and gets an issue of its own
  assert.equal(checks.day("2027-01-14", A, B), "created the issue");
  assert.ok(checks.issues[1].body.includes(B));
  assert.ok(!checks.issues[1].body.includes(A));
  checks.closeByHand("2027-01-14");
  checks.day("2027-01-15", A, B);
  // an answer in between does not bring A back earlier
  checks.day("2027-03-01", B);
  assert.equal(checks.day("2027-07-09", A, B), "no issue is open");
  assert.equal(checks.day("2027-07-10", A, B), "created the issue");
  assert.match(
    checks.issues[2].body,
    /2027-01-01, opened by hand on 2027-01-11/,
  );
  assert.ok(!checks.issues[2].body.includes(B), "three days later");
  // the half year is over and the link answers: nothing to remember any more
  assert.deepEqual(
    advanceUnanswered(checks.records, silent(), "2027-07-10")[A],
    undefined,
  );
});

test("an issue that the check closed itself is no visit by a person", () => {
  const checks = world();
  checks.day("2027-01-01", A);
  checks.day("2027-01-10", A);
  assert.equal(checks.day("2027-01-11"), "closed the issue");
  checks.issues[0].closedAt = "2027-01-11T07:10:00Z";
  checks.day("2027-01-12", A);
  assert.equal(checks.records[A].opened, undefined);
});

test("a GitHub that does not answer fails the run only while a link is waiting to be listed", () => {
  const down = (records) =>
    keepUnansweredIssue({
      gh: () => {
        throw new Error("HTTP 502");
      },
      enabled: true,
      label: "broken-link",
      records,
      today: "2027-01-10",
      placesOf: () => [],
    });
  const since = (firstSeen) => ({ [A]: { firstSeen, reason: "timed out" } });
  assert.match(down(since("2027-01-02")).note, /not closed.*HTTP 502/);
  assert.throws(() => down(since("2027-01-01")), /HTTP 502/);
});

test("the text names the files of a link, encodes what would break the table, and is cut for a long list", () => {
  const odd = "https://a.example/x|y?q=`z`";
  const link = { url: odd, reason: "timed out", firstSeen: "2027-01-01" };
  const places = ["src/a.mdx", "src/b.mdx", "src/c.mdx", "src/d.mdx"];
  const body = buildUnansweredBody([link], () => places);
  assert.ok(
    body.includes(
      "| <https://a.example/x%7Cy?q=%60z%60> | timed out | 2027-01-01 | `src/a.mdx`, `src/b.mdx`, `src/c.mdx` and 1 more |",
    ),
    body,
  );
  assert.match(body, /close this issue/);
  const many = Array.from({ length: 200 }, (_, i) => ({
    ...link,
    url: `${A}/${i}`,
  }));
  const long = buildUnansweredBody(many, () => places);
  assert.match(long, /And 120 more\./);
  assert.ok(long.length < 60_000);
});
