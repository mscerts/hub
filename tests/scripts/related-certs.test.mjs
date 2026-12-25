// The "Related certifications" dropdown of the exam pages (src/components/RelatedCerts.astro): what it shows is worked
// out by src/utils/related-certs.mjs from the requirements in src/data_files/related-certs.ts.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import { examStatuses } from "../../src/data_files/exam-status.mjs";
import {
  certificationRequirements,
  externalPrerequisites,
} from "../../src/data_files/related-certs.ts";
import {
  examPage,
  relatedCertifications,
} from "../../src/utils/related-certs.mjs";

const root = join(import.meta.dirname, "..", "..");

/** Every page of the docs and the archive, in the order and with the ids that Astro gives them. */
const pages = ["docs", "archive"].flatMap((collection) => {
  const folder = join(root, "src", "content", collection);
  return globSync("**/*.mdx", { cwd: folder })
    .map((file) => file.replaceAll("\\", "/"))
    .sort()
    .map((file) => {
      const text = readFileSync(join(folder, file), "utf8").replaceAll(
        "\r\n",
        "\n",
      );
      const front = text.split("\n---\n")[0];
      const field = (name) =>
        front
          .match(new RegExp(`^${name}: *(.+)$`, "m"))?.[1]
          .replace(/^(["'])(.*)\1$/, "$2");
      return {
        id: file.replace(/\.mdx$/, "").toLowerCase(),
        collection,
        text,
        data: { title: field("title"), examName: field("examName") },
      };
    });
});
const real = {
  requirements: certificationRequirements,
  external: externalPrerequisites,
  entries: pages,
  statuses: examStatuses,
};
const exams = pages.filter((page) =>
  EXAM_AREAS.some((area) => page.id.startsWith(`${area}/`)),
);
const codeOf = (page) => page.id.split("/")[1].toUpperCase();
const dropdownOf = (page) =>
  page.text.match(/^ *<RelatedCerts examCode="([^"]+)" \/>$/m)?.[1];

// Made-up exams, so that no change of a real one can break the tests of the rules.
const entry = (id, name, collection = "docs") => ({
  id,
  collection,
  data: { title: `${name} title`, examName: name },
});
const world = (overrides = {}) => ({
  requirements: [
    { expert: "ZZ-900", prerequisites: ["ZZ-100", "ZZ-200"], kind: "exam" },
    { expert: "ZZ-901", prerequisites: ["ZZ-100"], kind: "certification" },
  ],
  external: {
    "ZZ-200": { name: "Elsewhere", href: "https://learn.microsoft.com/zz/" },
  },
  entries: [
    entry("azure/zz-100", "First"),
    entry("azure/zz-900", "Expert"),
    entry("security/zz-901", "Other expert"),
  ],
  statuses: { azure: {}, security: {} },
  ...overrides,
});

test("an exam and its Expert certification name each other", () => {
  const expert = relatedCertifications("ZZ-900", world());
  assert.equal(expert.requirement.kind, "exam");
  assert.deepEqual(expert.items, [
    {
      code: "ZZ-100",
      relation: "Prerequisite",
      name: "First",
      href: "/certs/azure/zz-100/",
      status: "",
      external: false,
    },
    {
      code: "ZZ-200",
      relation: "Prerequisite",
      name: "Elsewhere",
      href: "https://learn.microsoft.com/zz/?WT.mc_id=studentamb_165290",
      status: "",
      external: true,
    },
  ]);

  const first = relatedCertifications("ZZ-100", world());
  assert.equal(first.requirement, undefined);
  assert.deepEqual(
    first.items.map((item) => [item.code, item.relation, item.href]),
    [
      ["ZZ-900", "Qualifies toward", "/certs/azure/zz-900/"],
      ["ZZ-901", "Qualifies toward", "/certs/security/zz-901/"],
    ],
  );
  assert.deepEqual(relatedCertifications("ZZ-300", world()).items, []);
});

test("a course, lab or change page with the same code is never taken for the exam page", () => {
  const entries = [
    entry("courses/zz-901", "ZZ-901 Study Guide Course"),
    entry("changelog/zz-901", "ZZ-901 Study Guide Changes"),
    entry("labs/security/zz-901", "ZZ-901 Hands-on Labs"),
    entry("security/zz-901", "Other expert"),
  ];
  assert.equal(examPage(entries, "ZZ-901").id, "security/zz-901");
  assert.equal(examPage(entries.slice(0, 3), "ZZ-901"), undefined);
});

test("a page that neither the hub nor the data has is an error, not a missing card", () => {
  assert.throws(
    () => relatedCertifications("ZZ-900", world({ external: {} })),
    /page missing: ZZ-200/,
  );
});

test("an exam says that it is in beta or about to retire", () => {
  const statuses = {
    azure: { "ZZ-100": { text: "RETIRING" }, "ZZ-900": { text: "BETA" } },
    security: { "ZZ-901": { text: "NEW" } },
  };
  assert.deepEqual(
    [
      ...relatedCertifications("ZZ-900", world({ statuses })).items,
      ...relatedCertifications("ZZ-100", world({ statuses })).items,
    ].map((item) => item.code + item.status),
    ["ZZ-100 (retiring)", "ZZ-200", "ZZ-900 (beta)", "ZZ-901"],
  );
});

test("nothing qualifies toward a retired Expert certification, but a retired prerequisite still counts", () => {
  // Retired by its badge (the day it is set) and by its place in the archive (from the next run of the workflow on).
  const byBadge = { statuses: { azure: { "ZZ-900": { text: "RETIRED" } } } };
  const byArchive = {
    entries: [
      entry("azure/zz-100", "First"),
      entry("security/zz-901", "Other expert"),
      entry("azure/zz-900", "Expert", "archive"),
    ],
  };
  for (const change of [byBadge, byArchive])
    assert.deepEqual(
      relatedCertifications("ZZ-100", world(change)).items.map(
        (item) => item.code,
      ),
      ["ZZ-901"],
    );

  const { items } = relatedCertifications(
    "ZZ-901",
    world({
      entries: [
        entry("security/zz-901", "Other expert"),
        entry("azure/zz-100", "First", "archive"),
      ],
    }),
  );
  assert.deepEqual(
    items.map((item) => [item.code + item.status, item.href]),
    [["ZZ-100 (retired)", "/certs/archive/azure/zz-100/"]],
  );
});

test("every card of the real pages opens an exam page and carries the exam's name", () => {
  const seen = [];
  for (const page of exams.filter(dropdownOf)) {
    const code = codeOf(page);
    assert.equal(dropdownOf(page), code, `${page.id}: the wrong exam code`);
    for (const item of relatedCertifications(code, real).items) {
      const where = `${code} -> ${item.code}`;
      seen.push(where);
      if (item.external) {
        assert.match(
          item.href,
          /^https:\/\/learn\.microsoft\.com\/credentials\/certifications\/[a-z0-9-]+\/\?WT\.mc_id=studentamb_165290$/,
          where,
        );
        continue;
      }
      const [, archived, id] = item.href.match(
        /^\/certs\/(archive\/)?([a-z0-9]+\/[a-z0-9-]+)\/$/,
      );
      const target = exams.find(
        (other) =>
          other.id === id &&
          other.collection === (archived ? "archive" : "docs"),
      );
      assert.ok(target, `${where}: ${item.href} is not an exam page`);
      assert.equal(codeOf(target), item.code, where);
      assert.equal(
        item.name,
        target.data.examName,
        `${where}: write the exam's official name into examName of ${target.id}`,
      );
    }
  }
  assert.ok(seen.length > 0);
});

test("the dropdown is on every exam page that a requirement names, and only there", () => {
  const named = new Set(
    certificationRequirements.flatMap((item) => [
      item.expert,
      ...item.prerequisites,
    ]),
  );
  const live = exams.filter((page) => page.collection === "docs");
  for (const page of live)
    assert.equal(
      Boolean(dropdownOf(page)),
      named.has(codeOf(page)),
      named.has(codeOf(page))
        ? `${codeOf(page)}: src/data_files/related-certs.ts names it, so its page needs <RelatedCerts examCode="${codeOf(page)}" />`
        : `${codeOf(page)}: no requirement in src/data_files/related-certs.ts names it, so <RelatedCerts> shows nothing on its page`,
    );
});

test("every Expert certification that Learn lists for an exam page has its prerequisites recorded", () => {
  const { certifications } = JSON.parse(
    readFileSync(join(root, "src/data_files/learn-exams.json"), "utf8"),
  );
  const experts = certifications.filter((item) =>
    /^Microsoft (365 )?Certified: .*\bExpert$/.test(item.title),
  );
  assert.ok(experts.length > 0);
  for (const certification of experts)
    for (const code of certification.exams)
      if (examPage(exams, code)?.collection === "docs")
        assert.ok(
          certificationRequirements.some((item) => item.expert === code),
          `${code} leads to ${certification.title}: add its prerequisites to src/data_files/related-certs.ts, from its page on Learn, and <RelatedCerts examCode="${code}" /> to the exam page`,
        );
});
