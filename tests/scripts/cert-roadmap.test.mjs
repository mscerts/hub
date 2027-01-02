import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import { certificationRequirements } from "../../src/data_files/related-certs.ts";
import {
  COMBINED_PANEL_ID,
  COMPLETED_ITEM_ID,
  COMPLETED_JUMP_STEP,
  buildNextStepTabs,
  buildPrerequisiteGroups,
  combinedLabels,
  foldOptional,
  heldWithImplied,
  idFromHash,
  isRedundantFundamentals,
  mergeResultSpecs,
  nextWizardState,
  resultsFromHash,
  stepNotes,
  toggleSelection,
  trailTo,
  validFrames,
  visitedStepsForResults,
} from "../../src/utils/cert-roadmap-nav.mjs";
import {
  NEW_BADGE_DAYS,
  examStatuses,
} from "../../src/data_files/exam-status.mjs";
import {
  BETA_EXAM_NOTE,
  CERTIFICATION_POSTER_HREF,
  EXAM_TIER_NAMES,
  activePrerequisitesMap,
  certificationPosterHref,
  certificationTitles,
  describeExam,
  examAreaOf,
  examCodesOf,
  examHref,
  examTiers,
  heldResultId,
  panelId,
  reachableIds,
  readPlan,
  readRelations,
  readRoadmap,
  resultStages,
  roadmapOutline,
  roadmapProblems,
  withHeldResults,
  withTitles,
} from "../../src/utils/cert-roadmap.mjs";
import { readRetiredExamCodes } from "../../src/utils/measureup-bundles.mjs";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import {
  posterColumn,
  posterRow,
  posterRowsByExam,
} from "../../src/utils/cert-poster.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { serializeMdx } from "../../src/utils/markdown/serializeMdx.ts";
import {
  UNSURE_LABEL,
  nextCandidates,
} from "../../src/utils/cert-roadmap-one.mjs";
import { interestFor } from "../../src/utils/cert-relations.mjs";
import {
  samplePlan,
  samplePrerequisites,
  sampleRoadmap,
  sampleTiers,
} from "./helpers/cert-sample.mjs";

const root = resolve(import.meta.dirname, "../..");
// the learning plan; the short route in front of it (readRoadmap) has its own tests at the end of this file
const roadmap = readPlan(root);
const fullRoadmap = readRoadmap(root);
// the data file as it is written, without the results readRoadmap derives from it
const dataFile = JSON.parse(
  readFileSync(join(root, "src/data_files/cert-roadmap.json"), "utf8"),
);
const componentSource = readFileSync(
  join(root, "src/components/CertRoadmap.astro"),
  "utf8",
);
const tiers = examTiers(examCodesOf(roadmap), root);
const prereqMap = activePrerequisitesMap(root);
/** What Microsoft records for each Expert, also while a prerequisite is being retired (it counts until then). */
const recordedPrereqs = Object.fromEntries(
  certificationRequirements.map(({ expert, prerequisites }) => [
    expert,
    { hubExams: prerequisites, single: prerequisites.length === 1 },
  ]),
);
const mergeOf = ({ results, nextSteps }, tiers, prereqs) => {
  const specs = new Map(Object.entries(results));
  return (ids, visitedSteps = []) =>
    mergeResultSpecs(ids, specs, {
      visitedSteps,
      nextSteps,
      tiers,
      prereqs,
    });
};
const merge = mergeOf(roadmap, tiers, prereqMap);
// Tests that show a rule on certain certifications ("after AZ-104 comes AZ-305") read the frozen data of
// helpers/cert-sample.mjs, so that a changed level or label, or a retirement, does not fail them. The rules
// themselves are checked on the live data.
const example = samplePlan;
const mergeExample = mergeOf(example, sampleTiers, samplePrerequisites);
/** The results of the held-certification planner, in the order of its checklists. */
const heldResultIds = Object.entries(roadmap.steps)
  .filter(([id]) => id.startsWith("certified-"))
  .flatMap(([, step]) => step.answers.map((answer) => answer.next))
  .filter((id) => roadmap.results[id]?.heldExam);

const retiringCodes = () => {
  const tracker = JSON.parse(
    readFileSync(join(root, "src/data_files/retiring-exams.json"), "utf8"),
  );
  return new Set((tracker.exams ?? []).map((entry) => entry.code));
};
const statusTextOf = (code) =>
  Object.values(examStatuses).find((area) => code in area)?.[code]?.text;

test("the roadmap is sound: every answer leads somewhere, nothing is unreachable, no path loops", () => {
  assert.deepEqual(roadmapProblems(roadmap), []);
});

test("a direct step into an Expert comes from an exam that meets its prerequisite", () => {
  // cert-relations.json: levels 1 and 2 are direct steps. An Expert is one only for the holder of a
  // prerequisite (an Expert with a single prerequisite counts as holding it too, heldWithImplied).
  const wrong = [];
  for (const [code, entry] of Object.entries(roadmap.nextSteps)) {
    const holds = heldWithImplied([code], recordedPrereqs);
    for (const stage of [entry, ...(entry.after ?? [])])
      for (const exam of stage.exams)
        if (
          tiers[exam] === "expert" &&
          stage.level <= 2 &&
          recordedPrereqs[exam] &&
          !recordedPrereqs[exam].hubExams.some((option) => holds.has(option))
        )
          wrong.push(`${code}: ${exam} at level ${stage.level}`);
  }
  assert.deepEqual(
    wrong,
    [],
    "lower the level of the step in cert-relations.json (3 or below), or step to the prerequisite",
  );
});

test("next steps come from cert-relations.json: each stage is one level, its exams ranked, each with its text", () => {
  const relations = readRelations(root);
  for (const [code, entry] of Object.entries(roadmap.nextSteps)) {
    const stages = [entry, ...(entry.after ?? [])];
    const levels = stages.map((stage) => stage.level);
    assert.deepEqual(
      levels,
      [...levels].sort((a, b) => a - b),
      code,
    );
    assert.equal(new Set(levels).size, levels.length, code);
    for (const stage of stages) {
      assert.equal(stage.label, relations.levels[stage.level].name, code);
      assert.match(stage.summary, /:$/, code);
      assert.deepEqual(
        stage.steps.map((step) => step.exam),
        stage.exams,
        code,
      );
      for (const step of stage.steps) assert.ok(step.text.trim(), code);
    }
  }
  // the buttons to a question are the only next-step data the roadmap file keeps
  assert.equal(dataFile.nextSteps, undefined);
  for (const code of Object.keys(dataFile.nextStepButtons))
    assert.ok(roadmap.nextSteps[code]?.to, code);
});

test("a rank counts both ways of a two-way relationship, as in the mega diagram", () => {
  // DP-300 → DP-800 is two-way with rank 1, DP-800 → AI-200 has rank 2: after DP-800, DP-300 comes first
  assert.deepEqual(example.nextSteps["DP-800"].exams, ["DP-300", "AI-200"]);
});

test("a step says what to take first: the relationship's own advice, the Expert rule or the area's gateway", () => {
  const stepOf = (from, to) => {
    const entry = example.nextSteps[from];
    return [entry, ...(entry.after ?? [])]
      .flatMap((stage) => stage.steps)
      .find((step) => step.exam === to);
  };
  // a firm advice written on the relationship, with its own words
  const firm = stepOf("SC-900", "SC-500").first;
  assert.deepEqual(
    [firm.exams, firm.firm, firm.any],
    [["AZ-104"], true, false],
  );
  assert.match(
    firm.text,
    /^Take AZ-104 first\. SC-500 is about securing Azure/,
  );
  // the gateway of the target's area, softly, for a step from Fundamentals or from another area
  const soft = stepOf("AB-900", "MD-102").first;
  assert.deepEqual([soft.exams, soft.firm], [["AB-650"], false]);
  assert.equal(
    soft.text,
    "Possible directly, but recommended to take AB-650 first.",
  );
  assert.deepEqual(stepOf("AZ-900", "AZ-700").first.exams, ["AZ-104"]);
  // the way back of a two-way relationship gets the area's rule too (MD-102 ↔ SC-300)
  assert.deepEqual(stepOf("SC-300", "MD-102").first.exams, ["AB-650"]);
  // none from the gateway itself, inside the area, to an exception, or where the relationship switches it off
  assert.equal(stepOf("AZ-104", "SC-500").first, undefined);
  assert.equal(stepOf("AZ-104", "AZ-700").first, undefined);
  assert.equal(stepOf("AZ-900", "AI-200").first, undefined);
  assert.equal(stepOf("AZ-900", "AZ-802").first, undefined);
  assert.equal(stepOf("AB-650", "MD-102").first, undefined);
  // the advice is left out for a visitor who holds what it names
  assert.match(
    stepNotes(example.nextSteps, "SC-900", ["SC-500"])[0].first,
    /^Take AZ-104 first/,
  );
  assert.equal(
    stepNotes(example.nextSteps, "SC-900", ["SC-500"], ["AZ-104"])[0].first,
    undefined,
  );
});

test("a result that recommends an exam behind an area's gateway recommends the gateway too", () => {
  // cert-relations.json's areas: AZ-104 before the rest of Azure Infrastructure, AB-650 before the
  // Microsoft 365 workload exams. A result for an area of interest lists the gateway with the exam, so the
  // roadmap and the poster link it hands over do not skip it (a holder of the gateway uses the planner).
  const { areas } = JSON.parse(
    readFileSync(join(root, "src/data_files/cert-relations.json"), "utf8"),
  );
  const certifications = loadCertPoster(root).certifications;
  const certOf = new Map();
  for (const cert of certifications)
    for (const exam of cert.exams)
      if (!cert.retired && !certOf.has(exam.code)) certOf.set(exam.code, cert);
  const columnsOf = (cert) =>
    certPosterOverlay.posterBridges?.[cert.slug] ?? [
      posterColumn(cert, certPosterOverlay),
    ];
  const missing = [];
  for (const [id, result] of Object.entries(roadmap.results)) {
    if (result.heldExam) continue;
    const codes = new Set(result.exams.map((exam) => exam.code));
    for (const exam of result.exams) {
      const cert = certOf.get(exam.code);
      if (!cert || exam.role !== "start") continue;
      // an Expert result shows its prerequisites in a section of its own
      if (
        ["fundamentals", "expert"].includes(posterRow(cert, certPosterOverlay))
      )
        continue;
      for (const [column, area] of Object.entries(areas))
        if (
          columnsOf(cert).includes(column) &&
          exam.code !== area.gateway &&
          !(area.exceptions ?? []).includes(exam.code) &&
          !codes.has(area.gateway)
        )
          missing.push(`${id}: ${exam.code} without ${area.gateway}`);
        // a gateway to start with beside the exam behind it comes first, and the stage says so
        else if (
          columnsOf(cert).includes(column) &&
          exam.code !== area.gateway &&
          !(area.exceptions ?? []).includes(exam.code) &&
          result.exams.find((other) => other.code === area.gateway)?.role ===
            "start" &&
          (!result.ordered || result.exams[0].code !== area.gateway)
        )
          missing.push(
            `${id}: ${area.gateway} is not first in an ordered result`,
          );
    }
  }
  assert.deepEqual(missing, []);
  assert.equal(
    resultStages(roadmap.results["r-azure-network"], roadmap.nextSteps)[0]
      .label,
    "Take these in order",
  );
});

test("a combined result folds its optional steps from level 3 on into a compact list", () => {
  const merged = mergeExample(["r-next-az-104", "r-next-sc-300"]);
  // the merged exams keep their level
  assert.equal(merged.exams.find((exam) => exam.code === "AZ-305").level, 1);
  const optional = merged.exams.filter((exam) => exam.role === "optional");
  assert.ok(optional.length >= 8);
  const { cards, more } = foldOptional(optional, example.nextSteps, [
    "AZ-104",
    "SC-300",
  ]);
  assert.deepEqual(cards, []);
  assert.equal(more.length, optional.length);
  assert.ok(more.every((step) => step.level >= 3));
  assert.equal(
    more.find((step) => step.exam === "AZ-700").interest,
    "networking",
  );
  // ordered by level; a step without an interest names its level; an exam without a level stays a card
  const steps = {
    "AA-100": {
      level: 3,
      label: "Fits your interest",
      exams: ["AA-300"],
      steps: [{ exam: "AA-300", text: "x", interest: "testing" }],
      after: [
        {
          level: 4,
          label: "Adjacent",
          exams: ["AA-400"],
          steps: [{ exam: "AA-400", text: "x" }],
        },
      ],
    },
  };
  assert.deepEqual(
    foldOptional(
      [
        { code: "AA-400", level: 4 },
        { code: "AA-200", level: 2 },
        { code: "AA-300", level: 3 },
        { code: "AA-500" },
      ],
      steps,
      ["AA-100"],
    ),
    {
      cards: ["AA-200", "AA-500"],
      more: [
        { exam: "AA-300", level: 3, interest: "testing" },
        { exam: "AA-400", level: 4, levelName: "Adjacent" },
      ],
    },
  );
});

test("a step names the interest it is for, read the way the step goes", () => {
  // "A / B": A from the relationship's from to its to, B on the way back; without a slash, both ways
  assert.equal(
    interestFor("networking / Azure administration", true),
    "networking",
  );
  assert.equal(
    interestFor("networking / Azure administration", false),
    "Azure administration",
  );
  assert.equal(
    interestFor("identity and the SOC", false),
    "identity and the SOC",
  );
  assert.equal(interestFor("", true), undefined);
  const interestOf = (from, to) =>
    [example.nextSteps[from], ...(example.nextSteps[from].after ?? [])]
      .flatMap((stage) => stage.steps)
      .find((step) => step.exam === to)?.interest;
  assert.equal(interestOf("AZ-104", "AZ-700"), "networking");
  assert.equal(interestOf("AZ-700", "AZ-104"), "Azure administration");
  assert.equal(interestOf("SC-300", "SC-200"), "identity and the SOC");
  assert.equal(interestOf("AZ-104", "AZ-305"), undefined);
  // and the note under the cards carries it
  assert.equal(
    stepNotes(example.nextSteps, "AZ-104", ["AZ-700"])[0].interest,
    "networking",
  );
  // a slash is only for a two-way relationship, which has a way back to read it on
  const relations = JSON.parse(
    readFileSync(join(root, "src/data_files/cert-relations.json"), "utf8"),
  ).relations;
  assert.deepEqual(
    relations
      .filter((rel) => rel.interest?.includes(" / ") && !rel.mutual)
      .map((rel) => rel.pair),
    [],
  );
});

test("a combined result recommends every level 1 and 2 step and makes the rest optional", () => {
  // AZ-104's best step is level 1, GH-900's level 2: both are recommended, and AZ-104's level 2 steps too
  const both = mergeExample([heldResultId("AZ-104"), heldResultId("GH-900")]);
  const role = (code) => both.exams.find((exam) => exam.code === code)?.role;
  for (const code of ["AZ-305", "AZ-401", "SC-500", "GH-100", "GH-300"])
    assert.equal(role(code), "start", code);
  for (const code of ["AZ-700", "GH-500", "GH-600"])
    assert.equal(role(code), "optional", code);
  // with no level 1 or 2 step anywhere, each entry's best stage stays recommended
  const third = mergeExample([heldResultId("SC-401"), heldResultId("AB-730")]);
  assert.ok(third.exams.some((exam) => exam.role === "start"));
});

test("roadmapProblems names what is wrong with a broken roadmap", () => {
  const broken = {
    start: "a",
    steps: {
      a: {
        question: "A?",
        answers: [
          { label: "to b", next: "b" },
          { label: "to nowhere", next: "missing" },
        ],
      },
      b: {
        question: "B?",
        answers: [
          { label: "back", next: "a" },
          { label: "result", next: "r" },
        ],
      },
      orphan: {
        question: "Orphan?",
        answers: [
          { label: "x", next: "r" },
          { label: "y", next: "r" },
        ],
      },
    },
    results: {
      r: { title: "R", summary: "S", exams: [] },
    },
  };
  const problems = roadmapProblems(broken).join("\n");
  assert.match(problems, /"missing" does not exist/);
  assert.match(problems, /loop: a -> b -> a/);
  assert.match(problems, /"orphan" cannot be reached/);
  assert.match(problems, /Result "r" names no exam and has no link/);
});

test("every exam the roadmap recommends has a page on the hub", () => {
  for (const code of examCodesOf(roadmap)) {
    const area = examAreaOf(code);
    assert.ok(area, `${code}: no area`);
    assert.ok(
      existsSync(join(root, "src", "content", "docs", area, `${code}.mdx`)),
      `${code} has no page under src/content/docs/${area}/`,
    );
    assert.equal(examHref(code), `/certs/${area}/${code.toLowerCase()}/`);
  }
});

test("no exam of the roadmap is retired, retiring, marked at risk or only considered by Microsoft", () => {
  const retired = readRetiredExamCodes(root);
  const retiring = retiringCodes();
  const flagged = new Set(
    Object.values(examStatuses).flatMap((area) =>
      Object.entries(area)
        .filter(([, status]) =>
          ["RETIRED", "RETIRING", "AT RISK", "POTENTIAL"].includes(status.text),
        )
        .map(([code]) => code),
    ),
  );
  for (const code of examCodesOf(roadmap)) {
    assert.ok(!retired.has(code), `${code} is retired`);
    assert.ok(!retiring.has(code), `${code} is retiring`);
    assert.ok(
      !flagged.has(code),
      `${code} has a retirement, at-risk or potential badge`,
    );
  }
});

test("the replacements are used, not the retired exams", () => {
  const codes = new Set(examCodesOf(roadmap));
  for (const code of [
    "PL-200",
    "PL-400",
    "AZ-204",
    "AZ-400",
    "MS-102",
    "MB-330",
  ])
    assert.ok(!codes.has(code), `${code} must not be recommended`);
  for (const code of [
    "AB-400",
    "AB-410",
    "AI-200",
    "AI-500",
    "AZ-401",
    "AB-650",
    "AB-330",
  ])
    assert.ok(codes.has(code), `${code} should be recommended`);
});

test("the fundamentals exams of the poster are all offered to someone who is not sure", () => {
  const unsure = roadmap.results["r-fund-unsure"].exams.map(
    (exam) => exam.code,
  );
  assert.deepEqual([...unsure].sort(), [
    "AB-900",
    "AI-901",
    "AZ-900",
    "DP-900",
    "GH-900",
    "PL-900",
    "SC-900",
  ]);
});

test("the areas of the first questions all lead somewhere", () => {
  for (const id of ["new-area", "pro-area"]) {
    const labels = roadmap.steps[id].answers.map((answer) => answer.label);
    for (const area of [
      "Azure",
      "Security",
      "Power Platform",
      "Dynamics 365",
      "GitHub",
      "Office apps",
    ])
      assert.ok(
        labels.some((label) => label.includes(area)),
        `${id} has no ${area}`,
      );
  }
});

test("the page shows every step and result as a section the answers can link to", () => {
  assert.match(componentSource, /idOf\(id\)/);
  assert.equal(panelId("x"), "roadmap-x");
  const page = readFileSync(
    join(root, "src/content/docs/guide/roadmap.mdx"),
    "utf8",
  );
  assert.match(page, /<CertRoadmap history \/>/);
  const sidebar = readFileSync(
    join(root, "src/data_files/docs-sidebar.ts"),
    "utf8",
  );
  assert.match(sidebar, /guide\/roadmap/);
});

test("the Markdown copy lists the roadmap as nested lists with links to the exam pages", async () => {
  const copy = await serializeMdx("<CertRoadmap />\n");
  assert.match(copy, /Why are you interested in Microsoft Certifications\?/);
  for (const code of examCodesOf(roadmap))
    assert.match(
      copy,
      new RegExp(`\\[${code}[^\\]]*\\]\\(${examHref(code)}\\)`),
    );
  // the next steps by level, each exam with the text of its relationship under it
  const plain = Object.values(roadmap.nextSteps).filter(
    ({ steps: [step] }) => !step.first && !step.interest,
  );
  assert.ok(plain.length > 0);
  for (const { label, summary, steps } of plain) {
    const [head, link, text] = copy
      .slice(copy.indexOf(`${label}: ${summary}\n`))
      .split("\n");
    assert.equal(head, `${label}: ${summary}`);
    assert.match(
      link,
      /^\s+\* \[[A-Z]{2}-\d{3}[^\]]*\]\(\/certs\/[a-z0-9/-]+\)$/,
    );
    assert.match(text, /^\s+\* \S/);
    assert.ok(copy.includes(steps[0].text));
  }
  assert.equal(roadmapOutline(roadmap).length, 1);
});

test("a beta exam's card says where beta exams can't be taken, with the countries of the exam pages", () => {
  // the beta tip that every beta exam page opens with
  const [, countries] = readFileSync(
    join(root, "scripts/new-exam.mjs"),
    "utf8",
  ).match(/If you are in (.+?), you \[can't take beta exams\]/);
  assert.ok(
    BETA_EXAM_NOTE.includes(countries),
    `the exam pages name ${countries}, the roadmap's cards say "${BETA_EXAM_NOTE}"`,
  );
  const card = readFileSync(
    join(root, "src/components/CertRoadmapExamCard.astro"),
    "utf8",
  );
  assert.match(
    card,
    /\{exam\.status === "BETA" && \(\s*<span class="exam-card-note">\{BETA_EXAM_NOTE\}<\/span>\s*\)\}/,
  );
  // the text copies say it once, and only when they name a beta exam
  const notes = (describe) =>
    roadmapOutline(roadmap, describe).filter(({ text }) =>
      text.includes(BETA_EXAM_NOTE),
    ).length;
  assert.equal(
    notes(() => "Some exam (beta)"),
    1,
  );
  assert.equal(
    notes(() => "Some exam (new)"),
    0,
  );
  assert.equal(notes(), 0);
});

test("the short copy of the roadmap leaves out what comes after an exam, and nothing else", () => {
  const texts = (items) =>
    items.flatMap((item) => [item.text, ...texts(item.children ?? [])]);
  const full = texts(roadmapOutline(fullRoadmap));
  const instead = "Ask the tool about it.";
  const short = texts(
    roadmapOutline(fullRoadmap, undefined, undefined, undefined, instead),
  );
  assert.ok(short.length < full.length / 2);
  const relations = new Set(
    Object.values(fullRoadmap.nextSteps).flatMap((entry) =>
      [entry, ...(entry.after ?? [])].flatMap(({ steps }) =>
        steps.map((step) => step.text),
      ),
    ),
  );
  assert.ok(full.some((text) => relations.has(text)));
  assert.ok(!short.some((text) => relations.has(text)));
  // every result with its exams, except the ones for a certification someone holds
  for (const [id, result] of Object.entries(roadmap.results)) {
    const heading = `${result.title}: ${result.summary}`;
    assert.equal(short.includes(heading), !result.heldExam, id);
    assert.ok(full.includes(heading), id);
    if (!result.heldExam)
      for (const { code } of result.exams)
        assert.ok(
          short.some((text) => text.replace("Optional: ", "") === code),
          `${id}: ${code}`,
        );
  }
  // someone who holds a certification is told where the answer is, in place of the questions about it
  const at = short.indexOf(instead);
  assert.equal(short[at - 1], roadmap.steps["certified-next"].question);
  assert.ok(!short.includes(roadmap.steps["certified-az"].question));
  assert.ok(!full.includes(instead));
});

test("the Markdown copy writes what comes after an exam once and points to it everywhere else", () => {
  const texts = (items) =>
    items.flatMap((item) => [item.text, ...texts(item.children ?? [])]);
  const count = (list) => {
    const times = new Map();
    for (const text of list) times.set(text, (times.get(text) ?? 0) + 1);
    return times;
  };
  // a two-way relationship has one text for both ways, so it may stand under both of its exams
  const steps = count(
    Object.values(fullRoadmap.nextSteps).flatMap((entry) =>
      [entry, ...(entry.after ?? [])].flatMap((stage) =>
        stage.steps.map((step) => step.text),
      ),
    ),
  );
  const outline = roadmapOutline(fullRoadmap);
  const copy = count(texts(outline));
  for (const [text, times] of steps)
    assert.ok((copy.get(text) ?? 0) <= times, `more than once: ${text}`);
  const pointers = [...copy.keys()].flatMap(
    (text) =>
      /^\(next steps after \S+ are listed under "(.+)"\)$/.exec(text)?.[1] ??
      [],
  );
  assert.ok(pointers.length > 20);
  for (const title of pointers)
    assert.ok([...copy.keys()].some((text) => text.startsWith(`${title}: `)));
  // a branch without the question about held certifications has nothing to point to: the steps stand there
  const branch = texts(
    roadmapOutline(fullRoadmap, undefined, "security-focus"),
  );
  assert.ok(branch.some((text) => steps.has(text)));
  assert.ok(!branch.some((text) => text.includes("are listed under")));
});

test("a roadmap that starts at a later step reaches only its own branch", () => {
  const azure = reachableIds(roadmap, "azure-focus");
  assert.ok(azure.has("azure-focus") && azure.has("r-azure-admin"));
  assert.ok(!azure.has("security-focus") && !azure.has("r-sec-soc"));
  assert.ok(!azure.has("experience"));
  // every step and result can be reached from the start
  assert.equal(
    reachableIds(roadmap).size,
    Object.keys(roadmap.steps).length + Object.keys(roadmap.results).length,
  );
  const outline = roadmapOutline(roadmap, undefined, "security-focus");
  assert.equal(outline[0].text, roadmap.steps["security-focus"].question);
  assert.throws(() => roadmapOutline(roadmap, undefined, "nowhere"), /nowhere/);
});

test("two roadmaps on one page get ids that cannot clash", () => {
  assert.equal(panelId("azure-focus", "rm-azure"), "rm-azure-azure-focus");
  assert.notEqual(panelId("a", "one"), panelId("a", "two"));
});

test("the component is a wizard that can sit on any page: props, the answer markers and the script it needs", () => {
  for (const needle of [
    "start?: string",
    "prefix?: string",
    "history?: boolean",
    "data-roadmap-answer",
    "data-roadmap-reset",
    "data-roadmap-jump",
    "data-roadmap-back",
    "<script>",
    "pushState",
  ])
    assert.ok(
      componentSource.includes(needle),
      `CertRoadmap.astro lacks ${needle}`,
    );
  // the page with the roadmap in the address and the history: one per page
  const page = readFileSync(
    join(root, "src/content/docs/guide/roadmap.mdx"),
    "utf8",
  );
  assert.match(page, /<CertRoadmap history \/>/);
  // The site's search reads the first question alone, and on that page its answers as a field of their own.
  const panels = componentSource.match(/<section\b[^]*?\n\s*>/g);
  assert.equal(
    panels.length,
    3,
    "the questions, the results, the combined one",
  );
  assert.match(
    panels[0],
    /data-pagefind-ignore=\{id === start \? undefined : ""\}/,
  );
  for (const panel of panels.slice(1))
    assert.match(panel, /\sdata-pagefind-ignore\n/);
  assert.match(
    componentSource,
    /class="roadmap-cards"\s+data-pagefind-meta=\{history && id === start \? "answers" : undefined\}/,
  );
});

test("the Markdown copy follows the start of a roadmap placed on another page", async () => {
  const copy = await serializeMdx('<CertRoadmap start="security-focus" />\n');
  assert.match(copy, /What do you do in security\?/);
  assert.match(copy, /\[SC-200[^\]]*\]/);
  assert.doesNotMatch(copy, /What do you do on Azure\?/);
});

test("every exam page of the hub that is not retiring is recommended to someone without a certification, and no question is too long or too deep", () => {
  const live = EXAM_AREAS.flatMap((area) =>
    readdirSync(join(root, "src", "content", "docs", area)).map((file) =>
      file.replace(/\.mdx$/, ""),
    ),
  );
  const retiring = retiringCodes();
  const flagged = new Set(
    Object.values(examStatuses).flatMap((area) =>
      Object.entries(area)
        .filter(([, status]) =>
          ["RETIRED", "RETIRING", "AT RISK", "UPCOMING", "POTENTIAL"].includes(
            status.text,
          ),
        )
        .map(([code]) => code),
    ),
  );
  // the results the questions lead to, not the ones for a visitor who already holds a certification
  const startedWith = new Set(
    Object.values(roadmap.results)
      .filter((result) => !result.heldExam)
      .flatMap((result) =>
        result.exams
          .filter((exam) => exam.role === "start")
          .map((exam) => exam.code),
      ),
  );
  for (const code of live) {
    if (retiring.has(code) || flagged.has(code)) continue;
    assert.ok(
      startedWith.has(code),
      `${code} is not a primary "start" exam of any result the questions lead to`,
    );
    // and the planner has a result for its holders (what comes after it, or that its path ends there)
    assert.ok(
      roadmap.results[heldResultId(code)],
      `${code} has no result for its holders`,
    );
  }
  // at most 7 answers to a question about interests or a role; the questions of the held-certification planner
  // (which areas, then which certifications of an area) list what exists, up to 11
  for (const [id, step] of Object.entries(roadmap.steps)) {
    const cap = id.startsWith("certified-") && id !== "certified-goal" ? 11 : 7;
    assert.ok(
      step.answers.length <= cap,
      `${id} has ${step.answers.length} answers (max ${cap})`,
    );
  }
  // at most 5 questions before a result
  let deepest = 0;
  const walk = (id, depth) => {
    if (id in roadmap.results) {
      deepest = Math.max(deepest, depth);
      return;
    }
    for (const answer of roadmap.steps[id].answers)
      walk(answer.next, depth + 1);
  };
  walk(roadmap.start, 0);
  assert.ok(deepest <= 5, `the longest path has ${deepest} questions`);
});

test("what comes after an exam is written once: the results of the held-certification planner are derived from nextSteps", () => {
  // nothing of the planner is written as a result
  for (const [id, result] of Object.entries(dataFile.results)) {
    assert.ok(
      !id.startsWith("r-next-"),
      `"${id}" is written in the data file; it is derived from nextSteps`,
    );
    assert.equal(result.heldExam, undefined, `"${id}" has a heldExam`);
    assert.equal(result.prereqMet, undefined, `"${id}" has a prereqMet`);
    for (const exam of result.exams ?? [])
      assert.ok(
        ["start", "optional"].includes(exam.role),
        `"${id}": ${exam.code} has the role "${exam.role}"`,
      );
  }
  assert.throws(
    () =>
      withHeldResults({
        ...dataFile,
        nextSteps: roadmap.nextSteps,
        results: {
          ...dataFile.results,
          [heldResultId("AZ-104")]: { title: "T", summary: "S", exams: [] },
        },
      }),
    /derived from nextSteps/,
  );

  // every exam of the roadmap has an entry, except one where its path ends (nothing comes after it in
  // cert-relations.json), and the result for its holders is that entry
  assert.equal(example.nextSteps["GH-500"], undefined);
  assert.ok(example.nextSteps["AZ-104"]);
  const ends = examCodesOf(roadmap).filter((code) => !roadmap.nextSteps[code]);
  for (const code of ends) {
    const result = roadmap.results[heldResultId(code)];
    assert.equal(result.heldExam, code);
    assert.deepEqual(result.exams, []);
    assert.match(result.summary, /where this path ends/);
    assert.ok(result.link);
  }
  assert.equal(heldResultId("AZ-104"), "r-next-az-104");
  for (const [code, entry] of Object.entries(roadmap.nextSteps)) {
    if (!examCodesOf(roadmap).includes(code)) continue;
    const result = roadmap.results[heldResultId(code)];
    assert.equal(result.heldExam, code);
    assert.equal(result.title, `After ${code}`);
    assert.deepEqual(
      result.exams,
      [
        ...entry.exams.map((exam) => ({
          code: exam,
          role: "start",
          level: entry.level,
        })),
        ...(entry.after ?? []).flatMap((stage) =>
          stage.exams.map((exam) => ({
            code: exam,
            role: "optional",
            level: stage.level,
          })),
        ),
      ],
      `the result for holders of ${code} is not its nextSteps entry (each exam with the level of its stage)`,
    );
    // the summary introduces the exams on a tab; the panel of its own says what the stages are
    assert.match(
      entry.summary,
      /:$/,
      `nextSteps["${code}"]: the summary introduces a list of exams and ends with a colon`,
    );
    assert.equal(
      result.summary,
      `What usually comes after ${code}, the most recommended first.`,
    );
    // the question an entry points to is a button on the panel of its holders too
    assert.deepEqual(
      result.next,
      entry.to ? { label: entry.to.label, to: entry.to.step } : undefined,
    );
  }

  // every one of them can be chosen in the planner, under an answer that starts with its code
  const options = new Map(
    Object.entries(roadmap.steps)
      .filter(([id]) => id.startsWith("certified-"))
      .flatMap(([, step]) =>
        step.answers.map((answer) => [answer.next, answer.label]),
      ),
  );
  for (const code of examCodesOf(roadmap)) {
    const label = options.get(heldResultId(code));
    assert.ok(label, `the planner has no option for holders of ${code}`);
    assert.ok(
      label.startsWith(`${code} (`),
      `the option "${label}" should start with ${code}`,
    );
  }
  assert.equal(heldResultIds.length, examCodesOf(roadmap).length);
});

test("a result's panel shows its exams in stages: what to start with, then what its entry lists", async () => {
  // a result the questions lead to: its exams, with a label only when there is a choice
  const recommends = (...codes) => ({
    title: "T",
    summary: "S",
    exams: codes.map((code) => ({ code, role: "start" })),
  });
  assert.deepEqual(resultStages(recommends("AZ-104"), example.nextSteps), [
    { role: "start", exams: ["AZ-104"] },
  ]);
  assert.deepEqual(
    resultStages(recommends("MB-800", "MB-820"), example.nextSteps),
    [
      {
        role: "start",
        label: "Start with one of these",
        exams: ["MB-800", "MB-820"],
      },
    ],
  );
  assert.deepEqual(
    resultStages({
      title: "T",
      summary: "S",
      exams: [
        { code: "AZ-104", role: "start" },
        { code: "AZ-700", role: "optional" },
      ],
    }),
    [
      { role: "start", label: "Start here", exams: ["AZ-104"] },
      { role: "optional", label: "Optional next step", exams: ["AZ-700"] },
    ],
  );

  // a result of the planner keeps the stages of its entry, with their labels and summaries
  const held = example.results[heldResultId("GH-300")];
  const entry = example.nextSteps["GH-300"];
  const stages = resultStages(held, example.nextSteps);
  assert.deepEqual(
    stages.map((stage) => [stage.role, stage.label, stage.exams]),
    [
      ["start", entry.label, entry.exams],
      ...entry.after.map((stage) => ["optional", stage.label, stage.exams]),
    ],
  );
  // every level introduces its exams, the first one too
  assert.equal(stages[0].summary, entry.summary);
  assert.equal(stages[1].summary, entry.after[0].summary);
  // an entry without a label of its own
  for (const [code, own] of Object.entries(roadmap.nextSteps)) {
    if (own.label) continue;
    assert.equal(
      resultStages(roadmap.results[heldResultId(code)], roadmap.nextSteps)[0]
        .label,
      own.exams.length > 1 ? "Next exams" : "Next exam",
    );
  }
  // exams the panel shows elsewhere are left out, and a stage that empties goes with them
  const crossPlatform = entry.after.find((stage) =>
    stage.exams.includes("AZ-401"),
  );
  assert.equal(crossPlatform.level, 3);
  const without401 = resultStages(held, example.nextSteps, new Set(["AZ-401"]));
  assert.equal(without401.length, stages.length);
  assert.ok(!without401.some((stage) => stage.exams.includes("AZ-401")));
  const trimmed = resultStages(
    held,
    example.nextSteps,
    new Set(crossPlatform.exams),
  );
  assert.equal(trimmed.length, stages.length - 1);

  // the Markdown copy writes a result of the planner stage by stage too, with the text of each step under its exam
  const copy = await serializeMdx("<CertRoadmap />\n");
  for (const id of heldResultIds) {
    const own = roadmap.nextSteps[roadmap.results[id].heldExam];
    if (!own) continue; // the path ends there
    for (const stage of own.after ?? [])
      assert.ok(
        copy.includes(`${stage.label}: ${stage.summary}`),
        `the Markdown copy lacks "${stage.label}" of ${id}`,
      );
    // (an exam that the result's prerequisite section names is not listed again)
    const { heldExam } = roadmap.results[id];
    const named = buildPrerequisiteGroups(
      own.exams,
      prereqMap,
      heldWithImplied([heldExam], prereqMap),
    ).flatMap((group) => group.exams);
    for (const step of [own, ...(own.after ?? [])].flatMap(
      (stage) => stage.steps,
    ))
      assert.ok(
        copy.includes(step.text) || named.includes(step.exam),
        `the Markdown copy lacks the text of ${step.exam} in ${id}`,
      );
  }
  // and the component renders the same stages
  assert.match(componentSource, /resultStages\(result, nextStepsMap, hidden\)/);
});

test("an exam's tier is the one the certification poster shows, and its card names it", () => {
  const ofTier = (tier) =>
    Object.keys(tiers)
      .filter((code) => tiers[code] === tier)
      .sort();
  // Fundamentals and Business are the hub's own classification: the How to Prepare guide the exam page links
  assert.deepEqual(
    ofTier("fundamentals"),
    roadmap.results["r-fund-unsure"].exams.map((exam) => exam.code).sort(),
  );
  for (const code of ["AB-730", "AB-731", "MO-110", "MO-211"])
    assert.equal(
      tiers[code] ?? "business",
      "business",
      `${code} is a Business exam`,
    );
  // the level a certification's title ends with
  assert.equal(tiers["AZ-104"] ?? "associate", "associate");
  assert.equal(tiers["AZ-120"] ?? "specialty", "specialty");
  assert.equal(tiers["AZ-140"] ?? "specialty", "specialty");
  // the Expert exams are the ones whose requirements the hub records
  assert.deepEqual(
    ofTier("expert"),
    certificationRequirements
      .map((entry) => entry.expert)
      .filter((code) => code in tiers)
      .sort(),
  );
  // GitHub's role-based certifications name no level: the poster shows them all as Specialty
  for (const code of [
    "GH-100",
    "GH-200",
    "GH-300",
    "GH-500",
    "GH-600",
    "GH-700",
  ])
    if (code in tiers) assert.equal(tiers[code], "specialty", code);
  assert.equal(tiers["GH-900"] ?? "fundamentals", "fundamentals");
  // one classifier: every exam of the roadmap has the tier of its row on the certification poster
  const rows = posterRowsByExam(
    loadCertPoster(root).certifications,
    certPosterOverlay,
  );
  for (const code of Object.keys(tiers)) {
    assert.ok(rows.has(code), `${code} is on no certification of the poster`);
    assert.equal(
      tiers[code],
      rows.get(code),
      `${code}: roadmap and map disagree`,
    );
  }
  // every tier has a name on the card
  for (const tier of new Set(Object.values(tiers)))
    assert.ok(EXAM_TIER_NAMES[tier], `no name for the tier ${tier}`);
  assert.equal(EXAM_TIER_NAMES.expert, "Expert");
  assert.match(componentSource, /tier: EXAM_TIER_NAMES\[tiers\[code\]/);
});

test("a fundamentals exam is not offered to someone who holds a role-based exam it leads to", () => {
  const redundant = (code, ...held) =>
    isRedundantFundamentals(
      code,
      new Set(held),
      example.nextSteps,
      sampleTiers,
    );
  assert.equal(redundant("AZ-900", "AZ-104"), true);
  // an exam the fundamentals exam lists at a later level counts too
  assert.equal(redundant("AZ-900", "AZ-700"), true);
  // another area, another fundamentals exam, or nothing held
  assert.equal(redundant("AZ-900", "SC-200"), false);
  assert.equal(redundant("AZ-900", "DP-900"), false);
  assert.equal(redundant("AZ-900"), false);
  // a Business certification is not a step up from a fundamentals exam
  assert.equal(redundant("PL-900", "AB-730"), false);
  // GH-700 is a Specialty certification, not a Business one: its holder is past GH-900
  assert.equal(redundant("GH-900", "GH-700"), true);
  // only a fundamentals exam can be outgrown
  assert.equal(redundant("AZ-104", "AZ-305"), false);

  // holding AZ-900 next to AZ-104 changes nothing about what comes next
  const alone = mergeExample([heldResultId("AZ-104")]);
  const both = mergeExample([heldResultId("AZ-900"), heldResultId("AZ-104")]);
  assert.deepEqual(both.exams, alone.exams);
  assert.deepEqual(both.items, alone.items);
  assert.ok(both.heldCodes.has("AZ-900"));
  // not even the button of the outgrown certificate ("Narrow down your Azure role")
  assert.equal(example.results[heldResultId("AZ-900")].next?.to, "azure-focus");
  assert.deepEqual(both.jumps, alone.jumps);
  // someone who holds fundamentals certificates only is offered the questions that narrow each area down
  assert.deepEqual(
    mergeExample([heldResultId("AZ-900"), heldResultId("SC-900")]).jumps.map(
      (jump) => jump.to,
    ),
    ["azure-focus", "security-focus"],
  );

  // the holder of the Business certifications is still offered the fundamentals exam their entries name...
  const business = mergeExample([
    heldResultId("AB-730"),
    heldResultId("AB-731"),
  ]);
  assert.deepEqual(
    business.exams.map((exam) => [exam.code, exam.role]),
    [
      ["AB-900", "start"],
      // AB-730's level 5 step, kept as the diagram shows it, and only optional
      ["PL-900", "optional"],
    ],
  );
  // ...but not when they hold a role-based certification it leads to
  const grown = mergeExample([heldResultId("AB-730"), heldResultId("AB-650")]);
  assert.ok(!grown.exams.some((exam) => exam.code === "AB-900"));
  // and a tab under a recommended exam leaves it out as well (AB-731 leads only to AB-730 and AB-900)
  const tabs = buildNextStepTabs(
    ["AB-731"],
    new Set(["AB-731", "AB-730"]),
    example.nextSteps,
    { heldCodes: ["AB-650"], tiers: sampleTiers },
  );
  assert.deepEqual(tabs, []);
});

test("the holder of an Expert certification with one prerequisite is not sent back to that prerequisite", () => {
  // the certifications with a single recorded prerequisite: whoever holds one holds that prerequisite
  const single = Object.keys(prereqMap)
    .filter((code) => prereqMap[code].single)
    .sort();
  assert.deepEqual(
    single,
    certificationRequirements
      .filter(
        (entry) =>
          entry.prerequisites.length === 1 && entry.expert in prereqMap,
      )
      .map((entry) => entry.expert)
      .sort(),
  );
  assert.deepEqual(
    [...heldWithImplied(["AZ-305"], samplePrerequisites)],
    ["AZ-305", "AZ-104"],
  );
  // with several alternatives nobody can tell which one the holder has
  assert.ok(
    !samplePrerequisites["AZ-401"].single &&
      !samplePrerequisites["SC-100"].single,
  );
  assert.deepEqual(
    [...heldWithImplied(["SC-100", "AZ-401"], samplePrerequisites)],
    ["SC-100", "AZ-401"],
  );
  assert.deepEqual([...heldWithImplied([], samplePrerequisites)], []);
  assert.deepEqual([...heldWithImplied(["AZ-305"])], ["AZ-305"]);

  // AZ-700 leads to AZ-104, but not for someone who holds AZ-305
  assert.ok(example.nextSteps["AZ-700"].exams.includes("AZ-104"));
  const architect = mergeExample([
    heldResultId("AZ-305"),
    heldResultId("AZ-700"),
  ]);
  assert.deepEqual([...architect.heldCodes].sort(), [
    "AZ-104",
    "AZ-305",
    "AZ-700",
  ]);
  assert.ok(!architect.exams.some((exam) => exam.code === "AZ-104"));
  for (const item of architect.items)
    assert.ok(
      !item.summary.includes("AZ-104"),
      `the text of ${item.id} names AZ-104`,
    );
  // and AZ-401 comes without its prerequisite section: the certification they hold meets it
  const core = architect.exams
    .filter((exam) => exam.role === "start")
    .map((exam) => exam.code);
  assert.ok(core.includes("AZ-401"));
  assert.deepEqual(
    buildPrerequisiteGroups(core, samplePrerequisites, ["AZ-305"]),
    [],
  );
  assert.equal(
    buildPrerequisiteGroups(["AZ-401"], samplePrerequisites, ["SC-100"]).length,
    1,
  );
  // the same for AI-500 and AI-103, which AI-200 leads to
  assert.ok(example.nextSteps["AI-200"].exams.includes("AI-103"));
  const agents = mergeExample([heldResultId("AI-500"), heldResultId("AI-200")]);
  assert.ok(agents.heldCodes.has("AI-103"));
  assert.ok(!agents.exams.some((exam) => exam.code === "AI-103"));
  // the panel of a single certification follows the same rule
  assert.match(
    componentSource,
    /heldWithImplied\(\[result\.heldExam\], prereqMap\)/,
  );
});

test("the combined result is labelled for what it is: selections, next exams, what is left, nothing left", () => {
  // areas of interest
  const interest = merge(["r-azure-admin", "r-sec-identity"]);
  assert.deepEqual(combinedLabels(interest, 2), {
    heading: "Recommended certifications for your selections",
    core: "Core exams for your selections",
  });
  assert.equal(combinedLabels(interest, 1).core, "Start here");
  // certifications held
  const held = mergeExample([heldResultId("AZ-104"), heldResultId("SC-200")]);
  assert.equal(held.promoted, false);
  assert.deepEqual(combinedLabels(held, 3), {
    heading: "Next steps after your certifications",
    core: "Recommended next exams",
  });
  assert.equal(combinedLabels(held, 1).core, "Recommended next exam");
  // every GitHub certification held: the one exam that was optional is what is left, and it is not called a core exam
  const github = mergeExample(
    example.steps["certified-gh"].answers.map((answer) => answer.next),
  );
  assert.equal(github.promoted, true);
  assert.deepEqual(github.exams, [{ code: "AZ-401", level: 3, role: "start" }]);
  assert.equal(combinedLabels(github, 1).core, "Another exam to consider");
  assert.equal(combinedLabels(github, 2).core, "More exams to consider");
  // everything held: the result says so and offers another area
  const everything = merge(heldResultIds);
  assert.deepEqual(everything.exams, []);
  assert.deepEqual(
    everything.items.map((item) => item.id),
    [COMPLETED_ITEM_ID],
  );
  assert.equal(
    combinedLabels(everything, 0).heading,
    "No further exams for your certifications",
  );
  assert.deepEqual(
    everything.jumps.map((jump) => jump.to),
    [COMPLETED_JUMP_STEP],
  );
  assert.ok(
    COMPLETED_JUMP_STEP in roadmap.steps,
    `the step "${COMPLETED_JUMP_STEP}" the completed result offers does not exist`,
  );
  assert.ok(everything.links.some((link) => link.href === "/certs/"));
  // someone who arrives from that step is not sent back to it
  assert.deepEqual(merge(heldResultIds, [COMPLETED_JUMP_STEP]).jumps, []);
  // the component takes its heading and its label from these rules
  assert.match(componentSource, /combinedLabels\(merged, coreCodes\.length\)/);
  assert.match(componentSource, /titleEl\.textContent = labels\.heading/);
});

test("the help of the held-certification planner names answers and prerequisites that exist", () => {
  // a certification Microsoft retired is not offered as held: its holder is sent to the retired branch,
  // which has an answer for every exam the help names
  const help = roadmap.steps["certified-next"].help ?? "";
  const retiredLabels = Object.entries(roadmap.steps)
    .filter(([id]) => id.startsWith("retired-"))
    .flatMap(([, step]) => step.answers.map((answer) => answer.label));
  const named = help.match(/\b[A-Z]{2}-\d{3}\b/g) ?? [];
  assert.ok(named.length > 0, "the help names no retired exam");
  const recommended = new Set(examCodesOf(roadmap));
  for (const code of named) {
    assert.ok(
      retiredLabels.some((label) => label.includes(code)),
      `the help of certified-next names ${code}, which no answer of the retired branch covers`,
    );
    assert.ok(!recommended.has(code), `${code} is an exam of the roadmap`);
  }
  // and the other way round: a retired exam is either named in the help or, when its certification goes
  // on with another exam (AZ-800 and AZ-801 with AZ-802), next to that exam in a checklist
  const heldLabels = Object.entries(roadmap.steps)
    .filter(([id]) => id.startsWith("certified-"))
    .flatMap(([, step]) => step.answers.map((answer) => answer.label));
  for (const code of retiredLabels.join(" ").match(/\b[A-Z]{2}-\d{3}\b/g))
    assert.notEqual(
      named.includes(code),
      heldLabels.some((label) => label.includes(code)),
      `${code} has to be either in the help of certified-next or in the label of the exam that replaced it, not both`,
    );
  const quoted = /"([^"]+)"/.exec(help)?.[1];
  const goal = roadmap.steps["certified-goal"].answers.find(
    (answer) => answer.label === quoted,
  );
  assert.ok(goal, `the help quotes "${quoted}", which is not an answer`);
  assert.equal(goal.next, "retired-area");
  for (const [id, step] of Object.entries(roadmap.steps)) {
    if (!id.startsWith("certified-")) continue;
    for (const answer of step.answers)
      assert.doesNotMatch(
        answer.label,
        /\bor active\b/i,
        `${id}: "${answer.label}" offers a retired certification as held`,
      );
  }

  // the help of the AI Business checklist lists what AB-100 accepts, as the AB-100 result shows it
  const abHelp = roadmap.steps["certified-ab"].help ?? "";
  const accepted = prereqMap["AB-100"]?.hubExams ?? [];
  assert.ok(
    accepted.length > 0 || !abHelp.includes("AB-100"),
    "the help of certified-ab says what AB-100 accepts, but AB-100 is not on the roadmap any more",
  );
  for (const code of accepted)
    assert.ok(
      abHelp.includes(code),
      `the help of certified-ab does not name ${code}, which AB-100 accepts`,
    );
  const recorded = certificationRequirements.find(
    (entry) => entry.expert === "AB-100",
  ).prerequisites;
  for (const code of abHelp.match(/\b[A-Z]{2}-\d{3}\b/g) ?? []) {
    if (code === "AB-100" || code === "PL-400") continue; // the exam itself, and the former code of AB-400
    assert.ok(
      recorded.includes(code),
      `the help of certified-ab names ${code}, which is not a recorded prerequisite of AB-100`,
    );
  }
});

// Every expert certification whose requirement the hub records (src/data_files/related-certs.ts) and whose exam is
// a live, non-retiring page leads directly to the exam's result page (no Yes/No middle step) and surfaces its
// official prerequisites from related-certs.ts right on that result.
const livePage = (code) => {
  const area = examAreaOf(code);
  return (
    Boolean(area) &&
    existsSync(join(root, "src/content/docs", area, `${code}.mdx`))
  );
};

test("every expert exam leads directly to its result page and surfaces its recorded prerequisites", async () => {
  const retiringNow = retiringCodes();
  const experts = certificationRequirements
    .map((entry) => entry.expert)
    .filter((code) => livePage(code) && !retiringNow.has(code));
  assert.ok(experts.length > 0);
  // no yes/no prerequisite middle steps
  for (const removedStep of [
    "devops-prereq",
    "arch-azure-prereq",
    "arch-security-prereq",
    "arch-ai-prereq",
    "sap-prereq",
  ]) {
    assert.ok(
      !(removedStep in roadmap.steps),
      `middle step "${removedStep}" should be removed`,
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const retirementDates = new Map(
    JSON.parse(
      readFileSync(join(root, "src/data_files/retiring-exams.json"), "utf8"),
    ).exams.map((entry) => [entry.code, entry.retirementDate]),
  );
  // a prerequisite someone can still earn: a live page, not retired and not past its retirement date
  const earnable = (code) =>
    livePage(code) &&
    !["RETIRED", "UPCOMING", "POTENTIAL"].includes(statusTextOf(code)) &&
    !(retirementDates.get(code) < today);
  for (const entry of certificationRequirements) {
    if (!experts.includes(entry.expert)) continue;
    assert.ok(
      Object.values(roadmap.results).some(
        (result) =>
          !result.heldExam &&
          result.exams.length === 1 &&
          result.exams[0].code === entry.expert,
      ),
      `no result of the questions is ${entry.expert} alone`,
    );
    const groups = buildPrerequisiteGroups([entry.expert], prereqMap);
    assert.equal(
      groups.length,
      1,
      `${entry.expert}: none of its recorded prerequisites (${entry.prerequisites.join(", ")}) can be earned any more: record what replaced them in src/data_files/related-certs.ts`,
    );
    assert.equal(prereqMap[entry.expert].kind, entry.kind);
    const groupText = `${groups[0].summary} ${groups[0].exams.join(" ")} ${groups[0].otherNote ?? ""}`;
    for (const code of entry.prerequisites) {
      if (earnable(code))
        assert.ok(
          groupText.includes(code),
          `${entry.expert} prerequisite display does not name ${code}`,
        );
    }
    // a card is only for an exam of the roadmap: live, not retiring, not at risk
    for (const code of groups[0].exams)
      assert.ok(
        examCodesOf(roadmap).includes(code),
        `${entry.expert}: the prerequisite card ${code} is not an exam of the roadmap`,
      );
  }

  // every Expert asks for an active certification (an "exam" requirement would say "pass one")
  const [az305] = buildPrerequisiteGroups(["AZ-305"], samplePrerequisites);
  assert.equal(
    az305.label,
    "Prerequisite for Microsoft Certified: Azure Solutions Architect Expert",
  );
  assert.deepEqual(az305.exams, ["AZ-104"]);
  assert.match(
    az305.summary,
    /you must hold the active certification associated with the exam below/,
  );
  const [sc100] = buildPrerequisiteGroups(["SC-100"], samplePrerequisites);
  assert.match(sc100.label, /\(hold one active\)$/);
  assert.deepEqual(sc100.exams, ["SC-200", "SC-300", "SC-500"]);
  const [az401] = buildPrerequisiteGroups(["AZ-401"], samplePrerequisites);
  assert.match(az401.label, /\(hold one active\)$/);
  assert.deepEqual(az401.exams, ["AZ-104", "GH-300"]);
  assert.match(
    az401.summary,
    /you must hold an active certification associated with at least one of the exams below/,
  );
  for (const entry of certificationRequirements)
    assert.equal(
      entry.kind,
      "certification",
      `${entry.expert}: an Expert's prerequisite is a certification held and active`,
    );
  const [ai500] = buildPrerequisiteGroups(["AI-500"], samplePrerequisites);
  assert.deepEqual(ai500.exams, ["AI-103"]);

  // when a qualifying prerequisite is already among the core exams, it is named instead of repeated as a card
  const [byExam] = buildPrerequisiteGroups(
    ["AZ-104", "AZ-401"],
    samplePrerequisites,
  );
  assert.equal(byExam.expert, "AZ-401");
  assert.deepEqual(byExam.exams, []);
  assert.match(
    byExam.summary,
    /^Holding an active certification from AZ-104 \(in your core exams above\)/,
  );
  const [byCertification] = buildPrerequisiteGroups(
    ["AZ-104", "AZ-305"],
    samplePrerequisites,
  );
  assert.deepEqual(byCertification.exams, []);
  assert.match(
    byCertification.summary,
    /active certification from AZ-104 \(in your core exams above\)/,
  );

  // two Experts that share a prerequisite show its card once: the later section names it
  const [first, second] = buildPrerequisiteGroups(
    ["AZ-401", "AZ-305"],
    samplePrerequisites,
  );
  assert.deepEqual(first.exams, ["AZ-104", "GH-300"]);
  assert.deepEqual(second.exams, []);
  assert.match(
    second.summary,
    /^Holding an active certification from AZ-104 \(above\) satisfies the prerequisite for Microsoft Certified: Azure Solutions Architect Expert/,
  );
  // whatever Experts come together, in any order: no card twice, and every section names a prerequisite of its own
  const orders = (rest) =>
    rest.length === 0
      ? [[]]
      : [
          [],
          ...rest.flatMap((code) =>
            orders(rest.filter((other) => other !== code)).map((order) => [
              code,
              ...order,
            ]),
          ),
        ];
  for (const order of orders(Object.keys(prereqMap))) {
    const groups = buildPrerequisiteGroups(order, prereqMap);
    assert.deepEqual(
      groups.map((group) => group.expert),
      order,
    );
    const cards = groups.flatMap((group) => group.exams);
    assert.equal(new Set(cards).size, cards.length, `twice in ${order}`);
    for (const group of groups)
      assert.ok(
        // (the note names it while the only prerequisite is being retired)
        group.otherNote ||
          prereqMap[group.expert].hubExams.some((code) =>
            group.exams.length > 0
              ? group.exams.includes(code)
              : cards.includes(code) && group.summary.includes(code),
          ),
        `${group.expert} names no prerequisite in ${order}`,
      );
  }

  // a visitor who holds a prerequisite is not told about it again
  assert.deepEqual(
    buildPrerequisiteGroups(["AZ-305", "AZ-401"], samplePrerequisites, [
      "AZ-104",
    ]),
    [],
  );
  assert.deepEqual(
    buildPrerequisiteGroups(
      ["AZ-401"],
      samplePrerequisites,
      new Set(["GH-300"]),
    ),
    [],
  );
  assert.equal(
    buildPrerequisiteGroups(["AZ-305", "AZ-401"], samplePrerequisites, [
      "GH-300",
    ]).length,
    1,
  );

  // the Markdown outline lists the prerequisites under an Expert result, with the full certification name
  const copy = await serializeMdx("<CertRoadmap />\n");
  for (const expert of experts) {
    const [group] = buildPrerequisiteGroups([expert], prereqMap);
    assert.ok(copy.includes(group.label), `the copy lacks "${group.label}"`);
    assert.ok(copy.includes(group.summary));
  }
});

test("an Expert whose only prerequisite is being retired still says what it needs", () => {
  // such as AZ-305 once AZ-104 has a retirement date and its successor is not recorded in related-certs.ts yet
  const staying = (code) =>
    !["RETIRED", "RETIRING", "AT RISK", "UPCOMING", "POTENTIAL"].includes(
      statusTextOf(code),
    );
  const alone = certificationRequirements.find(
    ({ expert, prerequisites }) =>
      prerequisites.length === 1 && [expert, ...prerequisites].every(staying),
  );
  if (!alone) return; // no such Expert at the moment
  const { expert, prerequisites } = alone;
  const [only] = prerequisites;
  const scratch = mkdtempSync(join(tmpdir(), "roadmap-"));
  const put = (path, text) => {
    mkdirSync(join(scratch, path, ".."), { recursive: true });
    writeFileSync(join(scratch, path), text);
  };
  for (const code of [expert, only])
    put(`src/content/docs/${examAreaOf(code)}/${code}.mdx`, "");
  const certifications = [
    { slug: "admin", title: "Administrator", exams: [only] },
    { slug: "architect", title: "Architect Expert", exams: [expert] },
  ];
  put(
    "src/data_files/learn-exams.json",
    JSON.stringify({ exams: [], certifications }),
  );
  const on = (day) => {
    put(
      "src/data_files/retiring-exams.json",
      JSON.stringify({
        exams: [{ code: only, retirementDate: "2031-05-31" }],
      }),
    );
    return activePrerequisitesMap(scratch, new Date(`${day}T12:00:00Z`));
  };
  const before = on("2031-05-31");
  assert.deepEqual(before[expert], {
    certTitle: "Architect Expert",
    kind: "certification",
    hubExams: [],
    otherNote: `Microsoft accepts Administrator (${only}) until it retires.`,
    single: true,
  });
  assert.deepEqual(buildPrerequisiteGroups([expert], before), [
    {
      expert,
      label: "Prerequisite for Architect Expert",
      summary:
        "To earn Architect Expert, you must hold an active prerequisite certification.",
      exams: [],
      otherNote: `Microsoft accepts Administrator (${only}) until it retires.`,
    },
  ]);
  // once it has retired there is nothing left to name
  assert.equal(on("2031-06-01")[expert], undefined);
  rmSync(scratch, { recursive: true });
});

test("a result that leads to one certification has the name Microsoft Learn gives it, and nobody copies it", () => {
  const titles = certificationTitles(root);
  const lastStart = (result) =>
    result.exams.filter((exam) => exam.role === "start").at(-1)?.code;
  let named = 0;
  for (const [id, result] of Object.entries(dataFile.results)) {
    const title = titles.get(lastStart(result));
    // a copied name would go stale when Learn renames the certification
    if (result.title) assert.notEqual(result.title, title, `"${id}": title`);
    else {
      assert.ok(title, `"${id}" has no title, and Learn has none for its exam`);
      assert.equal(roadmap.results[id].title, title);
      named += 1;
    }
  }
  assert.ok(named > 40, `${named} results`);

  // an exam has the name of the certification it earns by itself, not of one that takes several exams
  for (const { exams, title } of loadCertPoster(root).certifications)
    if (exams.length === 1 && exams[0].status !== "RETIRED")
      assert.equal(titles.get(exams[0].code), title);

  // the last exam to start with gives the name, an own title wins, and a result nothing names is reported
  const exams = (...codes) =>
    codes.map((code) => ({
      code: code.replace("?", ""),
      role: code.endsWith("?") ? "optional" : "start",
    }));
  const { results } = withTitles(
    {
      results: {
        ordered: { exams: exams("AZ-104", "AZ-700", "AZ-305?") },
        own: { title: "Two exams", exams: exams("AZ-104") },
        unknown: { exams: exams("AZ-999") },
        empty: { exams: [] },
      },
    },
    new Map([
      ["AZ-104", "Azure and AI Administrator"],
      ["AZ-700", "Network Engineer"],
      ["AZ-305", "Architect"],
    ]),
  );
  assert.deepEqual(
    Object.values(results).map((result) => result.title),
    ["Network Engineer", "Two exams", "", ""],
  );
  assert.ok(
    roadmapProblems({
      ...roadmap,
      results: {
        ...roadmap.results,
        "r-azure-admin": { ...roadmap.results["r-azure-admin"], title: "" },
      },
    }).includes('Result "r-azure-admin" has no title'),
  );
});

test("every exam of the roadmap has a built page (not a draft)", () => {
  for (const code of examCodesOf(roadmap)) {
    const area = examAreaOf(code);
    const text = readFileSync(
      join(root, "src/content/docs", area, `${code}.mdx`),
      "utf8",
    );
    assert.doesNotMatch(text, /^draft:\s*true\s*$/m, `${code} is a draft`);
    assert.ok(describeExam(code, root), `${code} has no examName`);
  }
});

test("roadmapProblems also reports bad roles, repeated answers, a missing exam list and a bad link", () => {
  const broken = {
    start: "a",
    steps: {
      a: {
        question: "A?",
        answers: [
          { label: "same", next: "r1" },
          { label: "same", next: "r2" },
        ],
      },
    },
    results: {
      r1: {
        title: "R1",
        summary: "S",
        exams: [{ code: "AZ-104", role: "optinal" }],
      },
      r2: {
        title: "R2",
        summary: "S",
        link: { label: "x", href: "/Certs/Bad" },
      },
    },
  };
  const problems = roadmapProblems(broken).join("\n");
  assert.match(problems, /role "optinal"/);
  assert.match(problems, /answer "same" twice/);
  assert.match(problems, /Result "r2" has no exams list/);
  // the role the first version of the roadmap had for a second stage is not a role any more
  assert.match(
    roadmapProblems({
      ...broken,
      results: {
        ...broken.results,
        r1: {
          title: "R1",
          summary: "S",
          exams: [
            { code: "AZ-104", role: "start" },
            { code: "AZ-305", role: "then" },
          ],
        },
      },
    }).join("\n"),
    /AZ-305 has the role "then"/,
  );
  // a result that only a "next" button leads to counts as reached
  const viaNext = {
    start: "a",
    steps: {
      a: {
        question: "A?",
        answers: [
          { label: "x", next: "r" },
          { label: "y", next: "r" },
        ],
      },
      b: {
        question: "B?",
        answers: [
          { label: "x", next: "r2" },
          { label: "y", next: "r2" },
        ],
      },
    },
    results: {
      r: {
        title: "R",
        summary: "S",
        exams: [{ code: "AZ-104", role: "start" }],
        next: { label: "Go", to: "b" },
      },
      r2: {
        title: "R2",
        summary: "S",
        exams: [{ code: "AZ-104", role: "start" }],
      },
    },
  };
  assert.deepEqual(roadmapProblems(viaNext), []);
  assert.match(
    roadmapProblems({
      ...viaNext,
      results: {
        ...viaNext.results,
        r2: { ...viaNext.results.r2, link: { label: "x", href: "/Certs/Bad" } },
      },
    }).join("\n"),
    /not an https address or a lowercase \/certs\/ path/,
  );
  // a loop inside steps reachable only through result.next is caught too
  assert.match(
    roadmapProblems({
      start: "a",
      steps: {
        a: {
          question: "A?",
          answers: [
            { label: "x", next: "r" },
            { label: "y", next: "r" },
          ],
        },
        b: {
          question: "B?",
          answers: [
            { label: "x", next: "c" },
            { label: "y", next: "r2" },
          ],
        },
        c: {
          question: "C?",
          answers: [
            { label: "back", next: "b" },
            { label: "done", next: "r2" },
          ],
        },
      },
      results: {
        r: {
          title: "R",
          summary: "S",
          exams: [{ code: "AZ-104", role: "start" }],
          next: { label: "Continue", to: "b" },
        },
        r2: {
          title: "R2",
          summary: "S",
          exams: [{ code: "AZ-104", role: "start" }],
        },
      },
    }).join("\n"),
    /loop: b -> c -> b/,
  );
});

test("the wizard's address and history rules: headings, unknown ids, stale frames, trails to a step", () => {
  const known = new Set([
    ...Object.keys(roadmap.steps),
    ...Object.keys(roadmap.results),
  ]);
  assert.equal(
    idFromHash("#roadmap-security-focus", "roadmap", known),
    "security-focus",
  );
  // the anchor of a heading (the docs copy-link buttons and the search results use it) names its step
  assert.equal(
    idFromHash("#roadmap-security-focus-title", "roadmap", known),
    "security-focus",
  );
  assert.equal(idFromHash("roadmap-r-sec-soc", "roadmap", known), "r-sec-soc");
  // the result for holders of a certification has an address like any other
  assert.equal(
    idFromHash(`#roadmap-${heldResultId("AZ-104")}`, "roadmap", known),
    "r-next-az-104",
  );
  assert.equal(
    roadmap.results["r-partner"].link?.href,
    "/certs/guide/partneremployees/#designation-requirements-by-solution-area",
  );
  // not the roadmap's: another prefix, an unknown id, the skip link, nothing
  assert.equal(idFromHash("#rm-azure-azure-focus", "roadmap", known), null);
  assert.equal(idFromHash("#roadmap-nowhere", "roadmap", known), null);
  assert.equal(idFromHash("#roadmap-nowhere-title", "roadmap", known), null);
  assert.equal(idFromHash("#docs-main", "roadmap", known), null);
  assert.equal(idFromHash("", "roadmap", known), null);
  // the roadmap has not been published before, so no address of an earlier draft is kept alive
  assert.equal(idFromHash("#roadmap-devops-prereq", "roadmap", known), null);
  // the shortest trail to a step, only through known ids
  const edges = new Map(
    Object.entries(roadmap.steps).map(([id, step]) => [
      id,
      step.answers.map((answer) => ({ to: answer.next, label: answer.label })),
    ]),
  );
  const trail = trailTo(edges, "experience", "r-azure-admin", known);
  assert.equal(trail[0].id, "experience");
  assert.equal(trail.at(-1).id, "r-azure-admin");
  assert.ok(trail.length <= 5);
  assert.deepEqual(trailTo(edges, "experience", "nowhere", known), [
    { id: "experience", label: "" },
  ]);
  for (const item of trailTo(edges, "experience", "r-fund-unsure", known))
    assert.ok(known.has(item.id));

  // saved frames are trusted only when every id still exists and they start at the start
  const resultIds = new Set(Object.keys(roadmap.results));
  const frame = (current, extra = {}) => ({
    current,
    queue: [],
    results: resultIds.has(current) ? [current] : [],
    visitedSteps: ["experience"],
    selected: [],
    label: "",
    ...extra,
  });
  const saved = [frame("experience"), frame("pro-area"), frame("r-devops")];
  assert.deepEqual(
    validFrames(saved, "experience", known, resultIds)?.map(
      (item) => item.current,
    ),
    ["experience", "pro-area", "r-devops"],
  );
  for (const stale of [
    [frame("experience"), frame("renamed-later")],
    [frame("pro-area")],
    [frame("experience"), frame("pro-area", { queue: ["renamed-later"] })],
    [frame("experience"), frame("r-devops", { results: [] })],
    [frame("experience"), frame("r-devops", { results: ["r-gone"] })],
    [],
    "pro-area",
    null,
  ])
    assert.equal(validFrames(stale, "experience", known, resultIds), null);
});

test("the Markdown copy keeps the help of a question, expands shared branches at their shallowest level, and labels beta and new exams", async () => {
  const copy = await serializeMdx("<CertRoadmap />\n");
  const helps = Object.values(roadmap.steps).flatMap((step) => step.help ?? []);
  assert.ok(helps.length > 5);
  for (const help of helps)
    assert.ok(
      copy.includes(`Note: ${help}`),
      `the Markdown copy lacks "${help}"`,
    );
  assert.match(copy, /Microsoft Azure Administrator/);
  // the beta label comes from the exam page's status, as on the page
  const recommended = new Set(
    Object.values(roadmap.results).flatMap((result) =>
      result.exams.map((exam) => exam.code),
    ),
  );
  for (const [code, status] of Object.entries(
    Object.assign({}, ...Object.values(examStatuses)),
  )) {
    if (!recommended.has(code)) continue;
    if (status.text === "BETA")
      assert.match(copy, new RegExp(`${code}[^\\n]*\\(beta\\)`));
    // NEW label appears within its 90-day window and expires afterwards
    if (status.text === "NEW") {
      const later = new Date(`${status.since}T00:00:00Z`);
      later.setUTCDate(later.getUTCDate() + NEW_BADGE_DAYS);
      assert.match(describeExam(code, root, status.since), /\(new\)$/);
      assert.doesNotMatch(describeExam(code, root, later), /\(new\)$/);
    }
  }
  // pro-area is expanded directly under its top-level answer, not buried inside some-start
  const outline = roadmapOutline(roadmap)[0];
  /** The outline's item for the answer of a step that leads to another one. */
  const answerTo = (items, step, next) => {
    const { label } = roadmap.steps[step].answers.find(
      (answer) => answer.next === next,
    );
    return items?.find((item) => item.text === label);
  };
  const little = answerTo(outline.children, roadmap.start, "some-start");
  const readyRoleBased = answerTo(
    little?.children?.[0]?.children,
    "some-start",
    "pro-area",
  );
  assert.match(
    readyRoleBased?.children?.[0]?.text ?? "",
    /\(the answers are listed below\)$/,
  );
  const workInJob = answerTo(outline.children, roadmap.start, "pro-area");
  assert.ok(
    (workInJob?.children?.[0]?.children?.length ?? 0) > 5,
    "pro-area should expand directly under the answer of the first question that leads to it",
  );
  for (const needle of [
    "data-roadmap-rewind",
    "data-roadmap-copy",
    "data-roadmap-continue",
    'dataset.kind === "step"',
  ])
    assert.ok(
      componentSource.includes(needle),
      `CertRoadmap.astro lacks ${needle}`,
    );
});

test("multi-select questions: exclusive toggles, depth-first queueing, deduplicated combined results and hashes", () => {
  // exclusive option clears non-exclusive selections and vice versa
  const exc = new Set([6]);
  let sel = toggleSelection([], 0, exc);
  sel = toggleSelection(sel, 2, exc);
  assert.deepEqual(sel, [0, 2]);
  sel = toggleSelection(sel, 6, exc);
  assert.deepEqual(sel, [6]);
  sel = toggleSelection(sel, 1, exc);
  assert.deepEqual(sel, [1]);

  // exclusive without multi: true is reported by roadmapProblems
  assert.match(
    roadmapProblems({
      start: "a",
      steps: {
        a: {
          question: "A?",
          answers: [
            { label: "one", next: "r" },
            { label: "two", next: "r", exclusive: true },
          ],
        },
      },
      results: {
        r: {
          title: "R",
          summary: "S",
          exams: [{ code: "AZ-104", role: "start" }],
        },
      },
    }).join("\n"),
    /requires multi: true/,
  );

  // selecting Power Platform/Dynamics 365 + Security queues follow-ups depth-first and combines results
  const stepIds = new Set(Object.keys(roadmap.steps));
  const resultIds = new Set(Object.keys(roadmap.results));
  let st = {
    current: "pro-area",
    queue: [],
    results: [],
    visitedSteps: ["experience", "pro-area"],
  };
  st = nextWizardState(
    st,
    ["bizapps-focus", "security-focus"],
    stepIds,
    resultIds,
  );
  assert.equal(st.current, "bizapps-focus");
  assert.deepEqual(st.queue, ["security-focus"]);

  // picking Dynamics 365 (a sub-step) + Power Apps on bizapps-focus asks dynamics-focus BEFORE security-focus
  st = nextWizardState(
    st,
    ["r-power-apps", "dynamics-focus"],
    stepIds,
    resultIds,
  );
  assert.equal(st.current, "dynamics-focus");
  assert.deepEqual(st.queue, ["security-focus"]);
  assert.deepEqual(st.results, ["r-power-apps"]);

  st = nextWizardState(st, ["r-dyn-sales"], stepIds, resultIds);
  assert.equal(st.current, "security-focus");
  assert.deepEqual(st.results, ["r-power-apps", "r-dyn-sales"]);

  st = nextWizardState(st, ["r-sec-identity"], stepIds, resultIds);
  assert.equal(st.current, COMBINED_PANEL_ID);
  assert.deepEqual(st.results, [
    "r-power-apps",
    "r-dyn-sales",
    "r-sec-identity",
  ]);

  // merging results deduplicates exams: an exam that is optional in one result and primary in another is primary,
  // and an exam the visitor holds is not recommended at all
  const merged = mergeExample(
    ["r-next-dp-600", "r-dev-sql", "r-next-az-104", "r-devops"],
    st.visitedSteps,
  );
  const byCode = Object.fromEntries(merged.exams.map((e) => [e.code, e.role]));
  assert.equal(byCode["DP-700"], "start");
  assert.equal(byCode["DP-800"], "start"); // optional after DP-600 + start in r-dev-sql -> start
  assert.equal(byCode["AZ-120"], "optional");
  assert.equal(byCode["AZ-305"], "start");
  assert.equal(byCode["AZ-401"], "start");
  assert.equal(byCode["AZ-104"], undefined);
  assert.equal(byCode["DP-600"], undefined);
  assert.deepEqual([...merged.heldCodes], ["DP-600", "AZ-104"]);
  assert.deepEqual(merged.items[0].codes, ["DP-700"]);
  // AZ-104 is held, so the Expert exams it opens come without their prerequisite sections
  assert.deepEqual(
    buildPrerequisiteGroups(
      merged.exams.filter((e) => e.role === "start").map((e) => e.code),
      samplePrerequisites,
      merged.heldCodes,
    ),
    [],
  );
  // the text of a held certification lists what is left of its stages, not the exams the visitor holds
  const security = mergeExample([
    heldResultId("SC-900"),
    heldResultId("SC-200"),
    heldResultId("SC-300"),
  ]);
  assert.deepEqual(
    security.items.map((item) => item.id),
    [heldResultId("SC-200"), heldResultId("SC-300")],
  );
  assert.equal(
    security.items[0].summary,
    "Next step: SC-100. Fits your interest: SC-401, SC-500, MD-102, AB-650.",
  );
  assert.deepEqual(
    security.exams.filter((e) => e.role === "start"),
    [{ code: "SC-100", level: 1, role: "start" }],
  );

  // the planner produces a sound recommendation for any combination of held certifications
  const ghLeafIds = roadmap.steps["certified-gh"].answers.map((a) => a.next);
  const nonGhLeafIds = heldResultIds.filter((id) => !ghLeafIds.includes(id));
  const assertValidCombo = (comboIds) => {
    const combo = comboIds.join("+");
    const m = merge(comboIds);
    for (const ex of m.exams) {
      assert.ok(
        !m.heldCodes.has(ex.code),
        `combo ${combo} recommended already-held exam ${ex.code}`,
      );
      assert.ok(
        !isRedundantFundamentals(
          ex.code,
          m.heldCodes,
          roadmap.nextSteps,
          tiers,
        ),
        `combo ${combo} recommended the fundamentals exam ${ex.code} to someone past it`,
      );
    }
    // GitHub stays its own track, apart from the one Expert the GitHub Copilot certification counts toward
    // (AZ-401), which leads on to GitHub Advanced Security (GH-500)
    const onlyGh = comboIds.every((id) => ghLeafIds.includes(id));
    const noGh = comboIds.every((id) => !ghLeafIds.includes(id));
    if (onlyGh) {
      for (const ex of m.exams) {
        assert.ok(
          ex.code.startsWith("GH-") ||
            (ex.code === "AZ-401" && m.heldCodes.has("GH-300")),
          `GitHub-only combo ${combo} leaked non-GitHub exam ${ex.code}`,
        );
      }
    }
    if (noGh) {
      for (const ex of m.exams) {
        assert.ok(
          !ex.code.startsWith("GH-") ||
            (ex.code === "GH-500" && m.heldCodes.has("AZ-401")),
          `non-GitHub combo ${combo} leaked GitHub exam ${ex.code}`,
        );
      }
    }
    // the text of a held certification never names an exam the visitor holds
    for (const item of m.items) {
      if (!roadmap.results[item.id]?.heldExam) continue;
      for (const code of m.heldCodes)
        assert.ok(
          !item.summary.includes(code),
          `combo ${combo}: the text of ${item.id} names ${code}, which is held`,
        );
    }
    if (m.exams.length === 0) {
      // nothing left to take: the result says so and offers another area
      assert.deepEqual(
        m.items.map((item) => item.id),
        [COMPLETED_ITEM_ID],
        `combo ${combo} recommends no exam`,
      );
      assert.ok(m.jumps.some((j) => j.to === COMPLETED_JUMP_STEP));
      return m;
    }
    assert.ok(
      m.exams.some((e) => e.role === "start"),
      `combo ${combo} produced no primary start exam`,
    );
    // when there is a level 1 or 2 step at all, those are recommended and the others are optional
    if (m.exams.some((e) => e.level <= 2))
      for (const ex of m.exams)
        assert.equal(
          ex.role,
          ex.level <= 2 ? "start" : "optional",
          `combo ${combo}: ${ex.code} at level ${ex.level}`,
        );
    assert.ok(m.items.length > 0);
    assert.ok(m.items.every((item) => item.id !== COMPLETED_ITEM_ID));
    // the rest of the screen: no prerequisite section for a prerequisite that is held, no held exam on a card,
    // no tab with an empty first stage
    const core = m.exams.filter((e) => e.role === "start").map((e) => e.code);
    const groups = buildPrerequisiteGroups(core, prereqMap, m.heldCodes);
    for (const group of groups)
      assert.ok(
        !prereqMap[group.expert].hubExams.some((p) => m.heldCodes.has(p)),
        `combo ${combo}: a prerequisite of ${group.expert} is held`,
      );
    const prereqExams = groups.flatMap((group) => group.exams);
    const tabs = buildNextStepTabs(
      core,
      new Set([...m.heldCodes, ...core, ...prereqExams]),
      roadmap.nextSteps,
      { heldCodes: m.heldCodes, tiers },
    );
    for (const tab of tabs) {
      assert.ok(
        tab.exams.length > 0,
        `combo ${combo}: the tab of ${tab.code} has an empty first stage`,
      );
      assert.notEqual(tiers[tab.code], "expert");
      for (const text of [
        tab.summary,
        ...(tab.after ?? []).map((group) => group.summary),
      ])
        for (const code of m.heldCodes)
          assert.ok(
            !(text ?? "").includes(code),
            `combo ${combo}: the tab of ${tab.code} says "${text}" to someone who holds ${code}`,
          );
    }
    for (const code of [
      ...prereqExams,
      ...tabs.flatMap((tab) => [
        ...tab.exams,
        ...(tab.after ?? []).flatMap((group) => group.exams),
      ]),
    ])
      assert.ok(
        !m.heldCodes.has(code),
        `combo ${combo} shows the held exam ${code} on a card`,
      );
    return m;
  };

  // every pair of held certifications
  for (let i = 0; i < heldResultIds.length; i++) {
    for (let j = i + 1; j < heldResultIds.length; j++) {
      assertValidCombo([heldResultIds[i], heldResultIds[j]]);
    }
  }
  // every multi-select subset (2^N - N - 1) inside every checklist of one area
  const checklists = roadmap.steps["certified-next"].answers.map(
    (answer) => answer.next,
  );
  assert.deepEqual(
    checklists
      .flatMap((id) => roadmap.steps[id].answers.map((a) => a.next))
      .sort(),
    [...heldResultIds].sort(),
  );
  for (const areaStep of checklists) {
    const ids = roadmap.steps[areaStep].answers.map((a) => a.next);
    const totalMasks = 1 << ids.length;
    for (let mask = 1; mask < totalMasks; mask++) {
      if ((mask & (mask - 1)) === 0) continue; // a single certification has its own result panel
      const subset = [];
      for (let bit = 0; bit < ids.length; bit++) {
        if (mask & (1 << bit)) subset.push(ids[bit]);
      }
      assertValidCombo(subset);
    }
  }
  // someone who holds everything outside GitHub has only GH-500 left (AZ-401 leads to it), and someone
  // who holds everything has nothing left
  assertValidCombo(nonGhLeafIds);
  assert.deepEqual(
    mergeExample(nonGhLeafIds).exams.map((exam) => exam.code),
    ["GH-500"],
  );
  assert.deepEqual(assertValidCombo(heldResultIds).exams, []);

  // 150 deterministic pseudo-random combinations of sizes 3..25
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let trial = 0; trial < 150; trial++) {
    const size = 3 + (trial % 23);
    const pool = [...heldResultIds];
    const pick = [];
    for (let k = 0; k < size && pool.length > 0; k++) {
      const idx = Math.floor(rand() * pool.length);
      pick.push(pool.splice(idx, 1)[0]);
    }
    assertValidCombo(pick);
  }

  // a prerequisite held in another area counts: GH-300 + AZ-305 leads to AZ-401 without its prerequisite section
  const crossPrereq = mergeExample([
    heldResultId("GH-300"),
    heldResultId("AZ-305"),
  ]);
  // (a level 3 step of both, so optional next to GH-300's level 2 step, GH-600)
  const crossExams = crossPrereq.exams.map((e) => e.code);
  assert.ok(crossExams.includes("AZ-401"));
  assert.deepEqual(
    crossPrereq.exams.find((e) => e.code === "AZ-401")?.role,
    "optional",
  );
  assert.deepEqual(
    buildPrerequisiteGroups(
      ["AZ-401"],
      samplePrerequisites,
      crossPrereq.heldCodes,
    ),
    [],
  );

  // shared multi-result deep links infer ancestor visitedSteps so already-narrowed area jumps are suppressed
  const edges = new Map(
    Object.entries(roadmap.steps).map(([id, step]) => [
      id,
      step.answers.map((answer) => ({ to: answer.next, label: answer.label })),
    ]),
  );
  const knownPanels = new Set([...stepIds, ...resultIds]);
  const inferredVisited = visitedStepsForResults(
    edges,
    "experience",
    ["r-azure-network", "r-sec-soc"],
    knownPanels,
    stepIds,
  );
  assert.ok(inferredVisited.includes("pro-area"));
  assert.ok(inferredVisited.includes("azure-focus"));
  assert.ok(inferredVisited.includes("security-focus"));

  // multi-result URL hashes and saved frames
  assert.deepEqual(
    resultsFromHash(
      "#roadmap-r-azure-admin+r-sec-identity",
      "roadmap",
      resultIds,
    ),
    ["r-azure-admin", "r-sec-identity"],
  );
  assert.deepEqual(
    resultsFromHash(
      "#roadmap-r-next-az-104+r-next-sc-200+r-next-az-104",
      "roadmap",
      resultIds,
    ),
    ["r-next-az-104", "r-next-sc-200"],
  );
  assert.equal(
    resultsFromHash("#roadmap-r-azure-admin", "roadmap", resultIds),
    null,
  );
  assert.equal(
    resultsFromHash("#roadmap-r-azure-admin+unknown", "roadmap", resultIds),
    null,
  );
  // a link that went through a mail or chat app, or was shared before a result was taken out, still opens what it
  // names: the plus written as %2B or as a space, a result twice, one that is gone, a plus too many
  for (const written of [
    "r-azure-admin%2Br-sec-identity",
    "r-azure-admin%20r-sec-identity",
    "r-azure-admin r-sec-identity",
    "r-azure-admin++r-sec-identity+",
    "r-azure-admin+r-gone+r-sec-identity+r-azure-admin",
  ])
    assert.deepEqual(
      resultsFromHash(`#roadmap-${written}`, "roadmap", resultIds),
      ["r-azure-admin", "r-sec-identity"],
      written,
    );
  // with one result left, the address opens that one
  for (const written of [
    "r-azure-admin+r-gone",
    "r-gone%2Br-azure-admin",
    "r-azure-admin+r-azure-admin",
    "r-azure-admin+",
  ]) {
    assert.equal(
      resultsFromHash(`#roadmap-${written}`, "roadmap", resultIds),
      null,
      written,
    );
    assert.equal(
      idFromHash(`#roadmap-${written}`, "roadmap", knownPanels),
      "r-azure-admin",
      written,
    );
  }
  // several results are not one, nothing known is nothing, and a broken escape does no harm
  for (const written of [
    "r-azure-admin+r-sec-identity",
    "r-gone+r-gone-too",
    "%",
    "r-azure-admin%2",
  ])
    assert.equal(
      idFromHash(`#roadmap-${written}`, "roadmap", knownPanels),
      null,
      written,
    );
  const frames = [
    {
      current: "experience",
      queue: [],
      results: [],
      visitedSteps: ["experience"],
      selected: [],
      label: "",
    },
    {
      current: COMBINED_PANEL_ID,
      queue: [],
      results: ["r-azure-admin", "r-sec-identity"],
      visitedSteps: ["experience", "pro-area"],
      selected: [],
      label: "Azure + Security",
    },
  ];
  assert.equal(
    validFrames(frames, "experience", knownPanels, resultIds)?.length,
    2,
  );
  assert.equal(
    validFrames(
      [frames[0], { ...frames[1], results: ["r-azure-admin"] }],
      "experience",
      knownPanels,
      resultIds,
    ),
    null,
  );

  // jumping from a completed result panel (e.g. r-retired-other -> pro-area) resets prior results
  let jumped = nextWizardState(
    {
      current: "r-retired-other",
      queue: [],
      results: ["r-retired-other"],
      visitedSteps: ["experience", "retired-area"],
    },
    ["pro-area"],
    stepIds,
    resultIds,
  );
  assert.equal(jumped.current, "pro-area");
  assert.deepEqual(jumped.results, []);
  jumped = nextWizardState(jumped, ["azure-focus"], stepIds, resultIds);
  jumped = nextWizardState(jumped, ["r-devops"], stepIds, resultIds);
  assert.equal(jumped.current, "r-devops");
  assert.deepEqual(jumped.results, ["r-devops"]);

  // multi-select steps must not use single-choice wording like "first" or "fits best",
  // and follow-up steps that can be queued from the same multi-select parent must have distinct questions
  for (const [id, step] of Object.entries(roadmap.steps)) {
    if (!step.multi) continue;
    assert.doesNotMatch(
      `${step.question} ${step.help ?? ""}`,
      /\bfirst\b|fits best/i,
      `step "${id}" is multi-select and should not ask for a single/first choice`,
    );
    const childSteps = step.answers
      .map((a) => a.next)
      .filter((next) => next in roadmap.steps);
    const questions = childSteps.map((cid) => roadmap.steps[cid].question);
    assert.equal(
      new Set(questions).size,
      questions.length,
      `step "${id}" can queue multiple child steps with identical headings`,
    );
  }
});

test("core exams build per-exam next-step tabs without repeating exams already on screen", () => {
  const core = [
    "AB-900",
    "SC-900",
    "AZ-900",
    "AI-901",
    "DP-900",
    "PL-900",
    "GH-900",
  ];
  const tabs = buildNextStepTabs(core, new Set(core), example.nextSteps, {
    tiers: sampleTiers,
  });
  assert.deepEqual(
    tabs.map((t) => t.code),
    core,
  );
  // each tab is the exam's next steps by level (cert-relations.json), the fundamentals of the other tabs left out
  const levels = (tab) => [
    [tab.label, tab.exams],
    ...(tab.after ?? []).map((group) => [group.label, group.exams]),
  ];
  assert.deepEqual(levels(tabs[0]), [
    ["Next step", ["AB-650"]],
    ["Fits your interest", ["MD-102", "MS-700", "SC-300"]],
    ["Adjacent", ["MS-721"]],
    ["Stretch or too early", ["AB-620"]],
  ]);
  assert.deepEqual(levels(tabs[1]), [
    ["Next step", ["SC-300"]],
    ["Strong follow-on", ["SC-200"]],
    ["Fits your interest", ["SC-500", "SC-401"]],
    ["Stretch or too early", ["SC-100"]],
  ]);
  assert.deepEqual(levels(tabs[2]), [
    ["Next step", ["AZ-104"]],
    ["Strong follow-on", ["AI-200"]],
    ["Fits your interest", ["AZ-802"]],
    ["Adjacent", ["AZ-140", "AZ-700"]],
    ["Stretch or too early", ["AZ-120", "AZ-305", "AZ-401"]],
  ]);
  assert.deepEqual(levels(tabs[3]), [
    ["Next step", ["AI-103"]],
    ["Fits your interest", ["AI-300"]],
    ["Adjacent", ["AI-200"]],
    ["Stretch or too early", ["AI-500"]],
  ]);
  // with no level 1 step, the first level there is opens the tab
  assert.deepEqual(levels(tabs[4]), [
    ["Strong follow-on", ["DP-600", "DP-700", "DP-300"]],
    ["Fits your interest", ["DP-750", "DP-420", "DP-800", "PL-300"]],
  ]);
  assert.deepEqual(levels(tabs[5]), [
    ["Next step", ["AB-410"]],
    ["Strong follow-on", ["AB-620"]],
    ["Fits your interest", ["AB-400"]],
    ["Adjacent", ["PL-300"]],
    ["Stretch or too early", ["AB-100"]],
  ]);
  assert.deepEqual(levels(tabs[6]), [
    ["Strong follow-on", ["GH-100", "GH-200", "GH-300", "GH-700"]],
    ["Fits your interest", ["GH-500", "GH-600"]],
  ]);

  // an Expert exam gets no tab: what its holders take next is for the planner
  assert.deepEqual(
    buildNextStepTabs(["AZ-305"], new Set(["AZ-305"]), example.nextSteps, {
      tiers: sampleTiers,
    }),
    [],
  );
  assert.ok(example.nextSteps["AZ-305"].exams.length > 0);

  // GitHub exams stay in their own area: a GitHub entry lists only GitHub exams and the others list none. The
  // exception is the Expert a GitHub certification counts toward (GH-300 toward AZ-401), which that certification
  // lists and which leads on to GitHub Advanced Security (GH-500).
  const bridges = certificationRequirements
    .filter(({ expert }) => !expert.startsWith("GH-"))
    .flatMap(({ expert, prerequisites }) =>
      prerequisites
        .filter((code) => code.startsWith("GH-"))
        .flatMap((code) => [`${code}>${expert}`, `${expert}>GH-500`]),
    );
  for (const [code, entry] of Object.entries(roadmap.nextSteps)) {
    const isGh = code.startsWith("GH-");
    for (const group of [entry, ...(entry.after ?? [])])
      for (const target of group.exams)
        if (target.startsWith("GH-") !== isGh)
          assert.ok(
            bridges.includes(`${code}>${target}`),
            `${code} leads to ${target}: GitHub stays a track of its own`,
          );
  }
  for (const stepId of [
    "business-focus",
    "azure-focus",
    "build-focus",
    "data-focus",
    "m365-focus",
    "security-focus",
    "bizapps-focus",
  ]) {
    for (const ans of roadmap.steps[stepId].answers) {
      assert.ok(
        !ans.next.startsWith("r-gh-") && !ans.next.startsWith("gh-"),
        `non-GitHub step "${stepId}" routes to GitHub target "${ans.next}"`,
      );
    }
  }

  // the sentence that introduces a level is worded for the exams that are left under it ("The exam to take next:"
  // over one, "The exams to take next, ..." over several)
  const leadsOf = new Map(
    Object.values(readRelations(root).levels).map(({ name, lead }) => [
      name,
      [lead.one, lead.plural],
    ]),
  );
  const worded = ({ label, summary, exams }) =>
    !summary ||
    !leadsOf.has(label) ||
    summary === leadsOf.get(label)[exams.length > 1 ? 1 : 0];

  // every result panel's next-step tabs have at least one exam in their first stage (no dangling empty stage),
  // and a panel for the holder of a certification shows nothing that holder has
  for (const [id, res] of Object.entries(roadmap.results)) {
    const startCodes = res.exams
      .filter((e) => e.role === "start")
      .map((e) => e.code);
    const held = res.heldExam
      ? [...heldWithImplied([res.heldExam], prereqMap)]
      : [];
    for (const code of held)
      assert.ok(
        !res.exams.some((e) => e.code === code),
        `${id} recommends ${code}, which the holder of ${res.heldExam} has`,
      );
    const pgroups = buildPrerequisiteGroups(startCodes, prereqMap, held);
    for (const group of pgroups)
      assert.ok(
        !group.exams.some((code) => held.includes(code)),
        `${id}: the prerequisite section of ${group.expert} shows a held exam`,
      );
    // every exam has one card on a panel: the stages keep theirs, a tab adds what they do not show
    const onPanel = new Set([
      ...res.exams.map((e) => e.code),
      ...pgroups.flatMap((g) => g.exams),
    ]);
    const rTabs = buildNextStepTabs(
      startCodes,
      new Set([...held, ...onPanel]),
      roadmap.nextSteps,
      { heldCodes: held, tiers },
    );
    for (const t of rTabs) {
      assert.ok(
        t.exams.length > 0,
        `${id} -> nextSteps tab ${t.code} has an empty primary exams list`,
      );
      for (const stage of [t, ...(t.after ?? [])])
        assert.ok(
          worded(stage),
          `${id}: the tab of ${t.code} says "${stage.summary}" over ${stage.exams.length}`,
        );
      for (const code of [
        ...t.exams,
        ...(t.after ?? []).flatMap((group) => group.exams),
      ]) {
        assert.ok(
          !held.includes(code),
          `${id}: the tab of ${t.code} offers ${code}, which the visitor holds`,
        );
        assert.ok(
          !onPanel.has(code),
          `${id}: the tab of ${t.code} repeats ${code}, which the panel already shows`,
        );
      }
      for (const text of [
        t.summary,
        ...(t.after ?? []).map((group) => group.summary),
      ])
        for (const code of held)
          assert.ok(
            !(text ?? "").includes(code),
            `${id}: the tab of ${t.code} says "${text}" to someone who holds ${code}`,
          );
    }
    // a stage of the panel shows every exam its text is about, unless a prerequisite section above has the card
    const shownStages = resultStages(
      res,
      roadmap.nextSteps,
      new Set(pgroups.flatMap((g) => g.exams)),
    );
    for (const stage of shownStages)
      assert.ok(
        worded(stage),
        `${id} says "${stage.summary}" over ${stage.exams.length}`,
      );
    const staged = shownStages.flatMap((stage) => stage.exams);
    for (const exam of res.exams)
      assert.ok(
        staged.includes(exam.code) || onPanel.has(exam.code),
        `${id}: ${exam.code} has no card`,
      );
  }
  assert.match(componentSource, /stagesOf\(result, new Set\(prereqExams\)\)/);
  assert.match(
    componentSource,
    /\.\.\.result\.exams\.map\(\(exam\) => exam\.code\),\s+\.\.\.prereqExams,/,
  );

  // an exam already on the screen is left out of a tab
  const archTabs = buildNextStepTabs(
    ["AZ-104"],
    new Set(["AZ-104", "AZ-305"]),
    example.nextSteps,
    { tiers: sampleTiers },
  );
  // (AZ-305 is AZ-104's only level 1 step, so its strong follow-ons open the tab, with their own text)
  assert.ok(!archTabs[0].exams.includes("AZ-305"));
  assert.ok(archTabs[0].exams.includes("AZ-401"));
  assert.equal(archTabs[0].label, "Strong follow-on");
  assert.equal(
    archTabs[0].summary,
    example.nextSteps["AZ-104"].after[0].summary,
  );

  // the text of a stage is written for everyone: it is left out when it names an exam the visitor holds
  const written = {
    "SC-500": {
      label: "Next step",
      summary: "The exam to take next:",
      exams: ["SC-100"],
      after: [
        {
          label: "Adjacent",
          summary:
            "Azure networking (AZ-700) or Azure administration (AZ-104):",
          exams: ["AZ-700", "AZ-104"],
        },
      ],
    },
  };
  const [forNetworkEngineer] = buildNextStepTabs(
    ["SC-500"],
    new Set(["SC-500", "AZ-700"]),
    written,
    { heldCodes: ["AZ-700"], tiers: sampleTiers },
  );
  assert.deepEqual(forNetworkEngineer.after[0].exams, ["AZ-104"]);
  assert.equal(forNetworkEngineer.after[0].summary, undefined);
  assert.equal(forNetworkEngineer.summary, "The exam to take next:");
  // a stage that takes the place of an emptied first stage brings its own text, not the text of the first one
  const [promotedTab] = buildNextStepTabs(
    ["AZ-900"],
    new Set(["AZ-900", ...example.nextSteps["AZ-900"].exams]),
    example.nextSteps,
    { tiers: sampleTiers },
  );
  assert.equal(promotedTab.label, example.nextSteps["AZ-900"].after[0].label);
  assert.equal(
    promotedTab.summary,
    example.nextSteps["AZ-900"].after[0].summary,
  );

  // roadmapProblems catches broken nextSteps entries
  assert.match(
    roadmapProblems({
      start: "a",
      steps: {
        a: {
          question: "A?",
          answers: [
            { label: "x", next: "r" },
            { label: "y", next: "r" },
          ],
        },
      },
      results: {
        r: {
          title: "R",
          summary: "S",
          exams: [{ code: "AZ-104", role: "start" }],
        },
      },
      nextSteps: {
        "AZ-104": {
          summary: "Next:",
          exams: ["AZ-104"],
          to: { label: "Go", step: "missing-step" },
        },
      },
    }).join("\n"),
    /lists itself[\s\S]*not a valid step/,
  );
});

test("a result links the certification poster with the exams to take, once the poster exists", () => {
  // the exams to start with, each once, without the ones the visitor holds
  assert.equal(
    certificationPosterHref([
      { code: "AZ-104", role: "start" },
      { code: "AZ-305", role: "start" },
      { code: "AZ-900", role: "optional" },
      { code: "az-104", role: "start" },
    ]),
    `${CERTIFICATION_POSTER_HREF}?exams=AZ-104,AZ-305`,
  );
  assert.equal(
    certificationPosterHref(
      [
        { code: "AZ-104", role: "start" },
        { code: "AZ-305", role: "start" },
      ],
      ["AZ-104"],
    ),
    `${CERTIFICATION_POSTER_HREF}?exams=AZ-305&held=AZ-104`,
  );
  // the held exams go along so the poster marks them as earned, not as a missing prerequisite
  assert.equal(
    certificationPosterHref(
      [{ code: "AZ-305", role: "start" }],
      ["az-900", "AZ-104"],
    ),
    `${CERTIFICATION_POSTER_HREF}?exams=AZ-305&held=AZ-104,AZ-900`,
  );
  assert.match(componentSource, /&held=\$\{heldCodes\.join\(","\)\}/);
  assert.equal(
    certificationPosterHref([{ code: "AZ-900", role: "optional" }]),
    undefined,
  );
  // The poster is a page of its own: the buttons to it are rendered only when the site has that page, so the
  // roadmap never links an address that does not exist.
  assert.match(componentSource, /const hasPoster = docIds\.has\(/);
  assert.match(componentSource, /const posterHref = hasPoster\s*\?/);
  assert.match(componentSource, /\{hasPoster && \(/);
  assert.equal(
    (componentSource.match(/data-roadmap-map/g) ?? []).length,
    2,
    "a button to the poster that is not behind hasPoster",
  );
  // the combined result plans the exams it comes to, not the exams of each result it merged
  assert.match(
    componentSource,
    /url\.search = coreCodes\.length\s*\? `\?exams=\$\{coreCodes\.join\(","\)\}\$\{heldCodes\.length/,
  );
});

test("the first question chooses between one certification and a learning plan", () => {
  assert.deepEqual(roadmapProblems(fullRoadmap), []);
  assert.equal(fullRoadmap.planStart, roadmap.start);
  const goal = fullRoadmap.steps[fullRoadmap.start];
  assert.deepEqual(
    goal.answers.map((answer) => answer.next),
    ["one-start", roadmap.start],
  );
  // the learning plan behind it is the plan, unchanged
  for (const [id, step] of Object.entries(roadmap.steps))
    assert.deepEqual(fullRoadmap.steps[id], step);
  for (const [id, result] of Object.entries(roadmap.results))
    assert.deepEqual(fullRoadmap.results[id], result);
  assert.equal(
    reachableIds(fullRoadmap).size,
    Object.keys(fullRoadmap.steps).length +
      Object.keys(fullRoadmap.results).length,
  );
});

test("the short route asks for one answer at a time and always ends in one certification, or the list of Office exams", () => {
  const live = new Set(examCodesOf(roadmap));
  const officeAssociates = loadCertPoster(root)
    .certifications.filter(
      ({ area, tier, exams }) =>
        area === "office" && tier !== "expert" && exams.length === 1,
    )
    .map(({ exams }) => exams[0].code)
    .sort();
  const paths = [];
  const walk = (id, depth) => {
    const step = fullRoadmap.steps[id];
    if (step) {
      assert.ok(step.one && !step.multi, `${id} is not a single choice`);
      for (const answer of step.answers) walk(answer.next, depth + 1);
      return;
    }
    const result = fullRoadmap.results[id];
    paths.push(depth);
    if (!result.single) {
      // where a path ends, or a retired exam without a successor
      assert.ok(result.exams.length === 0 && result.link, id);
      return;
    }
    if (result.list) {
      // the Office apps: their Associate exams to choose from, and no other list
      assert.equal(id, "r-one-office");
      assert.deepEqual(
        result.exams.map((exam) => exam.code).sort(),
        officeAssociates,
        "oneCertification.lists in cert-roadmap.json names every Office exam below the Expert level",
      );
      for (const exam of result.exams) assert.ok(live.has(exam.code));
      assert.equal(result.next.to, "business-focus");
      return;
    }
    assert.equal(result.exams.length, 1, id);
    assert.ok(live.has(result.exams[0].code), id);
    assert.ok(!result.title.startsWith("Exam "), `${id} has no title`);
    assert.ok(result.next.to in roadmap.results, id);
    assert.notEqual(result.exams[0].code, result.heldExam);
    // an Expert certification is only next for someone who can earn it: the holder of a prerequisite, or
    // of the retired exam it replaces
    const [group] = buildPrerequisiteGroups(
      [result.exams[0].code],
      recordedPrereqs,
      result.heldExam ? [result.heldExam] : [],
    );
    if (group) assert.match(id, /^r-one-new-/, `${id} skips a prerequisite`);
  };
  walk("one-start", 1);
  assert.equal(
    fullRoadmap.steps["one-business-focus"].answers.filter((answer) =>
      /Word|Excel|PowerPoint/.test(answer.label),
    ).length,
    1,
    "one answer for the Office apps",
  );
  // the goal, then at most 5 questions
  assert.ok(Math.max(...paths) <= 6, `${Math.max(...paths)} questions`);
});

test("not being sure on the short route gives the fundamentals exam of the area, or the usual step after a certification", () => {
  const unsure = (id) => {
    const answer = fullRoadmap.steps[id].answers.at(-1);
    assert.equal(answer.label, UNSURE_LABEL, id);
    return fullRoadmap.results[answer.next].exams[0].code;
  };
  // no copy of the plan's own "not sure" answer, which lists every fundamentals exam
  assert.equal(
    fullRoadmap.steps["one-new-area"].answers.filter((answer) =>
      /not sure/i.test(answer.label),
    ).length,
    1,
  );
  assert.equal(unsure("one-new-area"), "AZ-900");
  // not sure about an area: its fundamentals exam, with or without experience
  assert.equal(unsure("one-pro-area"), "AZ-900");
  for (const [focus, fundamentals] of [
    ["azure-focus", "AZ-900"],
    ["build-focus", "AI-901"],
    ["data-focus", "DP-900"],
    ["m365-focus", "AB-900"],
    ["security-focus", "SC-900"],
    ["bizapps-focus", "PL-900"],
    ["github-focus", "GH-900"],
  ])
    assert.equal(unsure(`one-${focus}`), fundamentals, focus);
  // for a certification someone holds: the most recommended step of its relationships, unless
  // several are equal and the data file settles it
  for (const id of Object.keys(fullRoadmap.steps)) {
    const code = /^one-after-(.+)$/.exec(id)?.[1].toUpperCase();
    if (!code) continue;
    const [first] = nextCandidates(roadmap.nextSteps[code]);
    const settled = dataFile.oneCertification.unsureAfter[code];
    if (settled)
      assert.ok(
        roadmap.nextSteps[code].exams.includes(settled),
        `after ${code}, ${settled} is not one of the most recommended steps of cert-relations.json: change or remove it under oneCertification.unsureAfter in cert-roadmap.json`,
      );
    assert.equal(unsure(id), settled ?? first.pick, id);
  }
});

test("a certification that needs another one first gives way to it on the short route", () => {
  const { results } = sampleRoadmap;
  const next = (id) => results[id];
  assert.equal(next("r-one-az-900-az-700").exams[0].code, "AZ-104");
  assert.match(next("r-one-az-900-az-700").summary, /AZ-104, then AZ-700\./);
  assert.match(
    next("r-one-ab-900-ms-721").summary,
    /AB-650, then MS-700, then MS-721\./,
  );
  // too early is not next
  assert.equal(next("r-one-az-900-az-305"), undefined);
  // the holder of a retired exam gets its successor, not the exam before it
  assert.equal(next("r-one-new-sec-cloud").exams[0].code, "SC-500");
  assert.equal(next("r-one-sec-cloud").exams[0].code, "AZ-104");
});

test("the Markdown copy describes the short route once and writes the learning plan out", async () => {
  const copy = await serializeMdx("<CertRoadmap />\n");
  assert.match(copy, /What are you looking for\?/);
  assert.match(copy, /What do you mostly do in security\?\n\s+\* \[SC-900/);
  assert.doesNotMatch(copy, /What would you like to do after/);
});
