import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildPages, certificationOf } from "../scripts/bundle.ts";
import { examSearch, MAX_RESULTS } from "../src/search.ts";
import { examTools } from "../src/tools/exams.ts";
import type { DocPage } from "../src/types.ts";

const AREAS = new Set([
  "aibusiness",
  "azure",
  "dynamics",
  "github",
  "microsoft365",
  "office",
  "power",
  "security",
]);

const exam = (
  slug: string,
  examName: string,
  { description = "", certification = "", titles = [] as string[] } = {},
): DocPage => ({
  slug,
  title: `${slug.split("/")[1]?.toUpperCase()} Study Materials`,
  examName,
  ...(certification ? { certification } : {}),
  description,
  category: slug.split("/")[0] ?? "",
  body: titles.map((title) => `* [${title}](https://example.com/)`).join("\n"),
});

const codeOf = (doc: DocPage) => (doc.slug.split("/")[1] ?? "").toUpperCase();

describe("examSearch", () => {
  const docs = [
    exam("azure/az-104", "Microsoft Azure Administrator", {
      certification: "Microsoft Certified: Azure Administrator Associate",
      description: "Manage Azure identities, networking and storage.",
    }),
    exam("azure/az-700", "Designing and Implementing Microsoft Azure Networking Solutions", {
      certification: "Microsoft Certified: Azure Network Engineer Associate",
      titles: ["AZ-104: Labs worth repeating"],
    }),
    exam("azure/az-900", "Microsoft Azure Fundamentals"),
    exam("azure/ai-200", "Developing AI Cloud Solutions on Azure", {
      titles: ["AZ-204: MeasureUp Assessment", "Kubernetes for developers"],
    }),
    exam("microsoft365/ms-700", "Managing Microsoft Teams", {
      certification: "Microsoft 365 Certified: Teams Administrator Associate",
    }),
    exam("security/sc-300", "Microsoft Identity and Access Administrator", {
      description: "Identity governance and security in Microsoft Entra.",
    }),
    exam("security/sc-900", "Microsoft Security, Compliance, and Identity Fundamentals"),
  ];
  const search = examSearch(docs);
  const codes = (query: string) => search(query).map(codeOf);

  test("finds the words of a query wherever they stand and in any order", () => {
    assert.equal(codes("Teams administrator")[0], "MS-700");
    assert.equal(codes("network engineer azure")[0], "AZ-700");
    assert.deepEqual(codes("identity security").slice(0, 2), ["SC-900", "SC-300"]);
  });

  test("knows an exam code however it is written, and puts that exam alone first", () => {
    for (const query of ["AZ-104", "az104", "Az 104", "the AZ-104 exam", "AZ-104 security identity"])
      assert.deepEqual(codes(query), ["AZ-104"], query);
    assert.deepEqual(codes("difference between AZ-104 and AZ-900").sort(), ["AZ-104", "AZ-900"]);
  });

  test("the code of an exam without a page finds the exams that list its material", () => {
    assert.deepEqual(codes("AZ-204"), ["AI-200"]);
    assert.deepEqual(codes("AZ-999"), []);
  });

  test("a rare word finds its exam although only a resource has it", () => {
    assert.deepEqual(codes("kubernetes"), ["AI-200"]);
    assert.deepEqual(codes("k8s"), ["AI-200"]);
  });

  test("other forms of a word fit, numbers and short words only exactly", () => {
    assert.equal(codes("administering teams")[0], "MS-700");
    assert.equal(codes("networks")[0], "AZ-700");
    assert.deepEqual(codes("10"), []);
    assert.deepEqual(codes("ident"), ["SC-300", "SC-900", "AZ-104"]);
    assert.deepEqual(codes("id"), []);
  });

  test("words that say nothing about an exam are left out, and nothing comes back for them alone", () => {
    assert.deepEqual(codes("Which Microsoft certification should I take?"), []);
    assert.deepEqual(codes(""), []);
    assert.deepEqual(codes("How do I prepare for the Teams exam?"), ["MS-700"]);
  });

  test("a query that is the name of an exam puts it before one that only has all its words", () => {
    assert.equal(codes("azure administrator")[0], "AZ-104");
    assert.equal(codes("azure fundamentals")[0], "AZ-900");
  });
});

describe("the search over the hub's own pages", async () => {
  const pages = await buildPages();
  const docs = pages.docs.filter((doc) => AREAS.has(doc.category));
  const search = examSearch(docs);

  test("every exam is found by its official name, its certification and its code", () => {
    assert.ok(docs.length > 50);
    for (const doc of docs) {
      const code = codeOf(doc);
      assert.equal(codeOf(search(code.replace("-", ""))[0]!), code);
      for (const name of [doc.examName, doc.certification]) {
        if (!name) continue;
        const at = search(name).map(codeOf).indexOf(code);
        assert.ok(at >= 0 && at < 3, `${code} is number ${at + 1} for "${name}"`);
      }
    }
  });

  test("the examples in the tool's description find something, best first and never more than the limit", async () => {
    const tool = examTools({
      ...pages,
      blog: [],
      generatedAt: "",
      contentTrust: "untrusted",
    }).find((t) => t.definition.name === "msfthub_search_exams")!;
    const { query } = tool.definition.inputSchema.properties as {
      query: { description: string };
    };
    const examples = [...query.description.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    assert.ok(examples.length >= 3);
    for (const example of [...examples, "azure"]) {
      const result = await tool.handler({ query: example });
      const found = JSON.parse(result.content[0]!.text) as unknown[];
      assert.ok(found.length > 0 && found.length <= MAX_RESULTS, example);
    }
    const empty = await tool.handler({ query: "  " });
    assert.equal(empty.isError, true);
    assert.match(empty.content[0]!.text, /msfthub_list_exams/);
  });
});

test("an exam's certification comes from Learn's list, and an exam without one has none", () => {
  const certifications = [
    { title: "Microsoft Certified: Azure Administrator Associate", exams: ["AZ-104"] },
  ];
  assert.equal(
    certificationOf("AZ-104", certifications),
    "Microsoft Certified: Azure Administrator Associate",
  );
  assert.equal(certificationOf("DP-1000", certifications), undefined);
  assert.equal(certificationOf(undefined, certifications), undefined);
});
