import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { readRoadmap } from "../../src/utils/cert-roadmap.mjs";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import { isPotentialExam } from "../../src/data_files/exam-status.mjs";
import {
  AREAS,
  POSTER_COLUMNS,
  POSTER_ROWS,
  TIERS,
  buildCertPoster,
  buildPoster,
  certNextSteps,
  certTier,
  examHref,
  orderCell,
  packTracks,
  partnerDesignations,
  partnerName,
  posterColumn,
  posterList,
  posterOutline,
  posterRow,
  posterRowsByExam,
  shortTitle,
} from "../../src/utils/cert-poster.mjs";
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import { hubPages, loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { relatedCertifications } from "../../src/utils/related-certs.mjs";
import { serializeMdx } from "../../src/utils/markdown/serializeMdx.ts";
import {
  sampleCertifications,
  sampleNextSteps,
} from "./helpers/cert-sample.mjs";

const root = resolve(import.meta.dirname, "../..");
const readJson = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

const realMap = () => loadCertPoster(root);

// --- Rules --------------------------------------------------------------------------------------------------------

test("the tier comes from the overlay, then Learn's type, then its level, then the title", () => {
  const overlay = { tiers: { forced: "business" } };
  assert.equal(
    certTier(
      { slug: "forced", type: "fundamentals", levels: ["intermediate"] },
      overlay,
    ),
    "business",
  );
  assert.equal(
    certTier({ type: "specialty", levels: ["intermediate"] }),
    "specialty",
  );
  assert.equal(
    certTier({ type: "business", levels: ["beginner"] }),
    "business",
  );
  assert.equal(
    certTier({ type: "fundamentals", levels: ["beginner"] }),
    "fundamentals",
  );
  assert.equal(
    certTier({ type: "role-based", levels: ["advanced"] }),
    "expert",
  );
  assert.equal(
    certTier({ type: "role-based", levels: ["intermediate"] }),
    "associate",
  );
  // GitHub's certifications are "fundamentals" at the intermediate level on Learn.
  assert.equal(
    certTier({ type: "fundamentals", levels: ["intermediate"] }),
    "associate",
  );
  assert.equal(certTier({ type: "mos", levels: ["advanced"] }), "expert");
  // A tracker without levels: the title decides.
  assert.equal(
    certTier({ title: "Microsoft Certified: Azure Fundamentals" }),
    "fundamentals",
  );
  assert.equal(
    certTier({ title: "Microsoft Certified: DevOps Engineer Expert" }),
    "expert",
  );
  assert.equal(
    certTier({ title: "Microsoft Certified: Azure Virtual Desktop Specialty" }),
    "specialty",
  );
  assert.equal(
    certTier({ title: "GitHub Certified: GitHub Copilot" }),
    "associate",
  );
});

test("titles lose their program prefix, and exam links point at the live page or the archive", () => {
  assert.equal(
    shortTitle("Microsoft Certified: Azure Administrator Associate"),
    "Azure Administrator Associate",
  );
  assert.equal(
    shortTitle("GitHub Certified: GitHub Copilot"),
    "GitHub Copilot",
  );
  assert.equal(
    shortTitle(
      "Microsoft Office Specialist: Excel Associate (Microsoft 365 Apps)",
    ),
    "Excel Associate (Microsoft 365 Apps)",
  );
  // A title left with only its level keeps its prefix.
  assert.equal(
    shortTitle("Microsoft Office Specialist: Expert (Microsoft 365 Apps)"),
    "Microsoft Office Specialist: Expert (Microsoft 365 Apps)",
  );
  assert.equal(
    examHref("AZ-104", { area: "azure", archived: false }),
    "/certs/azure/az-104/",
  );
  assert.equal(
    examHref("AZ-800", { area: "azure", archived: true }),
    "/certs/archive/azure/az-800/",
  );
});

test("a map is built from the tracker, the pages and the requirements, and reports what does not fit", () => {
  const tracker = {
    certifications: [
      {
        slug: "admin",
        title: "Microsoft Certified: Admin Associate",
        type: "role-based",
        levels: ["intermediate"],
        roles: ["Administrator"],
        exams: ["AZ-104"],
      },
      {
        slug: "architect",
        title: "Microsoft Certified: Architect Expert",
        type: "role-based",
        levels: ["advanced"],
        exams: ["AZ-305"],
      },
      {
        slug: "old",
        title: "Microsoft Certified: Old Associate",
        levels: ["intermediate"],
        exams: ["AZ-800"],
      },
      // No exam the hub covers: not on the poster.
      {
        slug: "educator",
        title: "Microsoft Certified Educator",
        levels: ["intermediate"],
        exams: [],
      },
      {
        slug: "word",
        title:
          "Microsoft Office Specialist: Word Associate (Microsoft 365 Apps)",
        type: "mos",
        levels: ["intermediate"],
        exams: [],
      },
    ],
    exams: [{ code: "AZ-104", name: "Microsoft Azure Administrator" }],
  };
  const pages = new Map([
    ["AZ-104", { area: "azure", archived: false }],
    [
      "AZ-305",
      {
        area: "azure",
        archived: false,
        name: "Designing Microsoft Azure Infrastructure Solutions",
      },
    ],
    ["AZ-800", { area: "azure", archived: true }],
    ["MO-110", { area: "office", archived: false }],
    ["XX-999", { area: "azure", archived: false }],
    // Microsoft is only considering this one: it is not waiting for a certification.
    ["XX-1000", { area: "azure", archived: false }],
  ]);
  const { certifications, unplaced, problems } = buildCertPoster({
    tracker,
    pages,
    statuses: {
      azure: {
        "AZ-104": { text: "NEW", variant: "success" },
        "XX-1000": { text: "POTENTIAL", variant: "note" },
      },
    },
    retiring: [
      {
        code: "AZ-305",
        retirementDate: "2027-01-01",
        replacementCode: "AZ-306",
      },
    ],
    requirements: [{ expert: "AZ-305", prerequisites: ["AZ-104", "AZ-999"] }],
    overlay: {
      exams: { word: ["MO-110"], ghost: ["AZ-104"] },
      notes: { word: "Pass it." },
    },
  });
  assert.deepEqual(
    certifications.map((cert) => cert.slug),
    ["admin", "old", "architect", "word"],
  );
  const admin = certifications.find((cert) => cert.slug === "admin");
  assert.equal(admin.tier, "associate");
  assert.equal(admin.name, "Admin Associate");
  assert.deepEqual(admin.roles, ["Administrator"]);
  assert.deepEqual(admin.exams[0], {
    code: "AZ-104",
    name: "Microsoft Azure Administrator",
    href: "/certs/azure/az-104/",
    archived: false,
    status: "NEW",
    retirementDate: null,
    replacementCode: null,
  });
  assert.deepEqual(admin.qualifiesToward, ["architect"]);
  assert.match(
    admin.learnUrl,
    /^https:\/\/learn\.microsoft\.com\/credentials\/certifications\/admin\/\?WT\.mc_id=studentamb_165290$/,
  );
  const architect = certifications.find((cert) => cert.slug === "architect");
  assert.equal(architect.tier, "expert");
  assert.deepEqual(architect.prerequisites, [
    {
      code: "AZ-104",
      href: "/certs/azure/az-104/",
      archived: false,
      certifications: ["admin"],
    },
    { code: "AZ-999", href: null, archived: false, certifications: [] },
  ]);
  assert.equal(
    architect.exams[0].name,
    "Designing Microsoft Azure Infrastructure Solutions",
  );
  assert.equal(architect.exams[0].retirementDate, "2027-01-01");
  assert.equal(architect.exams[0].replacementCode, "AZ-306");
  const old = certifications.find((cert) => cert.slug === "old");
  assert.equal(old.exams[0].status, "RETIRED");
  assert.equal(old.exams[0].href, "/certs/archive/azure/az-800/");
  assert.equal(old.retired, true);
  assert.deepEqual(unplaced, [
    {
      code: "XX-999",
      name: "",
      href: "/certs/azure/xx-999/",
      area: "azure",
      status: null,
    },
  ]);
  const word = certifications.find((cert) => cert.slug === "word");
  assert.equal(word.area, "office");
  assert.equal(word.note, "Pass it.");
  assert.deepEqual(
    problems.sort(),
    [
      'overlay: "ghost" is not a certification in learn-exams.json',
      "related-certs: AZ-999 has neither a certification on the poster nor a hub page",
    ].sort(),
  );
});

test("nothing counts toward a retired Expert certification, here as in the dropdown of the exam pages", () => {
  const requirements = ["XX-500", "XX-600"].map((expert) => ({
    expert,
    prerequisites: ["XX-100"],
    kind: "certification",
  }));
  const certification = (slug, level, exam) => ({
    slug,
    title: `Microsoft Certified: ${slug}`,
    levels: [level],
    exams: [exam],
  });
  const codes = ["XX-100", "XX-500", "XX-600"];
  const { certifications, problems } = buildCertPoster({
    tracker: {
      certifications: [
        certification("start", "intermediate", "XX-100"),
        certification("live-expert", "advanced", "XX-500"),
        certification("old-expert", "advanced", "XX-600"),
      ],
    },
    pages: new Map(
      codes.map((code) => [
        code,
        { area: "azure", archived: code === "XX-600" },
      ]),
    ),
    requirements,
  });
  assert.deepEqual(problems, []);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  assert.deepEqual(bySlug.get("start").qualifiesToward, ["live-expert"]);
  // the retired one still says what it needed, for the people who hold it
  assert.deepEqual(
    bySlug.get("old-expert").prerequisites.map((item) => item.code),
    ["XX-100"],
  );

  const dropdown = relatedCertifications("XX-100", {
    requirements,
    external: {},
    entries: codes.map((code) => ({
      id: `azure/${code.toLowerCase()}`,
      collection: code === "XX-600" ? "archive" : "docs",
      data: { title: code },
    })),
    statuses: {},
  });
  assert.deepEqual(
    dropdown.items.map((item) => item.code),
    ["XX-500"],
  );
});

// --- The real data ------------------------------------------------------------------------------------------------

test("the real map places every live exam page and has nothing to report", () => {
  const { certifications, unplaced, problems } = realMap();
  assert.deepEqual(problems, []);
  // Today every live exam page is on a certification; a new one may wait for Learn to list it. The page of an
  // exam Microsoft is only considering is not counted.
  assert.deepEqual(
    unplaced.map((exam) => exam.code),
    [],
  );
  assert.ok(
    certifications.length >= 50,
    `${certifications.length} certifications`,
  );
  const areaIds = new Set(AREAS.map((area) => area.id));
  const tierIds = new Set(TIERS.map((tier) => tier.id));
  for (const cert of certifications) {
    assert.ok(areaIds.has(cert.area), `${cert.slug}: area ${cert.area}`);
    assert.ok(tierIds.has(cert.tier), `${cert.slug}: tier ${cert.tier}`);
    assert.ok(cert.exams.length > 0, cert.slug);
  }
  // The sidebar areas and the poster's areas are the same set.
  assert.deepEqual([...areaIds].sort(), [...EXAM_AREAS].sort());
});

test("the real map files the certifications where the hub expects them", () => {
  const { certifications } = realMap();
  const of = (code) =>
    certifications.filter((cert) =>
      cert.exams.some((exam) => exam.code === code),
    );
  const one = (code) => {
    const found = of(code);
    assert.ok(found.length >= 1, `no certification for ${code}`);
    return found[0];
  };
  assert.equal(one("AZ-900").tier, "fundamentals");
  assert.equal(one("AZ-104").tier, "associate");
  // Learn files DP-420's certification as a specialty, but renamed it to an Associate.
  assert.equal(one("DP-420").tier, "associate");
  assert.equal(one("AZ-140").tier, "specialty");
  assert.equal(one("AZ-305").tier, "expert");
  assert.deepEqual(
    one("AZ-305").prerequisites.map((item) => item.code),
    ["AZ-104"],
  );
  // A retired prerequisite links its archived page and its retired certification (Azure Developer), as long
  // as Learn's table of recently retired certifications lists that one, which is about a year.
  const developer = of("AZ-400")[0]?.prerequisites.find(
    (item) => item.code === "AZ-204",
  );
  if (developer)
    assert.deepEqual(developer, {
      code: "AZ-204",
      href: "/certs/archive/azure/az-204/",
      archived: true,
      certifications: of("AZ-204").map((cert) => cert.slug),
    });
  assert.ok(one("AZ-104").qualifiesToward.includes(one("AZ-305").slug));
  assert.equal(one("AB-730").tier, "business");
  // every GitHub role-based certification is Specialty (the overlay), GH-700 included
  assert.equal(one("GH-700").tier, "specialty");
  assert.equal(one("GH-900").tier, "fundamentals");
  assert.equal(one("GH-300").tier, "specialty");
  assert.equal(one("GH-300").area, "github");
  // A retiring exam has its date, and the replacement its tracker names.
  const tracked = new Map(
    readJson("src/data_files/retiring-exams.json").exams.map((exam) => [
      exam.code,
      exam,
    ]),
  );
  for (const cert of certifications)
    for (const exam of cert.exams.filter((e) => e.status === "RETIRING")) {
      assert.ok(exam.retirementDate, exam.code);
      if (tracked.get(exam.code)?.replacementCode)
        assert.equal(
          exam.replacementCode,
          tracked.get(exam.code).replacementCode,
        );
    }
  // MOS: each exam earns its own certification and counts toward a combined one.
  for (const code of ["MO-110", "MO-111", "MO-210", "MO-211", "MO-310"]) {
    const certs = of(code);
    assert.equal(certs.length, 2, `${code}: ${certs.map((cert) => cert.slug)}`);
    assert.ok(
      certs.every((cert) => cert.area === "office"),
      code,
    );
  }
  assert.equal(one("MO-211").tier, "expert");
  assert.equal(one("MO-210").tier, "associate");
  assert.ok(of("MO-110").some((cert) => cert.note));
  // The Office 2019 MOS certifications and the Educator certification are not on the poster.
  assert.ok(!certifications.some((cert) => /2019|educator/.test(cert.slug)));
});

test("no exam is shown as current once it is retired", () => {
  const { certifications } = realMap();
  for (const cert of certifications)
    for (const exam of cert.exams)
      if (exam.archived)
        assert.equal(exam.status, "RETIRED", `${cert.slug} ${exam.code}`);
});

// --- The poster -----------------------------------------------------------------------------------

const tile = (code, extra = {}) => ({
  slug: code.toLowerCase(),
  area: "azure",
  tier: "associate",
  exams: [{ code }],
  prerequisites: [],
  ...extra,
});

test("a certification's poster row and column follow its tier and area, with overlay exceptions", () => {
  assert.equal(
    posterRow({ tier: "fundamentals", area: "azure" }),
    "fundamentals",
  );
  assert.equal(posterRow({ tier: "expert", area: "azure" }), "expert");
  assert.equal(posterRow({ tier: "associate", area: "azure" }), "associate");
  assert.equal(posterRow({ tier: "specialty", area: "azure" }), "specialty");
  // GitHub has a column of its own, so its certifications keep the row of their tier.
  assert.equal(
    posterRow({ tier: "fundamentals", area: "github" }),
    "fundamentals",
  );
  assert.equal(posterRow({ tier: "business", area: "github" }), "business");
  // The MOS certifications are Business at every level.
  assert.equal(posterRow({ tier: "expert", area: "office" }), "business");
  assert.equal(
    posterRow(
      { slug: "x", tier: "associate", area: "azure" },
      { posterRows: { x: "specialty" } },
    ),
    "specialty",
  );
  assert.equal(posterColumn({ area: "dynamics" }), "dynamics");
  assert.equal(posterColumn({ area: "github" }), "github");
  // Azure is split by exam prefix.
  const azure = (code) => posterColumn({ area: "azure", exams: [{ code }] });
  assert.equal(azure("AZ-104"), "azure-infrastructure");
  assert.equal(azure("AI-103"), "azure-ai");
  assert.equal(azure("DP-700"), "azure-data");
  // An Azure exam with another prefix falls back to the area's first column.
  assert.equal(azure("XX-100"), "azure-infrastructure");
  assert.equal(
    posterColumn(
      { slug: "x", area: "github" },
      { posterColumns: { x: "security" } },
    ),
    "security",
  );
  for (const area of EXAM_AREAS)
    assert.ok(
      POSTER_COLUMNS.some((column) => column.areas.includes(area)),
      `${area} has no poster column`,
    );
});

test("a certification the overlay places after another follows it in that one's family", () => {
  const cell = [tile("AZ-700"), tile("AI-200"), tile("AZ-104"), tile("AZ-140")];
  const codes = (overlay) =>
    orderCell(cell, overlay).map((family) =>
      family.map((cert) => cert.exams[0].code),
    );
  assert.deepEqual(codes({}), [["AI-200"], ["AZ-104", "AZ-140", "AZ-700"]]);
  assert.deepEqual(codes({ posterAfter: { "ai-200": "az-104" } }), [
    ["AZ-104", "AI-200", "AZ-140", "AZ-700"],
  ]);
  // The one it follows is not in the cell: it stays where its own code puts it.
  assert.deepEqual(codes({ posterAfter: { "ai-200": "az-999" } }), [
    ["AI-200"],
    ["AZ-104", "AZ-140", "AZ-700"],
  ]);
});

test("a cell keeps exam families together, with each Expert after its prerequisite", () => {
  const families = orderCell([
    tile("AZ-700"),
    tile("AZ-400", { tier: "expert", prerequisites: [{ code: "AZ-104" }] }),
    tile("DP-300"),
    tile("AZ-104"),
    tile("AZ-305", { tier: "expert", prerequisites: [{ code: "AZ-104" }] }),
    tile("AI-500", { tier: "expert" }),
    tile("AI-103"),
    tile("MD-102", { area: "microsoft365" }),
    tile("MS-700", { area: "microsoft365" }),
  ]);
  assert.deepEqual(
    families.map((family) => family.map((cert) => cert.exams[0].code)),
    [
      ["AI-103", "AI-500"],
      ["AZ-104", "AZ-305", "AZ-400", "AZ-700"],
      ["DP-300"],
      ["MD-102", "MS-700"],
    ],
  );
});

test("an Office certification that counts toward no combined one stands apart from those that do", () => {
  const office = (code, rest) => tile(code, { area: "office", ...rest });
  const families = orderCell([
    office("MO-220"),
    office("MO-111", { tier: "expert", qualifiesToward: ["both-experts"] }),
    office("MO-210", { qualifiesToward: ["both"] }),
    office("MO-110", { qualifiesToward: ["both"] }),
    office("MO-110", {
      slug: "both",
      exams: [{ code: "MO-110" }, { code: "MO-210" }],
      prerequisiteCertifications: ["mo-110", "mo-210"],
    }),
  ]);
  assert.deepEqual(
    families.map((family) => family.map((cert) => cert.slug)),
    [["mo-110", "mo-210", "both"], ["mo-111"], ["mo-220"]],
  );
});

test("families are packed into stacks without splitting one when a little more height avoids it", () => {
  const codes = (stacks) =>
    stacks.map((stack) => stack.map((cert) => cert.exams[0].code));
  const family = (prefix, count) =>
    Array.from({ length: count }, (_, index) =>
      tile(`${prefix}-${100 + index}`),
    );
  // 4 + 6 + 6 + 1 tiles in 4 stacks: one family per stack.
  assert.deepEqual(
    codes(
      packTracks(
        [family("AI", 4), family("AZ", 6), family("DP", 6), family("PL", 1)],
        4,
      ),
    ).map((stack) => stack.length),
    [4, 6, 6, 1],
  );
  // More tiles than fit without splitting: the tallest family is split, never the order.
  const stacks = codes(
    packTracks([family("AB", 8), family("MB", 6), family("MS", 3)], 4),
  );
  assert.ok(stacks.length <= 4);
  assert.deepEqual(
    stacks.flat(),
    [...family("AB", 8), ...family("MB", 6), ...family("MS", 3)].map(
      (cert) => cert.exams[0].code,
    ),
  );
  assert.deepEqual(packTracks([], 4), []);
});

test("the real poster places every certification once and matches Microsoft's poster where it should", () => {
  const { certifications } = realMap();
  const { groups, rows, columns, cells, bridges, problems } = buildPoster(
    certifications,
    certPosterOverlay,
  );
  assert.deepEqual(problems, []);
  // The solution-area headings span exactly their columns.
  for (const group of groups)
    assert.equal(
      group.span,
      columns.filter((column) => column.group === group.id).length,
    );
  const placed = new Map();
  for (const row of POSTER_ROWS)
    for (const column of columns) {
      const stacks = cells[`${row.id}|${column.id}`];
      assert.ok(
        stacks.length <= column.tracks,
        `${row.id}|${column.id}: ${stacks.length} stacks`,
      );
      for (const cert of stacks.flat()) {
        assert.ok(!placed.has(cert.slug), `${cert.slug} placed twice`);
        placed.set(cert.slug, `${row.id}|${column.id}`);
      }
    }
  for (const bridge of bridges)
    for (const cert of bridge.certs) {
      assert.ok(!placed.has(cert.slug), `${cert.slug} placed twice`);
      placed.set(cert.slug, `${bridge.row}|${bridge.left}+${bridge.right}`);
    }
  assert.equal(placed.size, certifications.length);
  assert.ok(rows.length > 0 && columns.length > 0);
  const at = (code) =>
    placed.get(
      certifications.find((cert) =>
        cert.exams.some((exam) => exam.code === code),
      ).slug,
    );
  assert.equal(at("AZ-900"), "fundamentals|azure-infrastructure");
  assert.equal(at("AZ-104"), "associate|azure-infrastructure");
  assert.equal(at("AZ-305"), "expert|azure-infrastructure");
  // Tiles across the line between two columns (overlay posterBridges).
  assert.equal(at("AZ-401"), "expert|azure-infrastructure+azure-ai");
  assert.equal(at("AI-200"), "associate|azure-infrastructure");
  assert.equal(at("DP-800"), "associate|azure-ai+azure-data");
  assert.equal(at("AZ-140"), "specialty|azure-infrastructure");
  assert.equal(at("AI-500"), "expert|azure-ai");
  assert.equal(at("DP-420"), "associate|azure-ai+azure-data");
  assert.equal(at("MS-700"), "associate|microsoft365");
  assert.equal(at("PL-900"), "fundamentals|power");
  assert.equal(at("PL-300"), "associate|power");
  assert.equal(at("MB-820"), "associate|dynamics");
  // The AB certifications go to the product family they certify (overlay posterColumns).
  assert.equal(at("AB-900"), "fundamentals|microsoft365");
  assert.equal(at("AB-650"), "associate|microsoft365+aibusiness");
  assert.equal(at("AB-400"), "associate|power");
  assert.equal(at("AB-620"), "associate|aibusiness");
  assert.equal(at("AB-330"), "associate|dynamics");
  assert.equal(at("AB-100"), "expert|aibusiness");
  assert.equal(at("AB-730"), "business|aibusiness");
  assert.equal(at("SC-100"), "expert|security");
  assert.equal(at("GH-900"), "fundamentals|github");
  assert.equal(at("GH-500"), "specialty|github");
  assert.equal(at("GH-700"), "specialty|github");
  assert.equal(at("MO-210"), "business|office");
  assert.equal(at("MO-211"), "business|office");
});

test("a bridge must join two neighbouring poster columns", () => {
  const cert = (slug, code) => ({
    slug,
    area: "azure",
    tier: "associate",
    exams: [{ code }],
  });
  const certs = [cert("a", "AZ-1"), cert("b", "AI-1"), cert("c", "DP-1")];
  const good = buildPoster(certs, {
    posterBridges: { b: ["azure-ai", "azure-infrastructure"] },
  });
  assert.deepEqual(good.problems, []);
  assert.deepEqual(
    good.bridges.map((bridge) => [bridge.row, bridge.left, bridge.right]),
    [["associate", "azure-infrastructure", "azure-ai"]],
  );
  assert.ok(
    !good.cells["associate|azure-ai"].flat().some((c) => c.slug === "b"),
  );
  const bad = buildPoster(certs, {
    posterBridges: { b: ["azure-infrastructure", "azure-data"] },
  });
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /two neighbouring poster columns/);
});

test("Learn's retirement tables add the retired certifications and the earlier exams of the live ones", () => {
  const tracker = {
    certifications: [
      {
        slug: "fundamentals",
        title: "Microsoft Certified: Cloud Fundamentals",
        exams: ["AZ-901"],
      },
      {
        slug: "server",
        title: "Microsoft Certified: Server Administrator Associate",
        exams: ["AZ-802"],
      },
    ],
    exams: [],
  };
  const pages = new Map([
    ["AZ-901", { area: "azure", archived: false }],
    ["AZ-802", { area: "azure", archived: false }],
    ["AZ-900", { area: "azure", archived: true }],
    ["AZ-800", { area: "azure", archived: true }],
    ["AZ-204", { area: "azure", archived: true }],
  ]);
  const row = (fields) => ({ status: "retired", ...fields });
  const { certifications, problems } = buildCertPoster({
    tracker,
    pages,
    retiring: [
      {
        code: "AZ-800",
        retirementDate: "2026-09-30",
        replacementCode: "AZ-802",
      },
    ],
    retirements: [
      row({
        source: "credentials",
        kind: "certification",
        slug: "developer",
        name: "Microsoft Certified: Developer Associate",
        date: "2026-07-31",
      }),
      row({
        source: "credentials",
        kind: "certification",
        slug: "no-page",
        name: "Microsoft Certified: Gone Associate",
        date: "2026-06-30",
      }),
      row({
        source: "exams",
        kind: "exam",
        code: "AZ-204",
        slug: "developer",
        name: "Microsoft Certified: Developer Associate",
        date: "2026-07-31",
      }),
      row({
        source: "exams",
        kind: "exam",
        code: "DP-100",
        slug: "no-page",
        name: "Microsoft Certified: Gone Associate",
        date: "2026-06-30",
      }),
      // by title
      row({
        source: "exams",
        kind: "exam",
        code: "AZ-900",
        name: "Microsoft Certified: Cloud Fundamentals",
        date: "2026-06-30",
      }),
      // by the replacement exam
      row({
        source: "exams",
        kind: "exam",
        code: "AZ-800",
        name: "Microsoft Certified: Server Hybrid Administrator Associate",
        date: "2026-09-30",
      }),
      {
        source: "credentials",
        kind: "certification",
        status: "scheduled",
        slug: "later",
        name: "Microsoft Certified: Later Expert",
        date: "2027-02-01",
      },
    ],
  });
  assert.deepEqual(problems, []);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  // A retired certification needs a hub page for one of its exams; a scheduled one is not retired.
  assert.deepEqual([...bySlug.keys()].sort(), [
    "developer",
    "fundamentals",
    "server",
  ]);
  const developer = bySlug.get("developer");
  assert.equal(developer.retired, true);
  assert.equal(developer.retirementDate, "2026-07-31");
  assert.equal(developer.tier, "associate");
  assert.equal(developer.exams[0].retirementDate, "2026-07-31");
  assert.deepEqual(
    bySlug.get("fundamentals").earlierExams.map((exam) => exam.code),
    ["AZ-900"],
  );
  assert.equal(bySlug.get("fundamentals").retired, false);
  assert.deepEqual(
    bySlug
      .get("server")
      .earlierExams.map((exam) => [exam.code, exam.retirementDate]),
    [["AZ-800", "2026-09-30"]],
  );
});

test("every certification Learn retired in the last year is on the poster when the hub has one of its exams", () => {
  const { certifications } = realMap();
  const rows = readJson("src/data_files/retirement-schedule.json").rows;
  const pages = hubPages(root);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  for (const row of rows.filter(
    (r) =>
      r.source === "credentials" &&
      r.kind === "certification" &&
      r.status === "retired",
  )) {
    const codes = rows
      .filter((r) => r.source === "exams" && r.slug === row.slug && r.code)
      .map((r) => r.code);
    if (!codes.some((code) => pages.has(code))) continue;
    const cert = bySlug.get(row.slug);
    // The RETIRED badge is set by hand once Learn's table says so: until then the exam is still RETIRING.
    assert.ok(
      cert?.retired || cert?.exams.some((exam) => exam.status === "RETIRING"),
      `${row.name} is not on the poster as retired`,
    );
  }
  // Retired exams whose certification goes on with a newer exam are listed with it, while Learn lists them.
  for (const code of ["AI-900", "AZ-800", "AZ-801"])
    if (pages.has(code) && rows.some((row) => row.code === code))
      assert.ok(
        certifications.some((cert) =>
          cert.earlierExams.some((exam) => exam.code === code),
        ),
        `${code} is not an earlier exam of any certification`,
      );
});

// --- The tier of an exam, shared with the Certification Roadmap -------------------------------------------

test("an exam's tier is the poster row of its first live certification", () => {
  const cert = (slug, codes, extra = {}) => ({
    slug,
    area: "azure",
    tier: "associate",
    exams: codes.map((code) => ({ code })),
    ...extra,
  });
  const rows = posterRowsByExam(
    [
      cert("old-expert", ["XX-200"], { tier: "expert", retired: true }),
      cert("admin", ["XX-100", "XX-200"]),
      cert("mos", ["MO-999"], { area: "office", tier: "expert" }),
      cert("forced", ["XX-300"], { tier: "specialty" }),
    ],
    { posterRows: { forced: "business" } },
  );
  assert.equal(rows.get("XX-100"), "associate");
  assert.equal(
    rows.get("XX-200"),
    "associate",
    "a live certification wins over a retired one",
  );
  assert.equal(
    rows.get("MO-999"),
    "business",
    "the Office Specialist certifications are in Business",
  );
  assert.equal(rows.get("XX-300"), "business", "the overlay's row wins");
});

test("every exam page's How to Prepare card matches the poster row of its exam", () => {
  const rows = posterRowsByExam(realMap().certifications, certPosterOverlay);
  const cardFor = (row) =>
    row === "business"
      ? "business"
      : row === "fundamentals"
        ? "fundamentals"
        : "role-based";
  const wrong = [];
  for (const area of EXAM_AREAS) {
    const dir = join(root, "src/content/docs", area);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      const code = file.match(/^([A-Z]{2,3}-\d{3,4})\.mdx$/)?.[1];
      if (!code) continue;
      if (isPotentialExam(code)) continue; // on no certification, so in no row
      const source = readFileSync(join(dir, file), "utf8");
      if (/^draft:\s*true\s*$/m.test(source)) continue;
      const card = source.match(
        /href="\/certs\/prepare\/(business|fundamentals|role-based)\/"/,
      )?.[1];
      const row = rows.get(code);
      assert.ok(row, `${code} has no tier on the poster`);
      if (card !== cardFor(row))
        wrong.push(
          `${code}: How to Prepare card ${card ?? "(none)"}, poster row ${row}`,
        );
    }
  }
  assert.deepEqual(wrong, []);
});

// --- Certification prerequisites that share exams (overlay prerequisiteCertifications) -----------------------

test("the combined MOS certifications are earned by collecting the single ones, and each comes last in its level", () => {
  const { certifications, problems } = realMap();
  assert.deepEqual(problems, []);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  for (const [slug, parts] of Object.entries(
    certPosterOverlay.prerequisiteCertifications,
  )) {
    assert.deepEqual(bySlug.get(slug).prerequisiteCertifications, [...parts]);
    for (const part of parts)
      assert.ok(
        bySlug.get(part).qualifiesToward.includes(slug),
        `${part} does not count toward ${slug}`,
      );
  }
  const associate = "microsoft-office-specialist-associate-m365-apps";
  const expert = "microsoft-office-specialist-expert-m365-apps";
  assert.ok(bySlug.get(expert).prerequisiteCertifications.includes(associate));
  const poster = buildPoster(certifications, certPosterOverlay);
  const stacks = poster.cells["business|office"].map((stack) =>
    stack.map((cert) => cert.slug),
  );
  const level = (slug) => [
    ...certPosterOverlay.prerequisiteCertifications[slug].filter(
      (part) => part !== associate,
    ),
    slug,
  ];
  const levels = [level(associate), level(expert)];
  assert.deepEqual(
    stacks.flat().slice(0, levels.flat().length),
    levels.flat(),
    "the Associate level, then the Expert level, and what counts toward neither (Excel for accounting) after them",
  );
  for (const slugs of levels)
    assert.ok(
      stacks.some((stack) => slugs.every((slug) => stack.includes(slug))),
      `${slugs.at(-1)}: its level is torn apart`,
    );
  for (const slug of stacks.flat().slice(levels.flat().length))
    assert.deepEqual(bySlug.get(slug).qualifiesToward, [], slug);
});

test("a certification prerequisite that names a certification the poster does not have is a problem", () => {
  const { problems } = buildCertPoster({
    tracker: {
      certifications: [
        { slug: "first", title: "First Associate", exams: ["XX-100"] },
      ],
    },
    pages: new Map([
      ["XX-100", { area: "azure", archived: false, name: "First" }],
    ]),
    overlay: {
      prerequisiteCertifications: { first: ["ghost"], nowhere: ["first"] },
    },
  });
  assert.ok(
    problems.some((p) => /names "ghost"/.test(p)),
    problems.join("\n"),
  );
  assert.ok(problems.some((p) => /"nowhere" is not a certification/.test(p)));
});

// --- Replacements --------------------------------------------------------------------------------------------

test("a retiring or retired certification leads to the certification of its replacement exam", () => {
  const { certifications, problems } = realMap();
  assert.deepEqual(problems, []);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  const onPoster = new Set(
    certifications.flatMap((cert) => cert.exams.map((exam) => exam.code)),
  );
  const replaced = Object.fromEntries(
    certifications
      .filter((cert) => cert.replacedBy.length)
      .map((cert) => [
        cert.exams.map((exam) => exam.code).join("+"),
        cert.replacedBy.map((slug) => bySlug.get(slug).exams[0].code),
      ]),
  );
  for (const [from, to] of [
    ["AZ-204", "AI-200"],
    ["AZ-500", "SC-500"],
    ["AI-102", "AI-103"],
    ["PL-200", "AB-410"],
    ["MB-280", "AB-210"],
    ["AZ-400", "AZ-401"],
    ["MS-102", "AB-650"],
    ["MB-330", "AB-330"],
  ])
    // Learn's tables, and so the poster, drop a certification about a year after it retired.
    if (onPoster.has(from))
      assert.deepEqual(replaced[from], [to], `${from} → ${to}`);
  // Microsoft named no direct replacement for these.
  for (const code of ["MB-240", "PL-500", "PL-600"])
    assert.equal(replaced[code], undefined);
  for (const cert of certifications)
    for (const slug of cert.replacedBy) {
      assert.ok(
        !bySlug.get(slug).retired,
        `${cert.slug} leads to a retired certification`,
      );
      assert.ok(bySlug.get(slug).replaces.includes(cert.slug));
    }
});

test("a replacement that names an exam without a hub page is a problem", () => {
  const { problems } = buildCertPoster({
    tracker: {
      certifications: [{ slug: "a", title: "A Associate", exams: ["XX-100"] }],
    },
    pages: new Map([["XX-100", { area: "azure", archived: false, name: "A" }]]),
    overlay: { replacements: { "XX-100": "XX-999" } },
  });
  assert.ok(
    problems.some((p) => /XX-100 → XX-999/.test(p)),
    problems.join("\n"),
  );
});

test("the partner guide's designation tabs give each exam its designations", () => {
  const guide = [
    "## Partner designations",
    "### Designation requirements by solution area",
    "<Tabs>",
    '  <TabItem label="Cloud & AI">',
    "    <Tabs>",
    '      <TabItem label="Infrastructure">',
    "        <Tabs>",
    '          <TabItem label="Enterprise">',
    "            - Intermediate required certification: 0 points",
    "            Required (mandatory, no points):",
    "            - 2+ people: [Azure Administrator Associate](/certs/azure/az-104/)",
    "            Scored (4 points per person):",
    "            - [Azure Network Engineer Associate](/certs/azure/az-700/)",
    "            - Windows Server Hybrid Administrator Associate ([AZ-800](/certs/archive/azure/az-800/) and [AZ-801](/certs/archive/azure/az-801/)) *(retired September 30, 2026)*",
    "          </TabItem>",
    '          <TabItem label="SMB">',
    "            Scored (4 points per person):",
    "            - [Azure Administrator Associate](/certs/azure/az-104/)",
    "          </TabItem>",
    "        </Tabs>",
    "      </TabItem>",
    "    </Tabs>",
    "  </TabItem>",
    '  <TabItem label="Modern Work">',
    "    **Intermediate certifications** (max 10 points from 4 people):",
    "    - Dynamics 365 Business Central Developer Associate",
    "    - [Microsoft 365 Certified: Teams Administrator Associate](/certs/microsoft365/ms-700/)",
    "  </TabItem>",
    "</Tabs>",
    "## Next section",
    "- [Not a designation](/certs/azure/az-900/)",
  ].join("\n");
  const { byCode, byName } = partnerDesignations(guide);
  // Required in the Enterprise tab: required for the designation, whatever the SMB tab says.
  assert.deepEqual(byCode.get("AZ-104"), [
    { designation: "Infrastructure", required: true },
  ]);
  assert.deepEqual(byCode.get("AZ-700"), [
    { designation: "Infrastructure", required: false },
  ]);
  // A certification of two exams (both linked) and an archived page count.
  assert.ok(byCode.has("AZ-800") && byCode.has("AZ-801"));
  // A list under an "Intermediate certifications" heading counts; an unlinked one by its name.
  assert.deepEqual(byCode.get("MS-700"), [
    { designation: "Modern Work", required: false },
  ]);
  assert.deepEqual(
    byName.get(
      partnerName(
        "Microsoft Certified: Dynamics 365 Business Central Developer Associate",
      ),
    ),
    [{ designation: "Modern Work", required: false }],
  );
  // The lines outside the designation tabs, and the point summaries, are not certifications.
  assert.equal(byCode.has("AZ-900"), false);
  assert.equal(
    [...byName.keys()].some((name) => /points/.test(name)),
    false,
  );
});

test("certifications carry the partner designations the hub's partner guide lists", () => {
  const { certifications } = loadCertPoster();
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  const designations = (code) =>
    certifications
      .find((cert) => cert.exams.some((exam) => exam.code === code))
      ?.partner.map((entry) => entry.designation)
      .sort() ?? [];
  assert.deepEqual(designations("AZ-104"), [
    "Data and AI",
    "Digital and App Innovation",
    "Infrastructure",
  ]);
  assert.ok(
    certifications
      .find((cert) => cert.exams.some((exam) => exam.code === "AZ-104"))
      .partner.every((entry) => entry.required),
  );
  assert.deepEqual(designations("SC-401"), ["Security"]);
  assert.deepEqual(designations("MS-700"), ["Modern Work"]);
  // Named in the guide without a link: matched by the certification's name.
  assert.deepEqual(designations("MB-820"), ["Business Applications"]);
  // Through an earlier exam: Windows Server Hybrid Administrator counts with AZ-800 and AZ-801.
  assert.deepEqual(designations("AZ-802"), ["Infrastructure"]);
  // Not in any designation.
  assert.deepEqual(designations("AZ-900"), []);
  assert.ok(bySlug.size > 0);
});

test("certNextSteps turns the roadmap's next exams into certifications", () => {
  const certifications = [
    { slug: "fundamentals", exams: [{ code: "XX-900" }] },
    { slug: "admin", exams: [{ code: "XX-104" }] },
    { slug: "architect", exams: [{ code: "XX-305" }] },
    { slug: "combined", exams: [{ code: "XX-104" }, { code: "XX-305" }] },
    { slug: "gone", retired: true, exams: [{ code: "XX-200" }] },
  ];
  const next = certNextSteps(certifications, {
    "XX-900": {
      label: "Role-based exams",
      summary: "Start with XX-104 (XX-900 is optional):",
      exams: ["XX-104", "XX-200"],
      after: [
        {
          label: "Then take (Expert)",
          summary: "XX-305 needs XX-104 first.",
          exams: ["XX-305", "XX-900"],
        },
      ],
    },
    "XX-104": { exams: ["XX-305"] },
  });
  // A combined certification that leads beyond its parts keeps those steps, one group per level.
  const outer = certNextSteps(
    [
      { slug: "word", exams: [{ code: "XX-110" }] },
      { slug: "excel", exams: [{ code: "XX-210" }] },
      { slug: "slides", exams: [{ code: "XX-310" }] },
      {
        slug: "both",
        exams: [{ code: "XX-110" }, { code: "XX-210" }],
      },
    ],
    {
      "XX-110": { label: "Next step", level: 2, exams: ["XX-210", "XX-310"] },
      "XX-210": { label: "Next step", level: 2, exams: ["XX-110", "XX-310"] },
    },
  );
  assert.deepEqual(outer.both, [
    { label: "Next step", level: 2, direct: true, slugs: ["slides"] },
  ]);
  // An exam stands for its most specific live certification; a retired one and the certification
  // itself are left out; a stage without a label gets one; the other certifications an
  // explanation names (not the certification itself) are kept as mentioned.
  assert.deepEqual(next.fundamentals, [
    {
      label: "Role-based exams",
      summary: "Start with XX-104 (XX-900 is optional):",
      direct: true,
      slugs: ["admin"],
    },
    {
      label: "Then take (Expert)",
      summary: "XX-305 needs XX-104 first.",
      direct: false,
      slugs: ["architect"],
      mentioned: ["admin"],
    },
  ]);
  assert.deepEqual(next.admin, [
    { label: "Next steps", direct: true, slugs: ["architect"] },
  ]);
  // A certification of several exams gathers their steps without its own parts: XX-104 leads to XX-305,
  // which is one of its exams, so nothing is left.
  assert.equal(next.combined, undefined);
  assert.equal(next.architect, undefined);
  assert.equal(next.gone, undefined);
});

test("every next step of the roadmap is a certification on the poster", () => {
  const { certifications } = realMap();
  const roadmap = readRoadmap(root);
  const onMap = new Set(
    certifications.flatMap((cert) =>
      cert.retired ? [] : cert.exams.map((exam) => exam.code),
    ),
  );
  const missing = Object.entries(roadmap.nextSteps ?? {}).flatMap(
    ([code, entry]) =>
      [...entry.exams, ...(entry.after ?? []).flatMap((stage) => stage.exams)]
        .filter((next) => !onMap.has(next))
        .map((next) => `${code} -> ${next}`),
  );
  assert.deepEqual(missing, []);
  const next = certNextSteps(certifications, roadmap.nextSteps);
  // Examples, on the frozen data of helpers/cert-sample.mjs: each step keeps the interest of its
  // relationship, read the way the step goes.
  const interestOf = (from, to) =>
    (sampleNextSteps[from] ?? []).find((group) => group.slugs.includes(to))
      ?.interests?.[to];
  assert.equal(
    interestOf("azure-administrator", "azure-network-engineer-associate"),
    "networking",
  );
  assert.equal(
    interestOf("azure-network-engineer-associate", "azure-administrator"),
    "Azure administration",
  );
  // The panel shows a button for every certification a stage lists or its explanation names, so
  // the text names no exam without one, whatever the visitor holds, plans or hides.
  const codesOf = new Map(
    certifications.map((cert) => [
      cert.slug,
      cert.exams.map((exam) => exam.code),
    ]),
  );
  const unbuttoned = Object.entries(next).flatMap(([slug, groups]) =>
    groups.flatMap((group) => {
      const buttons = new Set(
        [...group.slugs, ...(group.mentioned ?? [])].flatMap(
          (other) => codesOf.get(other) ?? [],
        ),
      );
      return (group.summary?.match(/\b[A-Z]{2}-\d{3}\b/g) ?? [])
        .filter(
          (code) => !buttons.has(code) && !codesOf.get(slug).includes(code),
        )
        .map((code) => `${slug} / ${group.label}: ${code}`);
    }),
  );
  assert.deepEqual(unbuttoned, []);
  assert.deepEqual(
    sampleNextSteps["azure-administrator"].map((group) => [
      group.level,
      group.slugs,
    ]),
    [
      // the levels of the relationships: AZ-305 is the next step, AZ-401 and SC-500 strong follow-ons,
      // the others fit an interest
      [1, ["azure-solutions-architect"]],
      [
        2,
        [
          "agentic-devops-engineer-expert",
          "cloud-and-ai-security-engineer-associate",
        ],
      ],
      [
        3,
        [
          "azure-for-sap-workloads-specialty",
          "azure-virtual-desktop-specialty",
          "azure-network-engineer-associate",
          "windows-server-hybrid-administrator",
          "azure-database-administrator-associate",
          "azure-ai-cloud-developer-associate",
          "identity-and-access-administrator",
        ],
      ],
    ],
  );
});

test("a certification's focus note comes from the overlay and names a real certification", () => {
  const { certifications } = loadCertPoster(root);
  const cloudDeveloper = certifications.find(
    (cert) => cert.slug === "azure-ai-cloud-developer-associate",
  );
  assert.ok(cloudDeveloper);
  assert.match(cloudDeveloper.focus, /services that Azure applications run on/);
  for (const slug of [
    "azure-cosmos-db-developer-specialty",
    "developing-ai-enabled-database-solutions",
    "implementing-data-engineering-solutions-using-azure-databricks",
  ])
    assert.match(
      certifications.find((cert) => cert.slug === slug)?.focus ?? "",
      /mostly a data certification/,
    );
  // A retired certification carries none (it cannot be planned), also when the overlay still has one.
  for (const cert of certifications.filter((cert) => cert.retired))
    assert.equal(cert.focus, null, cert.slug);
});

test("every certification on the poster says what it is about", () => {
  const { certifications } = loadCertPoster(root);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  assert.ok(
    certifications.length > 60,
    `the poster has ${certifications.length} certifications`,
  );
  for (const cert of certifications.filter((cert) => !cert.retired)) {
    const focus = cert.focus ?? "";
    const code = cert.exams[0].code;
    // "<CODE> is <focus>." reads as a sentence: it starts in lower case, ends without a full
    // stop (the page adds it) and is long enough to say something.
    assert.ok(
      focus.length > 25,
      `${code}: "${cert.slug}" needs a sentence of what it is about, under focus in src/data_files/cert-poster-overlay.mjs`,
    );
    assert.match(focus, /^[a-z]/, `${code}: starts in lower case`);
    assert.ok(!focus.endsWith("."), `${code}: no full stop at the end`);
    assert.ok(!/undefined|\{|\}/.test(focus), `${code}: ${focus}`);
  }
  // A description belongs to a certification that exists.
  for (const slug of Object.keys(certPosterOverlay.focus ?? {}))
    assert.ok(bySlug.has(slug), `focus names a certification: ${slug}`);
});

test("the Markdown copy of the page lists what the page lists", async () => {
  const { certifications } = realMap();
  const live = certifications.filter((cert) => !cert.retired);
  const outline = posterOutline(realMap(), certPosterOverlay);
  // Column, type, certification: the same as in the page's list for phones.
  const listed = outline.map((column) => [
    column.text,
    column.children.map((row) => [
      row.text,
      row.children.map((cert) => cert.text),
    ]),
  ]);
  assert.deepEqual(
    listed,
    posterList(buildPoster(live, certPosterOverlay)).map(({ column, rows }) => [
      column.name,
      rows.map(({ row, certs }) => [row.name, certs.map(({ name }) => name)]),
    ]),
  );
  // Every certification that can still be earned is on it, with a link to each of its exams, and no retired one.
  const items = outline.flatMap(({ children }) =>
    children.flatMap((row) => row.children),
  );
  assert.deepEqual(
    [...new Set(items.map((item) => item.text))].sort(),
    live.map((cert) => cert.name).sort(),
  );
  for (const cert of live)
    assert.deepEqual(
      items
        .find((item) => item.text === cert.name)
        .children.flatMap(({ href }) => href ?? []),
      cert.exams.map((exam) => exam.href),
    );
  const copy = await serializeMdx("<CertificationPoster />\n");
  assert.doesNotMatch(copy, /undefined|null|\[object|CertificationPoster/);
  for (const { text } of items) assert.ok(copy.includes(`* ${text}\n`), text);
});

test("a certification of the Markdown copy says when its exam retires and what it needs", () => {
  const lines = (code, today) =>
    posterOutline(
      {
        certifications: sampleCertifications,
        unplaced: [{ code: "ZZ-100", name: "", href: "/zz/", status: "BETA" }],
      },
      certPosterOverlay,
      today,
    )
      .flatMap((column) => column.children)
      .flatMap((row) => row.children ?? [row])
      .find((cert) =>
        (cert.children ?? [cert]).some((item) => item.text.startsWith(code)),
      );
  const texts = (item) => (item.children ?? [item]).map(({ text }) => text);
  assert.deepEqual(texts(lines("AZ-305")), [
    "AZ-305: Designing Microsoft Azure Infrastructure Solutions",
    "Prerequisite: this certification, still active: Azure Administrator Associate (AZ-104)",
  ]);
  const needs =
    "Prerequisite: at least one of these certifications, still active: Azure Administrator Associate (AZ-104), ";
  for (const [today, word] of [
    ["2026-12-26", "retires"],
    ["2027-02-02", "retired"],
  ])
    assert.deepEqual(texts(lines("AZ-400", today)), [
      `AZ-400: Designing and Implementing Microsoft DevOps Solutions (${word} February 1, 2027, replaced by AZ-401)`,
      `${needs}Azure Developer Associate (AZ-204, retired)`,
    ]);
  assert.deepEqual(texts(lines("AZ-401")), [
    "AZ-401: Designing and Implementing Microsoft Agentic DevOps Solutions (beta)",
    `${needs}GitHub Copilot (GH-300)`,
  ]);
  // An exam that Microsoft lists under no certification yet: the page has a list of its own for it.
  assert.deepEqual(texts(lines("ZZ-100")), ["ZZ-100 (beta)"]);
  // A certification that is earned by collecting others needs all of them.
  const combined = posterOutline(
    { certifications: sampleCertifications },
    certPosterOverlay,
  )
    .flatMap((column) => column.children)
    .flatMap((row) => row.children)
    .find((cert) => cert.children.filter((item) => item.href).length > 1);
  assert.match(
    combined.children.at(-1).text,
    /^Prerequisite: all of these certifications, still active: .+, .+/,
  );
});

test("the icons of a certification's details have their drawing on the page", () => {
  // astro-icon draws an icon once, where the page uses it first, and points at that drawing everywhere else. A
  // drawing inside a <template> is not on the page, and an is:inline icon counts as the first use without leaving a
  // drawing: either way every other use of the icon (the page's Ask AI and Share menus) stays empty.
  const source = readFileSync(
    join(root, "src/components/CertificationPoster.astro"),
    "utf8",
  );
  const template = /<template\b[^]*?<\/template>/g;
  const inside = [...source.matchAll(template)].map(([text]) => text).join("");
  const outside = source.replace(template, "");
  assert.doesNotMatch(inside, /<Icon\b/);
  assert.doesNotMatch(source, /<Icon\b[^>]*\bis:inline\b/);
  const pointedAt = [...inside.matchAll(/<use href="#ai:([^"]+)"/g)];
  assert.ok(pointedAt.length > 0, "no icon found in a template");
  for (const [, name] of pointedAt)
    assert.ok(outside.includes(`<Icon name="${name}" />`), name);
});
