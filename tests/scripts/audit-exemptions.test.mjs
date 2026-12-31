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
import { join, resolve } from "node:path";
import test from "node:test";
import { computeMissingResources } from "../../scripts/audit-missing-resources.mjs";
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import {
  EXEMPT,
  hasGithubLabsTab,
  isExempt,
} from "../../scripts/lib/audit-exemptions.mjs";

const root = resolve(import.meta.dirname, "../..");
// LF whatever the checkout did to the files (core.autocrlf on Windows).
const lf = (text) => text.replace(/\r\n/g, "\n");
const stripComments = (text) =>
  text.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/<!--[\s\S]*?-->/g, "");

const missing = JSON.parse(
  readFileSync(
    join(root, "src", "data_files", "missing-resources.json"),
    "utf8",
  ),
);

function examPage(code) {
  for (const area of EXAM_AREAS) {
    const file = join(root, "src", "content", "docs", area, `${code}.mdx`);
    if (existsSync(file)) return { area, file };
  }
  return null;
}

test("every exemption names a resource type of the audit, an exam with a page and a reason", () => {
  assert.ok(Object.keys(EXEMPT).length > 0);
  for (const [key, exams] of Object.entries(EXEMPT)) {
    assert.ok(key in missing, `${key} is not a resource type of the audit`);
    for (const [code, reason] of Object.entries(exams)) {
      assert.match(code, /^[A-Z]{2,3}-\d{3}$/, `${key}: ${code}`);
      assert.ok(examPage(code), `${key}: ${code} has no exam page`);
      assert.ok(
        typeof reason === "string" && reason.length >= 30,
        `${key}: ${code} needs its reason`,
      );
    }
  }
});

test("the committed audit lists no exempt exam, so a new exemption needs the audit run again", () => {
  for (const [key, exams] of Object.entries(EXEMPT)) {
    for (const code of Object.keys(exams)) {
      assert.ok(
        !missing[key].includes(code),
        `${code} is exempt for "${key}" but still in src/data_files/missing-resources.json: run node scripts/audit-missing-resources.mjs and commit the result`,
      );
    }
  }
});

test("an exemption stays true: the exempt exam still lacks the resource", () => {
  for (const code of Object.keys(EXEMPT["GitHub Labs"])) {
    const { area } = examPage(code);
    const lab = join(
      root,
      "src",
      "content",
      "docs",
      "labs",
      area,
      `${code.toLowerCase()}.mdx`,
    );
    if (!existsSync(lab)) continue; // no lab page, so no GitHub tab
    assert.equal(
      hasGithubLabsTab(stripComments(lf(readFileSync(lab, "utf8"))), code),
      false,
      `${code} now has a Microsoft GitHub tab with labs: remove its exemption from scripts/lib/audit-exemptions.mjs`,
    );
  }
});

test("an Exam Labs exemption stays true: the exempt exam still has no lab card or lab page", () => {
  for (const code of Object.keys(EXEMPT["Exam Labs"] ?? {})) {
    const { area, file } = examPage(code);
    const titles = [
      ...stripComments(lf(readFileSync(file, "utf8"))).matchAll(
        /<LinkCard\s+title="([^"]*)"/g,
      ),
    ].map((match) => match[1]);
    assert.ok(
      !titles.some((title) =>
        /^(Exam Labs|Labs and Case Studies)$/.test(title),
      ),
      `${code} now has an Exam Labs card: remove its exemption from scripts/lib/audit-exemptions.mjs`,
    );
    assert.equal(
      existsSync(
        join(
          root,
          "src",
          "content",
          "docs",
          "labs",
          area,
          `${code.toLowerCase()}.mdx`,
        ),
      ),
      false,
      `${code} now has a lab page: remove its exemption from scripts/lib/audit-exemptions.mjs`,
    );
  }
});

test("an ESI exemption stays true: the exempt exam still has no ESI card of its own", () => {
  for (const code of Object.keys(EXEMPT["Microsoft ESI"] ?? {})) {
    const { file } = examPage(code);
    const titles = [
      ...stripComments(lf(readFileSync(file, "utf8"))).matchAll(
        /<LinkCard\s+title="([^"]*)"/g,
      ),
    ].map((match) => match[1].replace(/[​-‏﻿]/g, ""));
    assert.ok(
      !titles.some((title) =>
        /^Microsoft Enterprise Skills Initiative\b/i.test(title),
      ),
      `${code} now has an ESI card: remove its exemption from scripts/lib/audit-exemptions.mjs`,
    );
  }
});

test("the GitHub Labs tab counts only when it is active and holds a card", () => {
  const tab = (inner) =>
    `<Tabs><TabItem label="Microsoft GitHub">${inner}</TabItem></Tabs>`;
  assert.equal(
    hasGithubLabsTab(
      tab('<CardGrid><LinkCard title="Lab" href="x" /></CardGrid>'),
    ),
    true,
  );
  assert.equal(hasGithubLabsTab(tab("<CardGrid></CardGrid>")), false);
  assert.equal(hasGithubLabsTab(tab("")), false);
  assert.equal(hasGithubLabsTab("<Tabs></Tabs>"), false);
  assert.equal(hasGithubLabsTab(""), false);
  // a commented-out tab is gone once the comments are stripped, as the audit does
  assert.equal(
    hasGithubLabsTab(
      stripComments(`{/* ${tab('<LinkCard title="Lab" href="x" />')} */}`),
    ),
    false,
  );
});

test("a GitHub lab kept from the predecessor exam (titled with its code) is not the exam's own lab", () => {
  const tab = (inner) =>
    `<Tabs><TabItem label="Microsoft GitHub"><CardGrid>${inner}</CardGrid></TabItem></Tabs>`;
  const kept = '<LinkCard title="MB-330: Case Study 1" href="x" />';
  const own = '<LinkCard title="Case Study 1" href="x" />';
  assert.equal(hasGithubLabsTab(tab(kept), "AB-330"), false);
  assert.equal(hasGithubLabsTab(tab(kept + own), "AB-330"), true);
  assert.equal(hasGithubLabsTab(tab(kept), "MB-330"), true);
  assert.equal(
    hasGithubLabsTab(
      tab('<LinkCard title="AB-330: Case Study 1" href="x" />'),
      "AB-330",
    ),
    true,
  );
  assert.equal(
    hasGithubLabsTab(tab(kept)),
    true,
    "without a code every card counts",
  );
});

test("isExempt answers for the resource type and the code, and only for those", () => {
  assert.equal(isExempt("GitHub Labs", "DP-750"), true);
  assert.equal(isExempt("GitHub Labs", "AZ-700"), true);
  assert.equal(isExempt("GitHub Labs", "SC-900"), false);
  assert.equal(isExempt("Udemy", "DP-750"), false);
  assert.equal(isExempt("No Such Type", "DP-750"), false);
  assert.equal(isExempt("GitHub Labs", "toString"), false);
});

test("the runbook of the audit says where the exemptions are", () => {
  const runbook = readFileSync(
    join(root, "docs", "missing-resources.md"),
    "utf8",
  );
  assert.ok(runbook.includes("scripts/lib/audit-exemptions.mjs"));
});

test("an exam whose Tests tab lacks a MeasureUp product of the generated card is listed", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "audit-measureup-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const dir = join(repo, "src", "content", "docs", "azure");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(repo, "src", "data_files"), { recursive: true });
  const product = (examCode, type, name) => ({
    examCode,
    type,
    name: `${name} ${examCode}: Test Exam`,
    url: `https://www.measureup.com/${examCode.toLowerCase()}-${type}.html`,
  });
  const codes = ["AZ-101", "AZ-102", "AZ-103", "AZ-105"];
  const products = codes.flatMap((code) => [
    product(code, "assessment", "Assessment"),
    product(code, "practice-test", "Microsoft Practice Test"),
  ]);
  writeFileSync(
    join(repo, "src", "data_files", "measureup-products.json"),
    JSON.stringify({ products }),
  );
  const card = (title) => `<LinkCard title="${title}" href="x"/>`;
  const pair = `${card("MeasureUp Practice Tests")}${card("MeasureUp Assessment")}`;
  const page = (code, tests, paid = "") =>
    writeFileSync(
      join(dir, `${code}.mdx`),
      `---\ntitle: "${code}"\n---\n<Tabs>\n<TabItem label="Tests">\n${tests}\n</TabItem>\n<TabItem label="Paid">\n${paid}\n</TabItem>\n</Tabs>\n<MeasureUpCard />\n`,
    );
  page("AZ-101", pair);
  page("AZ-102", card("MeasureUp Assessment"));
  page("AZ-103", `{/* ${pair} */}`);
  page("AZ-104", "", ""); // MeasureUp has nothing for this exam
  page("AZ-105", `${card("AZ-101: MeasureUp Assessment")}`, pair);

  const { results } = computeMissingResources(repo);
  assert.deepEqual(results["MeasureUp in the Tests tab"], [
    "AZ-102",
    "AZ-103",
    "AZ-105",
  ]);
  // the generated card of the page counts for the other list, as before
  assert.deepEqual(results.MeasureUp, ["AZ-104"]);
});

test("committed src/data_files/missing-resources.json matches the current exam and lab pages", () => {
  const { results } = computeMissingResources(root);
  assert.deepEqual(
    results,
    missing,
    "src/data_files/missing-resources.json is out of date: run `node scripts/audit-missing-resources.mjs` and commit the regenerated file",
  );
});
