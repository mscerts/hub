import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  addRedirects,
  archiveExam,
  archivedExamPage,
  archivedLabPage,
  dropExemptions,
  jsxProps,
  longDate,
  pendingExams,
  redirectLine,
  redirectsFor,
  relinkToArchive,
  retiredNote,
} from "../../scripts/archive-retired-exams.mjs";

const root = join(import.meta.dirname, "..", "..");
const script = join(root, "scripts", "archive-retired-exams.mjs");

const PAGE = `---
title: AZ-999 Study Materials
examName: "Windows Server Example"
description: "Browse AZ-999 resources. Check the retirement notice and AZ-998 replacement."
---
import { Aside, Card, CardGrid, LinkCard, TabItem, Tabs } from '@components/docs';
import RelatedCerts from '@components/RelatedCerts.astro';
import MeasureUpCard from '@components/MeasureUpCard.astro';
import RetirementBanner from '@components/RetirementBanner.astro';


<RetirementBanner
  retireDate="November 30, 2026"
  certRetires={true}
  certificationName="Microsoft Certified: Example Expert"
  replacementCode="AZ-998"
  replacementName="Example Administrator"
  replacementArea="azure"
/>

<Card title="Get Started" icon="star">

  <LinkCard title="AZ-999 Study Guide" href="https://learn.microsoft.com/x" target="_blank"/>
  <LinkCard title="AZ-999 Study Guide Changes" href="/certs/changelog/az-999/" description="What changed."/>
  <LinkCard title="Exam Labs" href="/certs/labs/azure/az-999/" description="Labs."/>
  <LinkCard title="How to Prepare for Role-Based Exams" href="/certs/prepare/role-based/"/>

  <RelatedCerts examCode="AZ-999" />

---
<Tabs>
  <TabItem label="Text">
    <LinkCard title="Microsoft Learn" href="https://learn.microsoft.com/y" target="_blank"/>
  </TabItem>
</Tabs>

<MeasureUpCard />
`;

test("a long date is written the way the site writes dates, and a bad one is null", () => {
  assert.equal(longDate("2026-11-30"), "November 30, 2026");
  assert.equal(longDate("2027-02-01"), "February 1, 2027");
  assert.equal(longDate("2026-13-01"), null);
  assert.equal(longDate("November 30, 2026"), null);
  assert.equal(longDate(undefined), null);
});

test("the props of a banner are read: strings, booleans and template strings", () => {
  assert.deepEqual(
    jsxProps(
      '\n  retireDate="November 30, 2026"\n  certRetires={true}\n  note={`Two exams in one.`}\n  replacementCode="AZ-802"\n',
    ),
    {
      retireDate: "November 30, 2026",
      certRetires: "true",
      note: "Two exams in one.",
      replacementCode: "AZ-802",
    },
  );
});

test("the note says what retired when, what replaced it and what the banner added", () => {
  assert.equal(
    retiredNote({
      code: "AZ-999",
      banner: {
        retireDate: "November 30, 2026",
        certRetires: "true",
        certificationName: "Microsoft Certified: Example Expert",
        replacementCode: "AZ-998",
        replacementName: "Example Administrator",
        replacementArea: "azure",
      },
    }),
    ":::note\nExam AZ-999 and its certification, Microsoft Certified: Example Expert, retired on November 30, 2026. It was replaced by [AZ-998: Example Administrator](/certs/azure/az-998/).\n:::",
  );
  assert.equal(
    retiredNote({
      code: "AZ-801",
      banner: {
        retireDate: "September 30, 2026",
        certRetires: "false",
        replacementCode: "AZ-802",
        replacementName: "Administering Windows Server",
        replacementArea: "azure",
        note: "AZ-802 consolidates AZ-800 and AZ-801 into a single exam.",
      },
    }),
    ":::note\nExam AZ-801 retired on September 30, 2026. The certification remains, so you can still renew it if you already have it. It was replaced by [AZ-802: Administering Windows Server](/certs/azure/az-802/). AZ-802 consolidates AZ-800 and AZ-801 into a single exam.\n:::",
  );
});

test("without a banner the tracker entry gives the date and the replacement, and a link needs a known area", () => {
  const entry = {
    code: "AZ-999",
    retirementDate: "2026-11-30",
    replacementCode: "AZ-998",
  };
  assert.equal(
    retiredNote({ code: "AZ-999", entry, replacementArea: "azure" }),
    ":::note\nExam AZ-999 retired on November 30, 2026. It was replaced by [AZ-998](/certs/azure/az-998/).\n:::",
  );
  // no page for the replacement yet: the code without a link, never a made-up address
  assert.equal(
    retiredNote({ code: "AZ-999", entry }),
    ":::note\nExam AZ-999 retired on November 30, 2026. It was replaced by AZ-998.\n:::",
  );
  assert.equal(
    retiredNote({ code: "AZ-999" }),
    ":::note\nExam AZ-999 retired.\n:::",
  );
});

test("the archived page: retired title and description, the note in place of the banner, no dropdown, no change card, the lab page in the archive", () => {
  const out = archivedExamPage(PAGE, {
    code: "AZ-999",
    area: "azure",
    name: "Windows Server Example",
    entry: { code: "AZ-999", retirementDate: "2026-11-30" },
    labExists: true,
  });
  assert.match(
    out,
    /^---\ntitle: AZ-999 Study Materials \(Retired\)\nexamName: "Windows Server Example"\ndescription: "Historical study materials for Exam AZ-999: Windows Server Example, retired November 30, 2026\."\n---\n/,
  );
  assert.match(out, /^:::note\nExam AZ-999 and its certification, /m);
  assert.doesNotMatch(out, /RetirementBanner|RelatedCerts|Study Guide Changes/);
  assert.match(out, /href="\/certs\/archive\/labs\/azure\/az-999\/"/);
  assert.match(out, /<MeasureUpCard examCode="AZ-999" \/>/);
  assert.doesNotMatch(
    out,
    /\n{3,}/,
    "the gaps left by removed lines are closed",
  );
  // the content that is not about the retirement stays as it was
  assert.match(
    out,
    /title="AZ-999 Study Guide" href="https:\/\/learn\.microsoft\.com\/x"/,
  );
  assert.match(out, /<TabItem label="Text">/);
  // running it over its own output changes nothing
  assert.equal(
    archivedExamPage(out, {
      code: "AZ-999",
      area: "azure",
      name: "Windows Server Example",
      entry: { code: "AZ-999", retirementDate: "2026-11-30" },
      labExists: true,
    }).replace(/\n:::note\n[\s\S]*?\n:::\n/g, ""),
    out.replace(/\n:::note\n[\s\S]*?\n:::\n/g, ""),
  );
});

test("an exam without a lab page loses the Exam Labs card instead of linking a page that does not exist", () => {
  const out = archivedExamPage(PAGE, {
    code: "AZ-999",
    area: "azure",
    name: "Windows Server Example",
    labExists: false,
  });
  assert.doesNotMatch(out, /Exam Labs/);
  assert.match(out, /How to Prepare for Role-Based Exams/);
});

test("a page whose banner was written by hand gets the note on top and keeps its own text", () => {
  const handWritten = PAGE.replace(
    /<RetirementBanner[\s\S]*?\/>/,
    ":::caution\nRetires soon.\n:::",
  );
  const out = archivedExamPage(handWritten, {
    code: "AZ-999",
    area: "azure",
    name: "Windows Server Example",
    entry: { code: "AZ-999", retirementDate: "2026-11-30" },
    labExists: true,
  });
  assert.match(out, /:::note\nExam AZ-999 retired on November 30, 2026\.\n:::/);
  assert.match(out, /:::caution\nRetires soon\.\n:::/);
});

test("the lab page keeps everything but its title", () => {
  const lab = (title) =>
    `---\ntitle: ${title}\ndescription: "Labs."\n---\nbody\n`;
  assert.equal(
    archivedLabPage(lab("MS-102 Hands-on Labs"), "MS-102"),
    lab("MS-102 Labs (Retired)"),
  );
  assert.equal(
    archivedLabPage(lab("SC-100 Labs and Case Studies"), "SC-100"),
    lab("SC-100 Labs and Case Studies (Retired)"),
  );
});

test("links to the exam and its lab page point at the archive; longer addresses, archived ones and the change page are left alone", () => {
  const input = [
    "[a](/certs/azure/az-999/)",
    "[b](/certs/azure/az-999)",
    "[c](/certs/azure/az-999/#tab)",
    "[d](/certs/labs/azure/az-999/)",
    '<LinkCard href="/certs/azure/az-999/" />',
    "[e](/certs/azure/az-999-labs/)",
    "[f](/certs/archive/azure/az-999/)",
    "[g](/certs/changelog/az-999/)",
    "[h](/certs/azure/az-9990/)",
    "[i](https://example.com/certs/azure/az-999/)",
    "[j](/certs/azure/AZ-999/)",
  ].join("\n");
  assert.equal(
    relinkToArchive(input, { area: "azure", codeLower: "az-999" }),
    [
      "[a](/certs/archive/azure/az-999/)",
      "[b](/certs/archive/azure/az-999)",
      "[c](/certs/archive/azure/az-999/#tab)",
      "[d](/certs/archive/labs/azure/az-999/)",
      '<LinkCard href="/certs/archive/azure/az-999/" />',
      "[e](/certs/azure/az-999-labs/)",
      "[f](/certs/archive/azure/az-999/)",
      "[g](/certs/changelog/az-999/)",
      "[h](/certs/azure/az-9990/)",
      "[i](https://example.com/certs/azure/az-999/)",
      "[j](/certs/archive/azure/az-999/)",
    ].join("\n"),
  );
});

test("a redirect line is wrapped the way Prettier wraps a long property, and the four routes of an exam are covered", () => {
  assert.equal(redirectLine("/a/", "/b/"), '    "/a/": "/b/",');
  const long = redirectLine(
    "/certs/labs/microsoft365/ms-102/",
    "/certs/archive/labs/microsoft365/ms-102/",
  );
  assert.equal(
    long,
    '    "/certs/labs/microsoft365/ms-102/":\n      "/certs/archive/labs/microsoft365/ms-102/",',
  );
  assert.deepEqual(
    redirectsFor({ area: "azure", codeLower: "az-999", labExists: true }).map(
      ([from]) => from,
    ),
    [
      "/certs/azure/az-999/",
      "/certs/azure/az-999.md",
      "/certs/labs/azure/az-999/",
      "/certs/labs/azure/az-999.md",
    ],
  );
  assert.equal(
    redirectsFor({ area: "azure", codeLower: "az-999", labExists: false })
      .length,
    2,
  );
});

test("redirects are added once, before the /discord entry, and a config without that anchor is an error", () => {
  const config = `export default {\n  redirects: {\n    "/x": "/y/",\n    "/discord":\n      "https://discord.com/",\n  },\n};\n`;
  const pairs = redirectsFor({
    area: "azure",
    codeLower: "az-999",
    labExists: false,
  });
  const once = addRedirects(config, pairs);
  assert.ok(
    once.indexOf('"/certs/azure/az-999/"') < once.indexOf('"/discord"'),
  );
  assert.equal(addRedirects(once, pairs), once, "a second run adds nothing");
  assert.throws(() => addRedirects("export default {};\n", pairs), /discord/);
});

test("the audit exemptions of an archived exam are dropped under every resource type, the others stay", () => {
  const text = `export const EXEMPT = {\n  A: {\n    "AZ-999":\n      "reason one (2026-11-02)",\n    "AZ-998":\n      "reason two",\n  },\n  B: {\n    "AZ-999":\n      "reason \\"three\\"",\n  },\n};\n`;
  const out = dropExemptions(text, "AZ-999");
  assert.doesNotMatch(out, /AZ-999/);
  assert.match(out, /"AZ-998":\n      "reason two",/);
});

// ---------------------------------------------------------------------------
// A scratch copy of the parts of the repository the script reads and writes
// ---------------------------------------------------------------------------

function scratch(files) {
  const dir = mkdtempSync(join(tmpdir(), "archive-retired-"));
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

const STATUS = `export const examStatuses = {
  azure: {
    "AZ-998": { text: "NEW", variant: "success", since: "2026-09-24" },
    "AZ-999": { text: "RETIRED", variant: "note" },
    "AZ-997": { text: "RETIRING", variant: "danger" },
  },
};
`;

const CONFIG = `export default {
  redirects: {
    "/vouchers/x/": "/certs/archive/vouchers/x/",
    "/discord":
      "https://discord.com/invite/example",
  },
};
`;

const FILES = {
  "src/data_files/exam-status.mjs": STATUS,
  "src/data_files/retiring-exams.json": JSON.stringify({
    lastSynced: "2026-11-30",
    exams: [
      {
        code: "AZ-999",
        area: "azure",
        name: "Windows Server Example",
        retirementDate: "2026-11-30",
        replacementCode: "AZ-998",
        notified: true,
      },
    ],
  }),
  "src/content/docs/azure/AZ-999.mdx": PAGE,
  "src/content/docs/azure/AZ-998.mdx":
    "---\ntitle: AZ-998 Study Materials\n---\n",
  "src/content/docs/azure/AZ-997.mdx":
    "---\ntitle: AZ-997 Study Materials\n---\n",
  "src/content/docs/labs/azure/az-999.mdx":
    "---\ntitle: AZ-999 Hands-on Labs\ndescription: Labs.\n---\nlab body\n",
  "src/content/docs/guide/links.mdx":
    "See [AZ-999](/certs/azure/az-999/) and its [labs](/certs/labs/azure/az-999/); [AZ-998](/certs/azure/az-998/).\n",
  "src/content/archive/azure/AZ-500.mdx":
    "---\ntitle: AZ-500 (Retired)\n---\nSuccessor note: [AZ-999](/certs/azure/az-999/).\n",
  "src/content/blog/post.mdx": "Read [AZ-999](/certs/azure/az-999/).\n",
  "scripts/lib/audit-exemptions.mjs":
    'export const EXEMPT = {\n  X: {\n    "AZ-999":\n      "reason",\n    "AZ-998":\n      "other",\n  },\n};\n',
  "astro.config.mjs": CONFIG,
};

test("pending exams are the RETIRED ones that still have a live page: not RETIRING, not already archived", async () => {
  const dir = scratch(FILES);
  try {
    assert.deepEqual(await pendingExams(dir), [
      { area: "azure", code: "AZ-999" },
    ]);
    writeFileSync(
      join(dir, "src/data_files/exam-status.mjs"),
      STATUS.replace(
        '"AZ-997": { text: "RETIRING"',
        '"AZ-997": { text: "RETIRED"',
      ),
    );
    assert.deepEqual(
      (await pendingExams(dir)).map((e) => e.code),
      ["AZ-999", "AZ-997"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archiving an exam moves its pages, relinks its links, adds its redirects and drops its exemptions, and a second pass has nothing left to do", async () => {
  const dir = scratch(FILES);
  try {
    const result = archiveExam({ area: "azure", code: "AZ-999" }, dir);
    assert.deepEqual(result.warnings, []);
    const read = (path) => readFileSync(join(dir, path), "utf8");
    assert.ok(!existsSync(join(dir, "src/content/docs/azure/AZ-999.mdx")));
    assert.ok(!existsSync(join(dir, "src/content/docs/labs/azure/az-999.mdx")));
    const page = read("src/content/archive/azure/AZ-999.mdx");
    assert.match(page, /title: AZ-999 Study Materials \(Retired\)/);
    assert.match(
      page,
      /It was replaced by \[AZ-998: Example Administrator\]\(\/certs\/azure\/az-998\/\)/,
    );
    assert.match(
      read("src/content/archive/labs/azure/az-999.mdx"),
      /title: AZ-999 Labs \(Retired\)/,
    );
    assert.equal(
      read("src/content/docs/guide/links.mdx"),
      "See [AZ-999](/certs/archive/azure/az-999/) and its [labs](/certs/archive/labs/azure/az-999/); [AZ-998](/certs/azure/az-998/).\n",
    );
    assert.match(
      read("src/content/archive/azure/AZ-500.mdx"),
      /\/certs\/archive\/azure\/az-999\//,
    );
    assert.equal(
      read("src/content/blog/post.mdx"),
      "Read [AZ-999](/certs/archive/azure/az-999/).\n",
    );
    const config = read("astro.config.mjs");
    for (const from of [
      "/certs/azure/az-999/",
      "/certs/azure/az-999.md",
      "/certs/labs/azure/az-999/",
      "/certs/labs/azure/az-999.md",
    ]) {
      assert.ok(config.includes(`"${from}":`), from);
    }
    assert.doesNotMatch(read("scripts/lib/audit-exemptions.mjs"), /AZ-999/);
    assert.match(read("scripts/lib/audit-exemptions.mjs"), /AZ-998/);
    // the exam that is only RETIRING and the replacement are untouched
    assert.ok(existsSync(join(dir, "src/content/docs/azure/AZ-997.mdx")));
    assert.ok(existsSync(join(dir, "src/content/docs/azure/AZ-998.mdx")));
    assert.deepEqual(await pendingExams(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an exam with no tracker entry and no banner is archived with a warning for each, and without a name it is an error", () => {
  const files = {
    ...FILES,
    "src/data_files/retiring-exams.json": JSON.stringify({ exams: [] }),
    "src/content/docs/azure/AZ-999.mdx": PAGE.replace(
      /<RetirementBanner[\s\S]*?\/>/,
      "",
    ),
  };
  const dir = scratch(files);
  try {
    const { warnings } = archiveExam({ area: "azure", code: "AZ-999" }, dir);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /no retiring-exams\.json entry/);
    assert.match(warnings[1], /no <RetirementBanner>/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const nameless = scratch({
    ...files,
    "src/content/docs/azure/AZ-999.mdx": PAGE.replace(/^examName:.*\n/m, ""),
  });
  try {
    assert.throws(
      () => archiveExam({ area: "azure", code: "AZ-999" }, nameless),
      /no examName/,
    );
  } finally {
    rmSync(nameless, { recursive: true, force: true });
  }
});

test("a course page of the retired exam is reported, never moved", () => {
  const dir = scratch({
    ...FILES,
    "src/content/docs/courses/az-999.mdx": "---\ntitle: course\n---\n",
  });
  try {
    const { warnings } = archiveExam({ area: "azure", code: "AZ-999" }, dir);
    assert.ok(warnings.some((w) => /Study Guide Course page/.test(w)));
    assert.ok(existsSync(join(dir, "src/content/docs/courses/az-999.mdx")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the command line: --list and --check report what is waiting, a plain run archives it, and the workflow output follows", () => {
  const dir = scratch(FILES);
  try {
    const run = (...args) => {
      const output = join(dir, "github-output.txt");
      writeFileSync(output, "");
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: "utf8",
        env: { ...process.env, ROOT_DIR: dir, GITHUB_OUTPUT: output },
      });
      return { ...result, output: readFileSync(output, "utf8") };
    };
    const list = run("--list");
    assert.equal(list.status, 0, list.stderr);
    assert.match(
      list.stdout,
      /AZ-999 is RETIRED but its page is still at azure\//,
    );
    assert.equal(list.output, "pending=true\n");
    const check = run("--check");
    assert.equal(check.status, 1);
    assert.equal(check.output, "pending=true\n");
    const done = run();
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /Archived AZ-999:/);
    assert.equal(done.output, "pending=true\narchived=AZ-999\n");
    const again = run("--check");
    assert.equal(again.status, 0);
    assert.match(again.stdout, /No retired exam is waiting/);
    assert.equal(again.output, "pending=false\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// The repository itself
// ---------------------------------------------------------------------------

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, files);
    else if (entry.name.endsWith(".mdx")) files.push(path);
  }
  return files;
}

test("every archived exam page and lab page keeps its former address alive with a redirect", () => {
  const config = readFileSync(join(root, "astro.config.mjs"), "utf8");
  const archive = join(root, "src", "content", "archive");
  const pages = walk(archive)
    .map((file) => file.slice(archive.length + 1).replaceAll("\\", "/"))
    .filter((id) => !id.startsWith("vouchers/"));
  assert.ok(pages.length > 10, "the archive was found");
  for (const id of pages) {
    const route = id.replace(/\.mdx$/, "").toLowerCase();
    assert.ok(
      config.includes(`"/certs/${route}/":`),
      `/certs/${route}/ has no redirect to /certs/archive/${route}/ in astro.config.mjs`,
    );
  }
});

test("no archived exam page keeps the pieces that only live exam pages can have", () => {
  const archive = join(root, "src", "content", "archive");
  for (const file of walk(archive)) {
    const id = file.slice(archive.length + 1).replaceAll("\\", "/");
    if (id.startsWith("vouchers/") || id.startsWith("labs/")) continue;
    const text = readFileSync(file, "utf8");
    // The change page of a retired exam does not exist, and a bare MeasureUp card cannot read its exam from the
    // address of an archived page.
    assert.doesNotMatch(
      text,
      /href="\/certs\/changelog\//,
      `${id} links a Study Guide Changes page, which only live exam pages have`,
    );
    assert.doesNotMatch(
      text,
      /<MeasureUpCard\s*\/>/,
      `${id} has a bare <MeasureUpCard />: give it examCode`,
    );
  }
});
