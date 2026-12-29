/**
 * The line under the title of an exam page: the certification, its level, the
 * exam time and how long it is valid (src/utils/exam-facts.mjs).
 *
 * Run with: node --test tests/scripts/exam-facts.test.mjs
 */
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { examFacts, examFactsMarkdown } from "../../src/utils/exam-facts.mjs";

const cert = (fields) => ({
  slug: "azure-administrator",
  title: "Microsoft Certified: Azure Administrator Associate",
  type: "role-based",
  level: "intermediate",
  minutes: 100,
  exams: ["AZ-104"],
  ...fields,
});
/** { Level: "Intermediate", ... } of an exam with these certifications. */
const facts = (certs, statuses = {}, code = "AZ-104") =>
  Object.fromEntries(
    examFacts(code, certs, statuses).map(({ label, values }) => [
      label,
      values.map(({ text }) => text).join(" + "),
    ]),
  );
const validity = (fields) => facts([cert(fields)]).Validity;

test("an exam page names the certification, its level, the exam time and its validity", () => {
  assert.deepEqual(examFacts("AZ-104", [cert()], {}), [
    {
      label: "Certification",
      values: [
        {
          text: "Microsoft Certified: Azure Administrator Associate",
          href: "https://learn.microsoft.com/credentials/certifications/azure-administrator/?WT.mc_id=studentamb_165290",
        },
      ],
    },
    { label: "Level", values: [{ text: "Intermediate" }] },
    {
      label: "Exam time",
      values: [{ text: "100 minutes (+20 minutes if you get labs)" }],
    },
    {
      label: "Validity",
      values: [
        {
          text: "1 year, free online renewal",
          href: "/certs/guide/certificationrenewal/",
        },
      ],
    },
  ]);
});

test("the validity follows Microsoft's rule for the type of the certification", () => {
  assert.equal(validity({ type: "specialty" }), "1 year, free online renewal");
  assert.equal(
    validity({ type: "fundamentals", level: "beginner" }),
    "Does not expire",
  );
  // GitHub's certifications: "fundamentals" on Learn as well, but valid for a year, except GitHub Foundations
  assert.equal(
    validity({ type: "fundamentals", level: "intermediate" }),
    "1 year, free online renewal",
  );
  assert.equal(validity({ type: "business" }), "Does not expire");
  assert.equal(validity({ type: "mos" }), "5 years");
  // GitHub's business certification is valid for a year, whichever type Learn gives it
  for (const type of ["fundamentals", "business"]) {
    assert.equal(
      validity({ slug: "agentic-ai-business-professional", type }),
      "1 year, free online renewal",
    );
  }
  assert.equal(validity({ type: "something-new" }), undefined);
});

test("what Microsoft does not state is left out, and an exam without a certification has no facts", () => {
  const { minutes, level, type, ...bare } = cert();
  assert.deepEqual(facts([{ ...bare, exams: ["AZ-104"] }]), {
    Certification: "Microsoft Certified: Azure Administrator Associate",
  });
  assert.deepEqual(examFacts("DP-1000", [cert()], {}), []);
  assert.deepEqual(examFacts(undefined, [cert()], {}), []);
});

test("a role-based exam says how much longer it is with labs, an architect exam has none", () => {
  const time = (fields, code = "AZ-104") =>
    facts([cert({ exams: [code], ...fields })], {}, code)["Exam time"];
  const extra = "100 minutes (+20 minutes if you get labs)";
  assert.equal(time({ level: "advanced" }), extra);
  assert.equal(time({ type: "specialty" }), extra);
  // the longer time that some certification pages give is the one with labs
  assert.equal(
    time({ minutes: 120 }),
    "120 minutes (extra time for labs included)",
  );
  assert.equal(
    time({
      title: "Microsoft Certified: Cybersecurity Architect Expert",
      level: "advanced",
    }),
    "100 minutes",
  );
  for (const type of ["fundamentals", "business", "mos"]) {
    assert.equal(time({ type, minutes: 45 }), "45 minutes");
  }
  // GitHub's exams are not in Microsoft's table
  assert.equal(time({ minutes: 120 }, "GH-600"), "120 minutes");
});

test("an exam time that the certification page lacks comes from Microsoft's table for the type", () => {
  const time = (type, code = "AZ-104") =>
    facts([cert({ type, minutes: undefined, exams: [code] })], {}, code)[
      "Exam time"
    ];
  assert.equal(time("fundamentals"), "45 minutes");
  assert.equal(time("mos"), "50 minutes");
  assert.equal(time("role-based"), "100 minutes (+20 minutes if you get labs)");
  assert.equal(time("business"), undefined);
  assert.equal(time("role-based", "GH-600"), undefined);
});

test("a certification that ends can't be renewed, so a retiring exam shows no validity", () => {
  const badge = (text) => ({ azure: { "AZ-104": { text } } });
  assert.equal(facts([cert()], badge("RETIRING")).Validity, undefined);
  assert.equal(facts([cert()], badge("RETIRED")).Validity, undefined);
  assert.ok(facts([cert()], badge("BETA")).Validity);
});

test("an exam of two certifications names both, and only what they agree on", () => {
  const second = cert({
    slug: "second",
    title: "Second",
    level: "advanced",
    minutes: undefined,
  });
  assert.deepEqual(facts([cert(), second]), {
    Certifications:
      "Microsoft Certified: Azure Administrator Associate + Second",
    "Exam time": "100 minutes (+20 minutes if you get labs)",
    Validity: "1 year, free online renewal",
  });
});

test("the Markdown list has the same facts, with whole addresses for the server", () => {
  const list = examFacts("AZ-104", [cert()], {});
  assert.equal(
    examFactsMarkdown(list),
    [
      "* Certification: [Microsoft Certified: Azure Administrator Associate](https://learn.microsoft.com/credentials/certifications/azure-administrator/?WT.mc_id=studentamb_165290)",
      "* Level: Intermediate",
      "* Exam time: 100 minutes (+20 minutes if you get labs)",
      "* Validity: [1 year, free online renewal](/certs/guide/certificationrenewal/)",
    ].join("\n"),
  );
  assert.match(
    examFactsMarkdown(list, "https://msfthub.com"),
    /\(https:\/\/msfthub\.com\/certs\/guide\/certificationrenewal\/\)$/,
  );
  assert.equal(examFactsMarkdown([]), "");
});

test("the tracker has the facts of every exam page that Learn lists a certification for", () => {
  const { certifications } = JSON.parse(
    readFileSync("src/data_files/learn-exams.json", "utf8"),
  );
  const codes = globSync(
    "src/content/docs/{aibusiness,azure,dynamics,github,microsoft365,office,power,security}/*.mdx",
  ).map((file) => basename(file, ".mdx"));
  assert.ok(codes.length > 50);
  let named = 0;
  let timed = 0;
  for (const code of codes) {
    const shown = facts(certifications, undefined, code);
    if (!("Certification" in shown || "Certifications" in shown)) continue;
    named++;
    if (shown["Exam time"]) timed++;
    assert.ok(shown.Level, `${code} has no level`);
    if (shown["Exam time"]) {
      assert.match(
        shown["Exam time"],
        /^\d+ minutes(?: \(\+20 minutes if you get labs\)| \(extra time for labs included\))?$/,
      );
    }
  }
  assert.ok(named > 50, `only ${named} exam pages name a certification`);
  assert.ok(timed > named / 2, `only ${timed} exam pages have an exam time`);
});
