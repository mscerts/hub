// Tests of the daily check for sentences whose date has passed (docs/monitors/passed-dates.md). Fully offline: small
// pages and an in-memory `gh`.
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
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ISSUE_LABEL,
  ISSUE_TITLE,
  lastDayOf,
  main,
  passedSentences,
  readPages,
  reportOf,
} from "../../scripts/passed-dates.mjs";
import { fakeIssues } from "./helpers/issues.mjs";

const temp = mkdtempSync(join(tmpdir(), "passed-dates-"));
after(() => rmSync(temp, { recursive: true, force: true }));
let made = 0;

/** A folder of pages: { "azure/AZ-1.mdx": "text" }. */
function world(files) {
  const root = join(temp, String(++made));
  const docs = join(root, "docs");
  const write = (name, text) => {
    mkdirSync(dirname(join(docs, name)), { recursive: true });
    writeFileSync(join(docs, name), text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  const { gh, issues, calls } = fakeIssues();
  const run = async (env = {}, args = []) => {
    const lines = [];
    const code = await main(
      {
        DOCS_DIR: docs,
        MIN_PAGES: "1",
        TODAY: "2027-02-02",
        CREATE_ISSUES: "1",
        ERROR_FILE: join(root, "error.md"),
        GITHUB_OUTPUT: join(root, "output"),
        ...env,
      },
      { gh, args, log: (line) => lines.push(line) },
    );
    return { code, out: lines.join("\n") };
  };
  return { root, docs, write, issues, calls, run };
}

const found = (text, today = "2027-06-01") =>
  passedSentences(text, today).map(({ date }) => date);

test("a sentence counts from the day after the one it names", () => {
  const text = "AB-330 replaces MB-330, which retires on February 1, 2027.";
  assert.deepEqual(found(text, "2027-02-01"), []);
  assert.deepEqual(passedSentences(text, "2027-02-02"), [
    { sentence: text, date: "2027-02-01" },
  ]);
  // a month counts until its last day, a range until its end
  assert.equal(lastDayOf("February 2028"), "2028-02-29");
  assert.equal(lastDayOf("December 3, 2026"), "2026-12-03");
  const range = "It runs from January 4, 2027 to January 18, 2027.";
  assert.deepEqual(found(range, "2027-01-18"), []);
  assert.deepEqual(found(range, "2027-01-19"), ["2027-01-18"]);
});

test("the word nearest before the date decides whether a sentence looks ahead", () => {
  for (const text of [
    "The course will be available on December 11, 2026.",
    "The exam will be released in January 2027.",
    "The lab is going to be removed on January 5, 2027.",
    "The exam is expected to be updated in March 2027.",
    "Microsoft expects general availability in January 2027.",
    "It asked in December for input in a survey, which is open until January 12, 2027.",
    "The last day of the survey is January 12, 2027.",
    "You can take PL-400 until January 31, 2027.",
    "The new skills take effect on January 11, 2027.",
    "The exam changes on January 11, 2027.",
    "DevOps Engineer Expert (retires February 1, 2027)",
    "Fundamentals (retired March 31, 2026; eligible for points through March 31, 2027)",
    "On February 1, 2027 the exam will retire.",
    "Until January 31, 2027, you can request a voucher.",
  ])
    assert.equal(found(text).length, 1, text);

  for (const text of [
    "The exam retired on February 1, 2027.",
    "The course was due on December 11, 2026.",
    "The survey was open until January 12, 2027.",
    "The exam had been updated in March 2027.",
    "Voucher requests closed on December 10, 2026.",
    "The exam page answered with an error (checked December 12, 2026).",
    "These are the prices on Microsoft Learn on December 25, 2026.",
    "The path covers the changes of January 11, 2027.",
    "On January 11, 2027 the exam got new skills.",
    "What will change? The exam retired on February 1, 2027.",
    "The course will be available soon.",
  ])
    assert.deepEqual(found(text), [], text);
});

test("the text is read as a visitor sees it", () => {
  const page = [
    '<LinkCard title="Course" href="https://example.com" description="Learn it. The course will be available on December 11, 2026."/>',
    "- [DevOps Engineer Expert](/certs/azure/az-400/) *(retires **February 1, 2027**)*",
    ":::note",
    "This exam replaces MB-330, which retires",
    "on February 1, 2027.",
    ":::",
    "{/* The lab opens on January 5, 2027. */}",
    "<!-- The lab opens on January 6, 2027. -->",
  ].join("\n");
  assert.deepEqual(
    passedSentences(page, "2027-06-01").map((f) => f.sentence),
    [
      "The course will be available on December 11, 2026.",
      "DevOps Engineer Expert (retires February 1, 2027)",
      "This exam replaces MB-330, which retires on February 1, 2027.",
    ],
  );
});

test("records, drafts, courses, beta notes and the last day of an offer are left out", () => {
  const late = "It opens on January 5, 2027.";
  const front = (lines) => `---\ntitle: x\n${lines}---\n`;
  const { docs } = world({
    "azure/AZ-1.mdx": late,
    "azure/AZ-2.mdx": `:::note\nThe beta period began on October 14, 2026. It is expected to leave beta in January 2027.\n:::\n${late}`,
    "courses/az-1.mdx": late,
    "labs/template.mdx": `${front("draft: true\n")}${late}`,
    "vouchers/paused.mdx": `${front("")}${late}`,
    "vouchers/live.mdx": `${front('voucherCategory: "50%"\nvoucherEnds: 2027-01-31\n')}Request it by January 31, 2027. You can request it until January 31, 2027. ${late}`,
    "notes.md": late,
  });
  const { pages, passed } = readPages(docs, "2027-06-01");
  assert.equal(pages, 6);
  assert.deepEqual(
    passed.map(({ page, date }) => [page, date]),
    [
      ["azure/AZ-1.mdx", "2027-01-05"],
      ["azure/AZ-2.mdx", "2027-01-05"],
      ["vouchers/live.mdx", "2027-01-05"],
    ],
  );
});

test("the report links the page, and text of a page stays text", () => {
  const body = reportOf([
    {
      page: "azure/AZ-401.mdx",
      date: "2027-02-01",
      sentence: `Retires | <b> @someone ${"x".repeat(400)}`,
    },
  ]);
  assert.match(body, /^A sentence on the site still announces something/);
  assert.match(
    body,
    /\| \[azure\/AZ-401\.mdx\]\(https:\/\/github\.com\/mscerts\/hub\/blob\/main\/src\/content\/docs\/azure\/AZ-401\.mdx\) \| 2027-02-01 \| Retires &#124; &#60;b&#62; &#64;someone x+… \|/,
  );
  assert.equal(reportOf([]), "");
});

test("one issue: created, left alone, rewritten when the list changes, closed when it is empty", async () => {
  const w = world({ "azure/AZ-1.mdx": "It retires on February 1, 2027." });
  assert.match((await w.run({ TODAY: "2027-02-01" })).out, /no issue is open/);
  assert.match((await w.run()).out, /created the issue/);
  assert.equal(w.issues[0].title, ISSUE_TITLE);
  assert.equal(w.issues[0].label, ISSUE_LABEL);
  assert.match((await w.run({ TODAY: "2027-02-03" })).out, /says so already/);
  assert.deepEqual(w.issues[0].comments, []);

  w.write("azure/AZ-2.mdx", "It opens on February 3, 2027.");
  assert.match((await w.run({ TODAY: "2027-02-04" })).out, /rewrote the issue/);
  assert.match(w.issues[0].body, /2 sentences on the site/);
  assert.match(w.issues[0].comments[0], /2027-02-04: it has 2 sentences now/);

  w.write("azure/AZ-1.mdx", "It retired on February 1, 2027.");
  w.write("azure/AZ-2.mdx", "It opened on February 3, 2027.");
  assert.match((await w.run({ TODAY: "2027-02-05" })).out, /closed the issue/);
  assert.equal(w.issues.length, 1);
  assert.equal(w.issues[0].state, "closed");
  assert.match(
    readFileSync(join(w.root, "output"), "utf8"),
    /check_failed=false/,
  );
  assert.ok(!existsSync(join(w.root, "error.md")));
});

test("a run by hand prints the list for the day it is given and touches no issue", async () => {
  const w = world({ "azure/AZ-1.mdx": "It retires on February 1, 2027." });
  for (const env of [{ DRY_RUN: "1" }, { CREATE_ISSUES: "" }]) {
    const { code, out } = await w.run({ ...env, TODAY: "" }, ["2027-02-02"]);
    assert.equal(code, 0);
    assert.match(out, /1 pages, 1 sentence whose day was before 2027-02-02/);
    assert.match(out, /azure\/AZ-1\.mdx \| 2027-02-01 \| It retires on/);
  }
  assert.deepEqual(w.calls, []);
});

test("a wrong day or a folder without the pages stops the run and leaves the issue alone", async () => {
  const w = world({ "azure/AZ-1.mdx": "It retires on February 1, 2027." });
  assert.equal((await w.run({}, ["tomorrow"])).code, 1);
  const few = await w.run({ MIN_PAGES: "2" });
  assert.equal(few.code, 1);
  assert.match(
    readFileSync(join(w.root, "error.md"), "utf8"),
    /found 1 pages, expected at least 2/,
  );
  assert.match(
    readFileSync(join(w.root, "output"), "utf8"),
    /check_failed=true/,
  );
  assert.deepEqual(w.calls, []);
});

test("the pages of this repository can be read", () => {
  const dir = fileURLToPath(new URL("../../src/content/docs", import.meta.url));
  const { pages, passed } = readPages(dir, "2020-01-01");
  assert.ok(pages > 150, `${pages} pages`);
  assert.deepEqual(passed, []);
});
