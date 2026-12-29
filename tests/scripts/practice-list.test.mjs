import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  asnAddress,
  compareWithList,
  evaluatePracticeList,
  hubAddress,
  parsePracticeList,
  practiceKey,
} from "../../scripts/lib/practice-list.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const listPage = readFileSync(
  join(root, "tests/fixtures/learn-content-watch/practice-list.html"),
  "utf8",
);
const ASN = "https://aiskillsnavigator.microsoft.com/credentials/cert-";
const learn = (id, route = "exams/az-104") =>
  `https://learn.microsoft.com/credentials/certifications/${route}/practice/assessment?assessment-type=practice&assessmentId=${id}&WT.mc_id=studentamb_165290`;
const card = (href, note = "") => ({
  title: `Microsoft Learn Practice Assessment${note}`,
  href,
});

test("Microsoft's list is read by exam code, in the form the hub writes the addresses", () => {
  const listed = parsePracticeList(listPage);
  assert.deepEqual(
    [...listed.keys()],
    ["AB-100", "AZ-104", "GH-100", "GH-300", "GH-900", "SC-900"],
    "the link to the FAQ is no assessment",
  );
  assert.deepEqual(listed.get("AZ-104"), [
    `${ASN}43cb319ee6436b163afb130cedc008b5af26d82c4921b4bab5b265d83bc33907`,
  ]);
  assert.deepEqual(listed.get("GH-100"), [
    "https://learn.microsoft.com/credentials/certifications/github-administration/practice/assessment?assessment-type=practice&assessmentId=1841205577&practice-assessment-type=certification&WT.mc_id=studentamb_165290",
  ]);
  assert.equal(parsePracticeList("<html></html>").size, 0);
  assert.equal(
    parsePracticeList(`<a href="${ASN}a">Read about AZ-104</a>`).size,
    0,
    "only a link that starts with the code is an entry",
  );
});

test("two links to the same assessment are the same, whatever else is in the address", () => {
  assert.equal(
    practiceKey(`${ASN}a`),
    practiceKey(
      "https://aiskillsnavigator.microsoft.com/en-us/credentials/cert-a/?search=x#top",
    ),
  );
  assert.notEqual(practiceKey(`${ASN}a`), practiceKey(`${ASN}b`));
  assert.equal(
    practiceKey(learn(954809103, "github-foundations")),
    practiceKey(learn(954809103, "github-advanced-security")),
    "the list has GH-900's id on the page of another certification",
  );
  assert.notEqual(practiceKey(learn(21)), practiceKey(learn(210)));
  for (const other of [
    "https://learn.microsoft.com/credentials/certifications/exams/az-104/",
    "https://learn.microsoft.com/a/practice/assessment?assessmentId=x",
    "https://example.com/a/practice/assessment?assessmentId=21",
    "http://aiskillsnavigator.microsoft.com/credentials/cert-a",
    "not a url",
    undefined,
  ]) {
    assert.equal(practiceKey(other), null, String(other));
    assert.equal(hubAddress(other), null, String(other));
  }
  assert.equal(asnAddress(`${ASN}a/?x=1`), `${ASN}a`);
});

test("a page differs from the list by what it lacks and by what the list lacks; a legacy card is fine", () => {
  const [now, old] = [`${ASN}now`, `${ASN}old`];
  const same = [
    card(`${now}?search=AZ`, " (AI Skills Navigator)"),
    card(learn(21), " (Legacy)"),
  ];
  assert.equal(compareWithList(same, [now]), null);
  assert.equal(compareWithList([], []), null, "neither has one");
  assert.deepEqual(compareWithList([], [now]), { missing: [now], extra: [] });
  assert.deepEqual(
    compareWithList([card(old, " (AI Skills Navigator)")], [now]),
    { missing: [now], extra: [old] },
    "a replaced address",
  );
  assert.deepEqual(
    compareWithList([card(learn(21))], [now]),
    { missing: [now], extra: [learn(21)] },
    "the older version is not marked as legacy (GH-300 until 2026-12-29)",
  );
  assert.deepEqual(compareWithList(same, []), {
    missing: [],
    extra: [now],
  });
});

/** One evaluation of AZ-104 whose page links `cards` while the list has `listed`. */
const day = (today, previous, cards, listed, extra = {}) =>
  evaluatePracticeList({
    previous,
    listed: listed && new Map([["AZ-104", listed]]),
    pages: [{ code: "AZ-104", practiceCards: cards }],
    today,
    ...extra,
  });

test("an address the page lacks is reported at once and once; when the page has it nothing is remembered", () => {
  const first = day("2026-12-29", undefined, [card(learn(21))], [`${ASN}a`]);
  assert.deepEqual(first.alerts, [
    { code: "AZ-104", missing: [`${ASN}a`], extra: [learn(21)] },
  ]);
  assert.equal(first.state.findings[0].reported, "2026-12-29");
  const next = day("2026-12-30", first.state, [card(learn(21))], [`${ASN}a`]);
  assert.deepEqual(next.alerts, []);
  assert.equal(next.state.findings[0].since, "2026-12-29");
  const other = day("2026-12-31", next.state, [card(learn(21))], [`${ASN}b`]);
  assert.deepEqual(other.alerts[0].missing, [`${ASN}b`], "a new address again");
  const fixed = day(
    "2027-01-01",
    other.state,
    [card(`${ASN}b`), card(learn(21), " (Legacy)")],
    [`${ASN}b`],
  );
  assert.deepEqual(fixed, { state: null, alerts: [], unreadable: null });
});

test("an exam that vanished from the list is reported when it is still gone on a later day", () => {
  const cards = [card(`${ASN}a`)];
  const first = day("2026-12-29", undefined, cards, []);
  assert.deepEqual(first.alerts, [], "the list is edited by hand");
  assert.equal(first.state.findings[0].reported, undefined);
  assert.deepEqual(day("2026-12-29", first.state, cards, []).alerts, []);
  assert.equal(day("2026-12-30", first.state, cards, [`${ASN}a`]).state, null);
  const second = day("2026-12-30", first.state, cards, []);
  assert.deepEqual(second.alerts, [
    { code: "AZ-104", missing: [], extra: [`${ASN}a`] },
  ]);
  assert.deepEqual(day("2026-12-31", second.state, cards, []).alerts, []);
});

test("an assessment that the exam's own Learn page already announced is not announced a second time", () => {
  const known = new Map([["AZ-104", `${ASN}a`]]);
  const told = day("2026-12-29", undefined, [], [`${ASN}a`], { known });
  assert.deepEqual(told.alerts, []);
  assert.equal(told.state.findings[0].reported, "2026-12-29");
  const differs = day("2026-12-29", undefined, [], [`${ASN}b`], { known });
  assert.equal(differs.alerts.length, 1, "the two do not agree");
});

test("a list that cannot be read changes nothing, and is reported once after some days", () => {
  const open = day("2026-12-29", undefined, [card(learn(21))], [`${ASN}a`]);
  const failed = (today, previous) =>
    day(today, previous, [], null, { reason: "status 503", failureDays: 3 });
  const one = failed("2026-12-30", open.state);
  assert.deepEqual(one.state.findings, open.state.findings);
  assert.equal(one.state.failedSince, "2026-12-30");
  assert.equal(one.unreadable, null);
  assert.equal(failed("2026-12-31", one.state).unreadable, null);
  const three = failed("2027-01-01", one.state);
  assert.deepEqual(three.unreadable, { days: 3, reason: "status 503" });
  assert.equal(failed("2027-01-02", three.state).unreadable, null, "once");
  const back = day("2027-01-03", three.state, [card(learn(21))], [`${ASN}a`]);
  assert.deepEqual(back.alerts, [], "what was reported stays reported");
  assert.deepEqual(Object.keys(back.state), ["findings"]);
});
