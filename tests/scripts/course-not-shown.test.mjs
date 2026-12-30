// The kinds of pages no course shows (scripts/lib/course-not-shown.mjs), and every place that asks for them. Offline.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { routePicks } from "../../scripts/lib/course-build.mjs";
import { eachPick, validateCourse } from "../../scripts/lib/course-format.mjs";
import { gateItem } from "../../scripts/lib/course-gates.mjs";
import { notShown } from "../../scripts/lib/course-not-shown.mjs";
import { titleReader } from "../../scripts/lib/course-titles.mjs";
import { exampleCourse, pick } from "./helpers/example-course.mjs";

const reasonOf = (path, title = "A page", kind = "docs") =>
  notShown({ kind, path, title })?.reason ?? null;

test("a FAQ page is known by its address or its title", () => {
  assert.equal(reasonOf("/azure/storage/files/storage-files-faq"), "faq");
  assert.equal(
    reasonOf("/azure/defender-for-cloud/faq-defender-for-servers"),
    "faq",
  );
  assert.equal(reasonOf("/dynamics365/sales/faqs-sales-research-agent"), "faq");
  assert.equal(
    reasonOf(
      "/azure/azure-resource-manager/templates/frequently-asked-questions",
      "Frequently asked questions about ARM templates",
    ),
    "faq",
  );
  assert.equal(
    reasonOf("/azure/virtual-machines/azure-vms-no-temp-disk", "FAQ - Sizes"),
    "faq",
  );
  for (const path of ["/azure/faqir", "/azure/dns/dns-overview"])
    assert.equal(reasonOf(path), null, path);
});

test("a page for one country or region is known by its folder; the global localization guides stay", () => {
  assert.equal(
    reasonOf("/dynamics365/finance/localizations/norway/no-00003-formats"),
    "localization",
  );
  assert.equal(
    reasonOf("/dynamics365/business-central/localfunctionality/austria/vat"),
    "localization",
  );
  assert.equal(
    reasonOf("/dynamics365/finance/localizations/global/tax-engine"),
    null,
  );
});

test("only documentation pages are FAQ or country pages, and a classic page is one of any kind", () => {
  const title = "Answer frequently asked questions with an agent";
  assert.equal(reasonOf("/training/modules/answer-faq", title, "module"), null);
  assert.equal(
    reasonOf("/training/modules/old", "Classic alerts", "module"),
    "classic",
  );
  assert.equal(notShown(), null);
});

test("the gates reject such a page and nobody is asked, whatever the judge said", () => {
  const gate = (path, title) =>
    gateItem(
      { key: "domain/group/task", text: "A task", group: "A group" },
      {
        target: { kind: "docs", path },
        title,
        source: "P1",
        signals: {},
        judge: {
          verdict: "core",
          why: "Covers the task.",
          quote: "words from the page",
          quoteVerified: true,
          quoteTermCoverage: 1,
          flags: [],
          confidence: "high",
        },
      },
      { today: "2026-12-30" },
    );
  const faq = gate("/azure/bastion/bastion-faq", "Azure Bastion FAQ");
  assert.equal(faq.decision, "reject");
  assert.equal(faq.via, "faq");
  assert.deepEqual(faq.reasons, ["a FAQ page: a course leaves it out"]);
  assert.equal(
    gate("/dynamics365/finance/localizations/france/fr-1", "Payments").via,
    "localization",
  );
  assert.equal(gate("/azure/bastion/overview", "Overview").decision, "accept");
});

test("the builder leaves out one that was accepted, and lists it with the reason", () => {
  const row = (path, title) => ({
    pick: {
      target: { kind: "docs", path },
      title,
      class: "core",
      source: "P1",
    },
    item: { judge: { confidence: "high" } },
  });
  const { accepted, notShown: left } = routePicks({
    accepted: new Map([
      ["d/g/t1", [row("/azure/dns/dns-faq", "FAQ"), row("/azure/dns/x", "X")]],
      ["d/g/t2", [row("/azure/dns/dns-faq", "FAQ")]],
    ]),
    taskKeys: ["d/g/t1", "d/g/t2"],
  });
  assert.deepEqual(
    accepted.get("d/g/t1").map((r) => r.pick.target.path),
    ["/azure/dns/x"],
  );
  assert.deepEqual(accepted.get("d/g/t2") ?? [], []);
  assert.deepEqual(left, [
    {
      path: "/azure/dns/dns-faq",
      title: "FAQ",
      reason: "faq",
      tasks: ["d/g/t1", "d/g/t2"],
    },
  ]);
});

test("a course file cannot hold one", () => {
  const { course, guide } = exampleCourse();
  const add = (path, title) =>
    course.domains[0].groups[0].tasks[0].picks.push(
      pick({
        target: { kind: "docs", path },
        title,
        source: "P2",
        via: "/training/modules/intro-to-github",
      }),
    );
  add("/azure/github/github-faq", "GitHub FAQ");
  add("/dynamics365/finance/localizations/sweden/imports", "Imports");
  const errors = validateCourse(course, { guide }).errors.join("|");
  assert.match(errors, /github-faq is a FAQ page; a course leaves it out/);
  assert.match(
    errors,
    /sweden\/imports is a page for one country or region; a course leaves it out/,
  );
});

test("a new title that makes a page a FAQ page is not taken over", () => {
  const titleNow = titleReader({
    docs: [
      {
        url: "https://learn.microsoft.com/azure/dns/dns-questions",
        title: "Frequently asked questions about DNS",
      },
    ],
  });
  assert.deepEqual(titleNow("/azure/dns/dns-questions", "Questions on DNS"), {
    title: "Frequently asked questions about DNS",
    held: "a FAQ page",
  });
});

test("no course of the hub shows one, the upcoming and the previous versions included", () => {
  const dir = fileURLToPath(
    new URL("../../src/data_files/courses/", import.meta.url),
  );
  const shown = [];
  for (const name of readdirSync(dir)) {
    const course = JSON.parse(readFileSync(join(dir, name), "utf8"));
    for (const { task, pick: p } of eachPick(course)) {
      const why = notShown({ ...p.target, title: p.title });
      if (why)
        shown.push(`${name}: ${p.target.path} (${why.what}) ${task.key}`);
    }
  }
  assert.deepEqual(shown, []);
});
