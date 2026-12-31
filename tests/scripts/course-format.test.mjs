import assert from "node:assert/strict";
import test from "node:test";
import {
  CLASSES,
  COURSE_SCHEMA_VERSION,
  RELATIONS,
  SOURCES,
  courseStats,
  eachPick,
  moduleOfPick,
  pickProblems,
  surveyProblem,
  validateCourse,
} from "../../scripts/lib/course-format.mjs";
import { exampleCourse, pick } from "./helpers/example-course.mjs";

const supporting = (extra = {}) =>
  pick({
    class: "supporting",
    relation: "prerequisite",
    why: "A professional meets it.",
    evidence: "A quote from the page.",
    source: "P1",
    ...extra,
  });

test("the vocabulary of the format is fixed: two classes, four relations, six sources", () => {
  assert.deepEqual(CLASSES, ["core", "supporting"]);
  assert.deepEqual(Object.keys(RELATIONS), [
    "prerequisite",
    "same-workflow",
    "operate",
    "deeper",
  ]);
  assert.deepEqual(SOURCES, ["P1", "P2", "P3", "P4", "P5", "P6"]);
  for (const relation of Object.values(RELATIONS))
    assert.ok(relation.label && relation.meaning);
  assert.equal(COURSE_SCHEMA_VERSION, 1);
});

test("a valid pick has no problems", () => {
  assert.deepEqual(pickProblems(pick()), []);
  assert.deepEqual(pickProblems(supporting()), []);
  assert.deepEqual(
    pickProblems(
      pick({
        target: { kind: "module", path: "/training/modules/m" },
      }),
    ),
    [],
  );
  assert.deepEqual(
    pickProblems(
      pick({
        target: { kind: "docs", path: "/azure/storage/blobs" },
        source: "P2",
        via: "/training/modules/configure-blob-storage",
      }),
    ),
    [],
  );
  assert.deepEqual(pickProblems(pick({ was: "/azure/old" })), []);
});

const github = (extra = {}) =>
  pick({
    target: {
      kind: "github",
      path: "/en/actions/concepts/runners/self-hosted-runners",
    },
    source: "P6",
    evidence: "You can host your own runners and customize the environment.",
    ...extra,
  });

test("a github pick is a page of GitHub's own sites with the source P6 and an evidence quote", () => {
  assert.deepEqual(pickProblems(github()), []);
  assert.deepEqual(
    pickProblems(
      github({
        target: {
          kind: "github",
          path: "/well-architected/governance/recommendations/governing-agents",
        },
      }),
    ),
    [],
  );
  assert.deepEqual(
    pickProblems(
      github({
        target: {
          kind: "github",
          path: "/en/enterprise-cloud@latest/admin/data-residency/about-github-enterprise-cloud-with-data-residency",
        },
      }),
    ),
    [],
  );
  assert.match(
    pickProblems(github({ source: "P4" })).join("|"),
    /a github page is a P6 pick/,
  );
  assert.match(
    pickProblems(github({ evidence: undefined })).join("|"),
    /evidence is required/,
  );
  assert.match(
    pickProblems(pick({ source: "P6" })).join("|"),
    /a P6 pick is a page of GitHub's own sites/,
  );
  for (const path of [
    "/actions/concepts/runners",
    "/en/actions/",
    "/en/actions/x?a=1",
    "/en/actions/x#top",
    "/en/Actions/x",
    "https://docs.github.com/en/actions/x",
  ])
    assert.match(
      pickProblems(github({ target: { kind: "github", path } })).join("|"),
      /a github target must be a docs.github.com path/,
      path,
    );
});

test("only the courses of the GitHub exams may show a github page", () => {
  const { course, guide } = exampleCourse();
  const task = course.domains[0].groups[0].tasks[0];
  task.picks = [...(task.picks ?? []), github()];
  const own = validateCourse(structuredClone(course), { guide });
  assert.ok(
    !own.errors.some((e) => /GitHub page/.test(e)),
    own.errors.join("|"),
  );
  const other = validateCourse(
    { ...structuredClone(course), code: "AZ-104" },
    { guide },
  );
  assert.ok(
    other.errors.some((e) => /only the courses of the GitHub exams/.test(e)),
    other.errors.join("|"),
  );
});

const manual = (extra = {}) =>
  pick({
    target: { kind: "postgresql", path: "/docs/current/ddl-partitioning.html" },
    title: "Table Partitioning - PostgreSQL documentation",
    source: "P6",
    evidence: "Shows how partition bounds and pruning work.",
    ...extra,
  });

test("a postgresql pick is a page of the current PostgreSQL manual with the source P6 and an evidence quote", () => {
  assert.deepEqual(pickProblems(manual()), []);
  assert.match(
    pickProblems(manual({ source: "P4" })).join("|"),
    /a postgresql page is a P6 pick/,
  );
  assert.match(
    pickProblems(manual({ evidence: undefined })).join("|"),
    /evidence/,
  );
  // a P6 pick names every other site it can be a page of
  assert.match(
    pickProblems(
      pick({ target: { kind: "docs", path: "/azure/x" }, source: "P6" }),
    ).join("|"),
    /a P6 pick is a page of GitHub's own sites \(kind github\) or of the PostgreSQL manual \(kind postgresql\)/,
  );
  for (const path of [
    "https://www.postgresql.org/docs/current/ddl-partitioning.html",
    "/docs/18/ddl-partitioning.html",
    "/docs/current/",
    "/docs/current/ddl-partitioning.html#DDL-PARTITIONING-OVERVIEW",
    "/docs/current/ddl-partitioning",
    "/docs/current/DDL-Partitioning.html",
    "/about/news/postgresql-18-released-3142/",
  ])
    assert.match(
      pickProblems(manual({ target: { kind: "postgresql", path } })).join("|"),
      /a postgresql target must be a page of the current PostgreSQL manual/,
      path,
    );
});

test("only the course of an exam about PostgreSQL may show a page of its manual", () => {
  const { course, guide } = exampleCourse();
  course.domains[0].groups[0].tasks[0].picks.push(manual());
  const other = validateCourse(structuredClone(course), { guide });
  assert.ok(
    other.errors.some((e) =>
      /ddl-partitioning\.html is a PostgreSQL manual page; only the course of an exam about PostgreSQL/.test(
        e,
      ),
    ),
    other.errors.join("|"),
  );
  const own = validateCourse(
    { ...course, name: "Developing AI applications with PostgreSQL on Azure" },
    { guide },
  );
  assert.deepEqual(own.errors, []);
});

test("Learn's validator and its catalog are not asked about a page of another site", () => {
  const { course, guide } = exampleCourse();
  course.name = "Developing AI applications with PostgreSQL on Azure";
  course.domains[0].groups[0].tasks[0].picks.push(manual());
  const asked = [];
  const result = validateCourse(course, {
    guide,
    isCurrent: (path) => {
      asked.push(path);
      return { ok: true };
    },
    titleNow: (path) => {
      asked.push(path);
      return null;
    },
  });
  assert.deepEqual(result.errors, []);
  assert.ok(asked.length > 0);
  assert.ok(!asked.some((path) => path.startsWith("/docs/current/")));
});

const SURVEY = {
  source:
    "https://techcommunity.microsoft.com/discussions/skills-hub-discussions/an-exam/1",
  posted: "2026-12-22",
};

test("a course can follow a blueprint survey: the exam has no study guide, and only then its code may have four digits", () => {
  const { course, guide } = exampleCourse();
  const survey = { ...structuredClone(course), code: "DP-9999" };
  assert.match(
    validateCourse(survey).errors.join("|"),
    /code "DP-9999" is not an exam code/,
  );
  survey.inputs.survey = SURVEY;
  assert.deepEqual(
    validateCourse(survey, { guide: { ...guide, survey: SURVEY } }).errors,
    [],
  );
  // three digits stay possible: a survey can also use the real code
  assert.deepEqual(
    validateCourse(
      { ...survey, code: "DP-999" },
      { guide: { ...guide, survey: SURVEY } },
    ).errors,
    [],
  );
  assert.match(
    validateCourse({ ...survey, code: "DP-99999" }).errors.join("|"),
    /is not an exam code/,
  );
});

test("the survey of a course names Microsoft's post and its day, and never stands beside a study guide", () => {
  assert.equal(surveyProblem(undefined), null);
  assert.equal(surveyProblem(SURVEY), null);
  for (const [survey, problem] of [
    [null, /must be \{ source, posted \}/],
    ["a survey", /must be \{ source, posted \}/],
    [{ ...SURVEY, source: undefined }, /source must be/],
    // the survey itself is not the source: a visitor cannot read it without answering it
    [{ ...SURVEY, source: "https://www.starttest.com/x" }, /source must be/],
    [{ ...SURVEY, source: `${SURVEY.source}?WT.mc_id=x` }, /without a query/],
    [{ ...SURVEY, posted: "December 22, 2026" }, /posted must be YYYY-MM-DD/],
  ])
    assert.match(surveyProblem(survey), problem);

  const { course, guide } = exampleCourse();
  const errorsOf = (inputs, against) =>
    validateCourse(
      { ...course, inputs: { ...course.inputs, ...inputs } },
      { guide: against },
    ).errors.join("|");
  assert.match(
    errorsOf({ survey: SURVEY }, guide),
    /but the exam has a study guide: build the course from it/,
  );
  assert.match(
    errorsOf({}, { ...guide, survey: SURVEY }),
    /only a blueprint survey, no study guide: inputs\.survey must name it/,
  );
  assert.match(
    errorsOf(
      {
        survey: SURVEY,
        guideVersion: { n: 1, asOf: "2026-12-22", hash: "x" },
      },
      { ...guide, survey: SURVEY },
    ),
    /has no version of a study guide/,
  );
});

test("a course places a module, not its units: a unit pick is a problem whatever else is right", () => {
  const problems = pickProblems(
    pick({ target: { kind: "unit", path: "/training/modules/m/3-unit" } }),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /places a module, not its units/);
  assert.match(problems[0], /lab page/);
});

test("target problems: kind, canonical path, and the path shape each kind needs", () => {
  const problems = (target) => pickProblems(pick({ target })).join("|");
  assert.match(
    problems({ kind: "page", path: "/x" }),
    /target\.kind must be one of/,
  );
  assert.match(
    problems({ kind: "docs", path: "/Azure/Storage" }),
    /not a canonical Learn path/,
  );
  assert.match(
    problems({ kind: "docs", path: "/azure/storage/" }),
    /not a canonical Learn path/,
  );
  assert.match(
    problems({ kind: "docs", path: "/azure/storage?x=1" }),
    /not a canonical Learn path/,
  );
  assert.match(
    problems({ kind: "docs", path: "https://learn.microsoft.com/azure/x" }),
    /not a canonical Learn path/,
  );
  assert.match(
    problems({ kind: "module", path: "/training/paths/p" }),
    /a module target must be/,
  );
  assert.match(
    problems({ kind: "module", path: "/training/modules/m/1-unit" }),
    /a module target must be/,
  );
  assert.match(
    problems({ kind: "unit", path: "/training/modules/m" }),
    /a unit target must be/,
  );
  assert.match(
    problems({ kind: "docs", path: "/training/modules/m" }),
    /not a training page/,
  );
  assert.match(
    pickProblems({ ...pick(), target: undefined }).join("|"),
    /target\.kind/,
  );
  assert.match(pickProblems(null).join("|"), /not an object/);
});

test("class rules: a core pick has no relation; a supporting pick needs a relation, a why and evidence", () => {
  assert.match(
    pickProblems(pick({ relation: "prerequisite" })).join("|"),
    /a core pick has no relation/,
  );
  assert.deepEqual(pickProblems(pick({ relation: null })), []);
  const problems = (extra) => pickProblems(supporting(extra)).join("|");
  assert.match(problems({ relation: undefined }), /needs a relation/);
  assert.match(problems({ relation: "adjacent" }), /needs a relation/);
  assert.match(problems({ why: " " }), /must say why/);
  assert.match(problems({ evidence: "" }), /evidence is required/);
  assert.match(
    pickProblems(pick({ class: "extra" })).join("|"),
    /class must be one of/,
  );
  assert.match(
    pickProblems(pick({ source: "P9" })).join("|"),
    /source must be one of/,
  );
  assert.match(pickProblems(pick({ title: "" })).join("|"), /title is missing/);
});

test("evidence is also required for core material from outside the exam's own course", () => {
  assert.match(
    pickProblems(
      pick({ source: "P3", decision: { by: "maintainer", at: "2026-10-17" } }),
    ).join("|"),
    /evidence is required/,
  );
  assert.deepEqual(
    pickProblems(
      pick({
        source: "P3",
        evidence: "quote",
        decision: { by: "maintainer", at: "2026-10-17" },
      }),
    ),
    [],
  );
});

test("decision rules: the right shape, and the maintainer where the policy says so", () => {
  assert.match(
    pickProblems(pick({ decision: undefined })).join("|"),
    /decision must be/,
  );
  assert.match(
    pickProblems(pick({ decision: { by: "robot", at: "2026-10-17" } })).join(
      "|",
    ),
    /decision must be/,
  );
  assert.match(
    pickProblems(pick({ decision: { by: "auto", at: "2026-02-31" } })).join(
      "|",
    ),
    /decision must be/,
  );
  // the gates may accept a pick of any source: the format checks that a decider is named, not who it was
  const p4 = pick({
    source: "P4",
    evidence: "quote",
    decision: { by: "auto", at: "2026-10-17" },
  });
  assert.deepEqual(pickProblems(p4), []);
  assert.deepEqual(
    pickProblems({ ...p4, decision: { by: "maintainer", at: "2026-10-17" } }),
    [],
  );
  assert.deepEqual(
    pickProblems(
      supporting({
        relation: "deeper",
        decision: { by: "auto", at: "2026-10-17" },
      }),
    ),
    [],
  );
  assert.match(
    pickProblems(pick({ decision: { by: "robot", at: "2026-10-17" } })).join(
      "|",
    ),
    /decision must be/,
  );
  // the maintainer may approve anything the gates could
  assert.deepEqual(
    pickProblems(pick({ decision: { by: "maintainer", at: "2026-10-17" } })),
    [],
  );
});

test("the example course is valid and its stats add up", () => {
  const { course, guide } = exampleCourse();
  const result = validateCourse(course, { guide });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.stats.tasks, 36);
  assert.equal(result.stats.picks, 5);
  assert.equal(courseStats(course).supporting, 2);
  assert.equal([...eachPick(course)].length, 5);
});

test("file-level problems: schema version, code, name, inputs, empty domains, not an object", () => {
  const { course, guide } = exampleCourse();
  const bad = (change) =>
    validateCourse(change(structuredClone(course)), { guide }).errors.join("|");
  assert.match(
    bad((c) => ({ ...c, schemaVersion: 2 })),
    /schemaVersion must be 1/,
  );
  assert.match(
    bad((c) => ({ ...c, code: "gh900" })),
    /is not an exam code/,
  );
  assert.match(
    bad((c) => ({ ...c, name: "" })),
    /name \(the exam name\) is missing/,
  );
  assert.match(
    bad((c) => ({ ...c, inputs: { ...c.inputs, guideHash: "" } })),
    /inputs\.guideHash is missing/,
  );
  assert.match(
    bad((c) => ({ ...c, inputs: { ...c.inputs, scopeFingerprint: "abc" } })),
    /40-character fingerprint/,
  );
  assert.match(
    bad((c) => ({ ...c, inputs: { ...c.inputs, builtAt: "yesterday" } })),
    /builtAt must be YYYY-MM-DD/,
  );
  assert.match(
    bad((c) => ({ ...c, domains: [] })),
    /domains is missing or empty/,
  );
  assert.equal(validateCourse(null).ok, false);
  assert.equal(validateCourse([]).ok, false);
});

test("the tree must be the study guide's tree: missing, extra and renamed tasks, wrong keys", () => {
  const { course, guide } = exampleCourse();
  const errors = (change) =>
    validateCourse(change(structuredClone(course)), { guide }).errors.join("|");
  assert.match(
    errors((c) => (c.domains[0].groups[0].tasks.pop(), c)),
    /tree differs from the study guide: missing-task/,
  );
  assert.match(
    errors(
      (c) => (
        c.domains[0].groups[0].tasks.push({
          key: "x",
          text: "A task the guide does not have",
          picks: [],
        }),
        c
      ),
    ),
    /extra-task/,
  );
  assert.match(
    errors((c) => ((c.domains[1].title = "Renamed domain"), c)),
    /missing-domain|extra-domain/,
  );
  assert.match(
    errors((c) => ((c.domains[0].groups[0].tasks[0].key = "changed-key"), c)),
    /task keys differ from the study guide's keys/,
  );
  assert.match(
    validateCourse(course, { guide: { ...guide, ok: false } }).errors.join("|"),
    /does not parse completely/,
  );
});

test("a changed guide hash is a warning, not an error: the rebuild check owns that decision", () => {
  const { course, guide } = exampleCourse();
  const result = validateCourse(course, { guide: { ...guide, hash: "ffff" } });
  assert.equal(result.ok, true);
  assert.match(
    result.warnings.join("|"),
    /guide changed since the course was built/,
  );
});

test("picks: duplicates under one task, and a rejected pick coming back, are errors", () => {
  const { course, guide } = exampleCourse();
  const dup = structuredClone(course);
  dup.domains[0].groups[0].tasks[0].picks.push(pick());
  assert.match(
    validateCourse(dup, { guide }).errors.join("|"),
    /appears twice under one task/,
  );
  const twoTasks = structuredClone(course);
  twoTasks.domains[0].groups[0].tasks[1].picks.push(pick());
  assert.match(
    validateCourse(twoTasks, { guide }).errors.join("|"),
    /\/training\/modules\/intro-to-github is already shown under .*: a page appears once in a course/,
  );
  const back = structuredClone(course);
  back.domains[0].groups[0].tasks[0].picks.push(
    pick({
      target: {
        kind: "module",
        path: "/training/modules/entitlement-management",
      },
      title: "Entitlement management",
    }),
  );
  assert.match(
    validateCourse(back, { guide }).errors.join("|"),
    /was rejected by the maintainer and must not come back/,
  );
  const noReason = structuredClone(course);
  noReason.rejected = [{ taskKey: "x", path: "/p" }];
  assert.match(
    validateCourse(noReason, { guide }).errors.join("|"),
    /a rejected entry needs taskKey, path, reason and at/,
  );
});

test("URLs: a target that is not a current Learn page is an error with the reason; catalog titles are checked as a warning", () => {
  const { course, guide } = exampleCourse();
  const isCurrent = (path) =>
    path === "/azure/github/overview"
      ? { ok: false, reason: "moved to /azure/github/about" }
      : { ok: true };
  const result = validateCourse(course, { guide, isCurrent });
  assert.equal(result.ok, false);
  assert.match(
    result.errors.join("|"),
    /\/azure\/github\/overview is not a current Learn page \(moved to \/azure\/github\/about\)/,
  );
  assert.equal(result.errors.length, 1);
  const titles = validateCourse(course, {
    guide,
    titleNow: (path) =>
      path === "/training/modules/intro-to-github"
        ? { title: "Introduction to GitHub (updated)" }
        : null,
  });
  assert.equal(titles.ok, true);
  assert.match(
    titles.warnings.join("|"),
    /1 title is not Learn's present one, for example "Introduction to GitHub" is "Introduction to GitHub \(updated\)" now/,
  );
});

test("without a guide only the file itself is checked", () => {
  const { course } = exampleCourse();
  assert.equal(validateCourse(course).ok, true);
});

test("a P2 pick is a documentation page listed by a module and must say which (via)", () => {
  const p2 = (extra = {}) =>
    pick({
      target: { kind: "docs", path: "/azure/storage/blobs" },
      source: "P2",
      via: "/training/modules/configure-blob-storage",
      ...extra,
    });
  assert.deepEqual(pickProblems(p2()), []);
  assert.match(pickProblems(p2({ via: undefined })).join("|"), /needs via/);
  assert.match(
    pickProblems(p2({ via: "/training/modules/m/1-unit" })).join("|"),
    /needs via/,
  );
  assert.match(
    pickProblems(
      p2({ target: { kind: "module", path: "/training/modules/m" } }),
    ).join("|"),
    /target\.kind is docs/,
  );
  // elsewhere via is optional but must be a module path when present
  assert.deepEqual(pickProblems(pick({ via: "/training/modules/m" })), []);
  assert.match(
    pickProblems(pick({ via: "/azure/x" })).join("|"),
    /via must be a \/training\/modules\/<slug> path/,
  );
});

test("moduleOfPick: the module of a module or unit target, else the via module, else null", () => {
  assert.equal(
    moduleOfPick({ target: { kind: "module", path: "/training/modules/m" } }),
    "/training/modules/m",
  );
  assert.equal(
    moduleOfPick({
      target: { kind: "unit", path: "/training/modules/m/3-unit" },
    }),
    "/training/modules/m",
  );
  assert.equal(
    moduleOfPick({
      target: { kind: "docs", path: "/azure/x" },
      via: "/training/modules/m",
    }),
    "/training/modules/m",
  );
  assert.equal(
    moduleOfPick({ target: { kind: "docs", path: "/azure/x" } }),
    null,
  );
  assert.equal(moduleOfPick(undefined), null);
});

test("inputs.scope is required, well formed, and the fingerprint is the fingerprint of it", () => {
  const { course, guide } = exampleCourse();
  const errors = (change) =>
    validateCourse(change(structuredClone(course)), { guide }).errors.join("|");
  assert.match(
    errors((c) => (delete c.inputs.scope, c)),
    /inputs\.scope must be/,
  );
  assert.match(
    errors(
      (c) => ((c.inputs.scope.modules = [["/training/modules/x", "sig"]]), c),
    ),
    /inputs\.scope must be/,
  );
  assert.match(
    errors((c) => ((c.inputs.picked = [["/training/modules/x"]]), c)),
    /inputs\.picked must be a list/,
  );
  assert.match(
    errors((c) => ((c.inputs.scope.modules[0][1] = "another-sig"), c)),
    /scopeFingerprint is not the fingerprint of inputs\.scope/,
  );
  assert.equal(validateCourse(structuredClone(course), { guide }).ok, true);
  const noPicked = structuredClone(course);
  delete noPicked.inputs.picked;
  assert.match(
    validateCourse(noPicked, { guide }).errors.join("|"),
    /module \/training\/modules\/advanced-git-workflows is not recorded in inputs\.picked/,
  );
});

test("everything a pick depends on is recorded: P1/P2 modules in the official scope, other modules in inputs.picked", () => {
  const { course, guide } = exampleCourse();
  const errors = (change) =>
    validateCourse(change(structuredClone(course)), { guide }).errors.join("|");
  const tasks = (c) =>
    c.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  assert.match(
    errors(
      (c) => (
        (tasks(c)[0].picks[0].target.path = "/training/modules/not-in-scope"),
        c
      ),
    ),
    /its module \/training\/modules\/not-in-scope is not in inputs\.scope/,
  );
  assert.match(
    errors(
      (c) => ((tasks(c)[1].picks[0].via = "/training/modules/not-in-scope"), c),
    ),
    /not in inputs\.scope/,
  );
  // a docs page found by search alone depends on no module
  assert.equal(
    validateCourse(
      (() => {
        const c = structuredClone(course);
        tasks(c)[4].picks = [
          pick({
            target: { kind: "docs", path: "/azure/x" },
            source: "P4",
            evidence: "q",
            decision: { by: "maintainer", at: "2026-10-17" },
          }),
        ];
        return c;
      })(),
      { guide },
    ).ok,
    true,
  );
});

test("picks: hands-on material belongs on the lab page, so an exercise, a guided project, a tutorial or a quickstart is an error", () => {
  const { course, guide } = exampleCourse();
  const withPick = (extra) => {
    const copy = structuredClone(course);
    copy.domains[0].groups[0].tasks[0].picks.push(pick(extra));
    return validateCourse(copy, { guide }).errors.join("|");
  };
  assert.match(
    withPick({
      target: {
        kind: "unit",
        path: "/training/modules/intro-to-github/2-exercise-create-a-repository",
      },
      title: "Exercise - Create a repository",
    }),
    /is hands-on material \(exercise\); it belongs on the lab page, not in the course/,
  );
  assert.match(
    withPick({
      target: {
        kind: "docs",
        path: "/azure/github/quickstart-create-repository",
      },
      title: "Create a repository",
      source: "P2",
      via: "/training/modules/intro-to-github",
    }),
    /is hands-on material \(quickstart\)/,
  );
  assert.equal(
    withPick({
      target: { kind: "docs", path: "/azure/github/forks" },
      title: "About forks",
      source: "P2",
      via: "/training/modules/intro-to-github",
    }),
    "",
    "an ordinary docs page is fine",
  );
});

// ---- the pointer of a task without a module of its own to a module listed under another task
const pointerTask = (course) =>
  course.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.text === "Explain the GitHub Flow for collaboration");
const moduleHolder = (course) =>
  course.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find(
      (t) => t.text === "Describe the purpose and benefits of version control",
    );
const pointerTo = (course) => {
  const holder = moduleHolder(course);
  const module = holder.picks.find((p) => p.target.kind === "module");
  return {
    path: module.target.path,
    title: module.title,
    shownUnder: holder.key,
  };
};

test("a pointer to a module shown under another task is valid", () => {
  const { course } = exampleCourse();
  pointerTask(course).overlaps = [pointerTo(course)];
  const { ok, errors } = validateCourse(course);
  assert.deepEqual(errors, []);
  assert.equal(ok, true);
});

test("a task may point to the page that covers it next to supporting pages of its own, not next to a core one", () => {
  const { course } = exampleCourse();
  const tasks = course.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  const loose = tasks.find((t) =>
    t.text.startsWith("Describe GitHub accounts"),
  );
  assert.deepEqual(
    loose.picks.map((p) => [p.target.kind, p.class]),
    [["module", "supporting"]],
  );
  loose.overlaps = [pointerTo(course)];
  assert.deepEqual(validateCourse(course).errors, []);
  loose.picks[0].class = "core";
  delete loose.picks[0].relation;
  assert.match(
    validateCourse(course).errors.join("\n"),
    /has a module of its own that covers it/,
  );
  // the same for the documentation
  const docs = tasks.find((t) =>
    t.text.startsWith("Identify key Git concepts"),
  );
  const holder = tasks.find((t) => t.text.startsWith("Explain the difference"));
  docs.docOverlaps = [
    {
      path: holder.picks[0].target.path,
      title: holder.picks[0].title,
      shownUnder: holder.key,
    },
  ];
  assert.doesNotMatch(
    validateCourse(course).errors.join("\n"),
    /has documentation of its own/,
  );
});

test("a pointer is wrong when the module is shown elsewhere, the task has a module of its own, or it points to itself", () => {
  let { course } = exampleCourse();
  pointerTask(course).overlaps = [
    { ...pointerTo(course), shownUnder: pointerTask(course).key },
  ];
  assert.match(
    validateCourse(course).errors.join("\n"),
    /is shown under .*, not under/,
  );
  ({ course } = exampleCourse());
  moduleHolder(course).overlaps = [pointerTo(course)];
  assert.match(
    validateCourse(course).errors.join("\n"),
    /has a module of its own/,
  );
  ({ course } = exampleCourse());
  pointerTask(course).overlaps = [];
  assert.match(validateCourse(course).errors.join("\n"), /non-empty list/);
  ({ course } = exampleCourse());
  pointerTask(course).overlaps = [{ path: "/training/modules/x" }];
  assert.match(
    validateCourse(course).errors.join("\n"),
    /needs path, title and shownUnder/,
  );
});
