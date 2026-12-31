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
import { join } from "node:path";
import test, { after } from "node:test";
import { main as gatesMain } from "../../scripts/course-gates.mjs";
import { entryProblems, main } from "../../scripts/course-add.mjs";
import {
  addPages,
  dropPages,
  foundationsSheet,
  leaveOut,
  movePages,
  placeOf,
  sourceOf,
  taskOf,
} from "../../scripts/lib/course-add.mjs";
import {
  emptyDecisions,
  validateDecisions,
} from "../../scripts/lib/course-gates.mjs";
import { parseGuide } from "../../scripts/lib/course-guide.mjs";
import { validateCourse } from "../../scripts/lib/course-format.mjs";
import { asOfOfHeading } from "../../scripts/lib/guide-history.mjs";
import { exampleCourse, pick } from "./helpers/example-course.mjs";

const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const TODAY = "2026-12-25";
const keysOf = (course) =>
  course.domains.flatMap((d) =>
    d.groups.flatMap((g) => g.tasks.map((t) => t.key)),
  );
const clone = (value) => structuredClone(value);
const entry = (task, path, extra = {}) => ({
  task,
  path,
  title: `Title of ${path}`,
  quote: "A sentence of the page.",
  ...extra,
});
/** One page added to the example course, with what came out. */
function add(
  entries,
  { change, store = emptyDecisions("GH-900"), ...more } = {},
) {
  const { course, guide } = exampleCourse();
  const keys = keysOf(course);
  const courses = { current: course };
  change?.(courses, keys);
  const list = typeof entries === "function" ? entries(keys) : entries;
  const result = addPages({
    courses,
    store,
    entries: list,
    today: TODAY,
    ...more,
  });
  return { ...result, keys, guide, course: result.courses.current };
}

test("a page goes to the task as a core card and into the decision list", () => {
  const { course, store, keys, results, problems, guide } = add((k) => [
    entry(k[5], "/azure/github/markdown"),
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(taskOf(course, keys[5]).picks, [
    {
      target: { kind: "docs", path: "/azure/github/markdown" },
      title: "Title of /azure/github/markdown",
      class: "core",
      source: "P4",
      evidence: "A sentence of the page.",
      decision: { by: "maintainer", at: TODAY },
    },
  ]);
  assert.deepEqual(store.decisions, [
    {
      task: keys[5],
      target: "/azure/github/markdown",
      decision: "accept",
      class: "core",
      reason: "A sentence of the page.",
      by: "maintainer",
      at: TODAY,
      pinned: true,
      title: "Title of /azure/github/markdown",
    },
  ]);
  assert.equal(results[0].files.current.how, "card");
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  assert.deepEqual(validateDecisions(store, "GH-900"), []);
});

test("nothing that is given is changed", () => {
  const { course } = exampleCourse();
  const store = emptyDecisions("GH-900");
  const before = JSON.stringify([course, store]);
  addPages({
    courses: { current: course },
    store,
    entries: [entry(keysOf(course)[5], "/azure/github/markdown")],
    today: TODAY,
  });
  assert.equal(JSON.stringify([course, store]), before);
});

test("where a page comes from is said the way the builder says it", () => {
  const { course } = exampleCourse();
  const links = new Map([
    ["/training/modules/intro-to-github", ["/azure/github/forks"]],
    ["/training/modules/not-of-the-exam", ["/azure/github/wikis"]],
  ]);
  const of = (kind, path) => sourceOf(course, { kind, path }, links);
  assert.deepEqual(of("docs", "/azure/github/forks"), {
    source: "P2",
    via: "/training/modules/intro-to-github",
  });
  assert.deepEqual(of("docs", "/azure/github/wikis"), { source: "P4" });
  assert.deepEqual(of("module", "/training/modules/intro-to-github"), {
    source: "P1",
  });
  assert.deepEqual(of("module", "/training/modules/other"), { source: "P3" });
  assert.deepEqual(of("github", "/en/get-started/wikis"), { source: "P6" });
});

test("the module of another course is recorded with its signature, or refused without one", () => {
  const path = "/training/modules/a-module";
  const { course, keys, store } = add((k) => [
    entry(k[4], path, { unitSig: "sig-a" }),
  ]);
  assert.equal(taskOf(course, keys[4]).picks[0].source, "P3");
  assert.deepEqual(course.inputs.picked, [
    [path, "sig-a"],
    ["/training/modules/advanced-git-workflows", "sig-advanced"],
    ["/training/modules/git-basics", "sig-basics"],
  ]);
  // learnsync's catalog names a module, so the decision needs no title
  assert.equal(store.decisions[0].title, undefined);
  const refused = add((k) => [entry(k[4], path)]);
  assert.equal(refused.problems.length, 1);
  assert.match(refused.problems[0], /catalog does not know this module/);
  assert.deepEqual(taskOf(refused.course, keys[4]).picks, []);
});

test("a page the course shows under another task becomes a pointer, and stays where it is", () => {
  const path = "/azure/github/overview";
  const { course, store, keys, results, guide } = add((k) => [
    entry(k[5], path),
  ]);
  assert.deepEqual(results[0].files.current, {
    how: "pointer",
    under: keys[1],
  });
  assert.deepEqual(taskOf(course, keys[5]), {
    ...taskOf(exampleCourse().course, keys[5]),
    docOverlaps: [{ path, title: "What is GitHub?", shownUnder: keys[1] }],
  });
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  // both tasks have the page, and it is pinned where it is shown: a rebuild writes the pointer again
  assert.deepEqual(
    store.decisions.map((d) => [d.task, d.class, d.pinned ?? false]),
    [
      [keys[5], "core", false],
      [keys[1], "core", true],
    ],
  );
  assert.deepEqual(validateDecisions(store, "GH-900"), []);
});

test("a module gets its own kind of pointer, and a supporting page keeps its relation when it is pinned", () => {
  const path = "/training/modules/advanced-git-workflows";
  const { course, store, keys, guide } = add((k) => [entry(k[5], path)]);
  assert.deepEqual(taskOf(course, keys[5]).overlaps, [
    { path, title: "Advanced Git workflows", shownUnder: keys[3] },
  ]);
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  const pinned = store.decisions.find((d) => d.task === keys[3]);
  assert.equal(pinned.class, "supporting");
  assert.equal(pinned.relation, "deeper");
  assert.equal(pinned.reason, "The same feature in more depth.");
  assert.equal(pinned.pinned, true);
});

test("a task that a page of its own covers gets no pointer, and one with a pointer loses it for its own page", () => {
  const own = add((k) => [entry(k[2], "/training/modules/intro-to-github")]);
  assert.equal(own.results[0].files.current.how, "own");
  assert.equal(taskOf(own.course, own.keys[2]).overlaps, undefined);
  // the page is remembered for the task all the same
  assert.equal(own.store.decisions[0].task, own.keys[2]);
  assert.equal(own.store.decisions[0].pinned, undefined);
  const both = add((k) => [
    entry(k[5], "/azure/github/overview"),
    entry(k[5], "/azure/github/markdown"),
  ]);
  const task = taskOf(both.course, both.keys[5]);
  assert.equal(task.docOverlaps, undefined);
  assert.equal(task.picks.length, 1);
  assert.deepEqual(
    validateCourse(both.course, { guide: both.guide }).errors,
    [],
  );
});

test("a task with nothing but supporting pages keeps them and points to the page that covers it", () => {
  const path = "/azure/github/overview";
  const { course, keys, results, guide } = add((k) => [entry(k[2], path)]);
  assert.deepEqual(results[0].files.current, {
    how: "pointer",
    under: keys[1],
  });
  assert.deepEqual(taskOf(course, keys[2]), {
    ...taskOf(exampleCourse().course, keys[2]),
    docOverlaps: [{ path, title: "What is GitHub?", shownUnder: keys[1] }],
  });
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  // another supporting page is no reason to send the reader elsewhere
  const loose = add((k) => [
    entry(k[2], path, {
      class: "supporting",
      relation: "deeper",
      why: "More about it.",
    }),
  ]);
  assert.equal(loose.results[0].files.current.how, "own");
  assert.equal(taskOf(loose.course, loose.keys[2]).docOverlaps, undefined);
  // a supporting page of its own leaves the pointer alone, a core one takes its place
  const extra = { class: "supporting", relation: "deeper", why: "More." };
  const both = add((k) => [
    entry(k[5], path),
    entry(k[5], "/azure/github/zzz", extra),
  ]);
  assert.equal(taskOf(both.course, both.keys[5]).docOverlaps.length, 1);
  assert.equal(taskOf(both.course, both.keys[5]).picks.length, 1);
  assert.deepEqual(
    validateCourse(both.course, { guide: both.guide }).errors,
    [],
  );
});

test("a supporting page that covers the task becomes a core one, in the course and in the decision list", () => {
  const path = "/azure/github/branches";
  const { course, store, keys, results, guide } = add((k) => [
    entry(k[2], "/azure/github/overview"),
    entry(k[2], path),
  ]);
  // the pages of a task go in by address
  assert.deepEqual(
    results.map((r) => [r.entry.path, r.files.current.how]),
    [
      [path, "raised"],
      ["/azure/github/overview", "own"],
    ],
  );
  const task = taskOf(course, keys[2]);
  const raised = task.picks.find((p) => p.target.path === path);
  assert.equal(raised.class, "core");
  assert.equal(raised.relation, undefined);
  assert.equal(raised.why, undefined);
  assert.equal(raised.decision.by, "maintainer");
  assert.equal(task.picks.length, 2, "the page is there once");
  assert.equal(task.docOverlaps, undefined, "it needs no other page now");
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  const decision = store.decisions.find((d) => d.target === path);
  assert.deepEqual(
    [decision.task, decision.class, decision.pinned],
    [keys[2], "core", true],
  );
  // an earlier decision that called it supporting is changed, not repeated
  const before = emptyDecisions("GH-900");
  before.decisions.push({
    task: keys[2],
    target: path,
    decision: "accept",
    class: "supporting",
    relation: "deeper",
    reason: "An earlier reason.",
    by: "maintainer",
    at: "2026-10-17",
    title: "About branches",
  });
  const again = add([entry(keys[2], path)], { store: before });
  assert.deepEqual(
    again.store.decisions.map((d) => [d.class, d.relation, d.reason, d.at]),
    [["core", undefined, "A sentence of the page.", TODAY]],
  );
  assert.deepEqual(validateDecisions(again.store, "GH-900"), []);
  // a core page stays one, whatever the list says
  const extra = { class: "supporting", relation: "deeper", why: "More." };
  const kept = add((k) => [entry(k[1], "/azure/github/overview", extra)]);
  assert.equal(kept.results[0].files.current.how, "there");
  assert.equal(taskOf(kept.course, kept.keys[1]).picks[0].class, "core");
});

test("a page is shown once: the first task of the list gets the card, the next one points to it", () => {
  const path = "/azure/github/markdown";
  const { results, store, keys, course, guide } = add((k) => [
    entry(k[5], path),
    entry(k[6], path),
  ]);
  assert.deepEqual(
    results.map((r) => r.files.current),
    [{ how: "card" }, { how: "pointer", under: keys[5] }],
  );
  assert.deepEqual(
    store.decisions.map((d) => [d.task, d.pinned ?? false]),
    [
      [keys[5], true],
      [keys[6], false],
    ],
  );
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
});

test("the pages of a task stand in the builder's order", () => {
  const { course, keys } = add((k) => [
    entry(k[2], "/azure/github/z"),
    entry(k[2], "/azure/github/a"),
    entry(k[2], "/training/modules/x", { unitSig: "sig-x" }),
  ]);
  assert.deepEqual(
    taskOf(course, keys[2]).picks.map((p) => p.target.path),
    [
      "/training/modules/x",
      "/training/modules/git-basics",
      "/azure/github/a",
      "/azure/github/z",
      "/azure/github/branches",
    ],
  );
});

test("a supporting page says how it relates to the task and why", () => {
  const extra = {
    class: "supporting",
    relation: "operate",
    why: "You watch the runs afterwards.",
  };
  const { course, keys, store, guide } = add((k) => [
    entry(k[5], "/azure/github/runs", extra),
  ]);
  const [added] = taskOf(course, keys[5]).picks;
  assert.equal(added.relation, "operate");
  assert.equal(added.why, "You watch the runs afterwards.");
  assert.equal(store.decisions[0].relation, "operate");
  assert.deepEqual(validateCourse(course, { guide }).errors, []);
  assert.deepEqual(validateDecisions(store, "GH-900"), []);
});

test("what the maintainer rejected, a fundamentals page and an unknown task are refused", () => {
  const rejectedInCourse = add((k) => [
    entry(k[0], "/training/modules/entitlement-management", { unitSig: "s" }),
  ]);
  assert.match(
    rejectedInCourse.problems[0],
    /the maintainer rejected this page/,
  );
  assert.deepEqual(rejectedInCourse.store.decisions, []);

  const { course } = exampleCourse();
  const [key] = keysOf(course);
  const store = emptyDecisions("GH-900");
  store.decisions.push({
    task: key,
    target: "/azure/no",
    decision: "reject",
    reason: "other product",
    by: "maintainer",
    at: "2026-10-17",
  });
  const rejected = add([entry(key, "/azure/no")], { store });
  assert.match(rejected.problems[0], /on 2026-10-17 \(other product\)/);
  assert.equal(rejected.store.decisions.length, 1);

  const fundamentals = add((k) => [entry(k[5], "/azure/github/what")], {
    change: ({ current }) => {
      current.domains[0].groups[0].foundations = [
        pick({
          target: { kind: "docs", path: "/azure/github/what" },
          class: "foundation",
          source: "P4",
          why: "The basics.",
          evidence: "The basics of it.",
        }),
      ];
    },
  });
  assert.match(fundamentals.problems[0], /one of the fundamentals/);
  assert.match(add([entry("a/b/c", "/azure/x")]).problems[0], /has this task/);
});

test("what was accepted before is kept, and pinned when it becomes a card", () => {
  const { course } = exampleCourse();
  const keys = keysOf(course);
  const store = emptyDecisions("GH-900");
  store.decisions.push({
    task: keys[5],
    target: "/azure/x",
    decision: "accept",
    class: "core",
    reason: "An earlier reason.",
    by: "maintainer",
    at: "2026-10-17",
    title: "X",
  });
  const again = add([entry(keys[5], "/azure/x")], { store });
  assert.deepEqual(again.store.decisions, [
    { ...store.decisions[0], pinned: true },
  ]);
  // and a page the task has already changes nothing
  const there = add([entry(keys[1], "/azure/github/overview")]);
  assert.equal(there.results[0].files.current.how, "there");
  assert.equal(taskOf(there.course, keys[1]).picks.length, 1);
});

test("every course file that has the task gets the page, and the decision list only what a rebuild reads", () => {
  const { course } = exampleCourse();
  const keys = keysOf(course);
  // the upcoming course has one task reworded (a new key), the previous one had a task that is gone
  const next = clone(course);
  const old = taskOf(next, keys[5]);
  old.key = `${keys[5]}-and-comments`;
  old.text = `${old.text} and comments`;
  const previous = clone(course);
  taskOf(previous, keys[6]).key = "understand/old-group/a-task-that-left";
  const run = (entries) =>
    addPages({
      courses: { current: course, next, previous },
      store: emptyDecisions("GH-900"),
      entries,
      today: TODAY,
    });
  const both = run([entry(keys[7], "/azure/x")]);
  assert.deepEqual(both.results[0].files, {
    current: { how: "card" },
    next: { how: "card" },
    previous: { how: "card" },
  });
  assert.equal(both.store.decisions.length, 1);
  for (const c of Object.values(both.courses))
    assert.equal(placeOf(c, "/azure/x").task.key, keys[7]);

  // the reworded task: its decision moves along on the day the upcoming course takes over, so there is only one
  const reworded = run([
    entry(keys[5], "/azure/y"),
    entry(old.key, "/azure/y"),
  ]);
  assert.deepEqual(reworded.problems, []);
  assert.deepEqual(reworded.results[1].files, {
    current: { how: "absent" },
    next: { how: "card" },
    previous: { how: "absent" },
  });
  assert.deepEqual(
    reworded.store.decisions.map((d) => d.task),
    [keys[5]],
  );
  // a task only the upcoming course has is remembered under its own key
  assert.deepEqual(
    run([entry(old.key, "/azure/y")]).store.decisions.map((d) => d.task),
    [old.key],
  );
  // a page for a task both have and one only the upcoming course has: the card is under the task both have, whatever
  // the order of the list
  const shared = run([entry(old.key, "/azure/w"), entry(keys[7], "/azure/w")]);
  assert.equal(placeOf(shared.courses.next, "/azure/w").task.key, keys[7]);
  assert.deepEqual(taskOf(shared.courses.next, old.key).docOverlaps, [
    { path: "/azure/w", title: "Title of /azure/w", shownUnder: keys[7] },
  ]);
  // a previous course is never built again
  const left = run([
    entry("understand/old-group/a-task-that-left", "/azure/z"),
  ]);
  assert.equal(left.results[0].files.previous.how, "card");
  assert.deepEqual(left.store.decisions, []);
});

test("a dropped page leaves every course file with its pointers and is rejected for its tasks", () => {
  const { course, guide } = exampleCourse();
  const keys = keysOf(course);
  const path = "/azure/github/markdown";
  // the course in force: a card under one task, a pointer to it under another
  const { courses, store } = addPages({
    courses: { current: course, next: clone(course), previous: clone(course) },
    store: emptyDecisions("GH-900"),
    entries: [
      entry(keys[5], path),
      entry(keys[6], path),
      entry(keys[4], "/azure/github/forks"),
    ],
    today: TODAY,
  });
  const before = JSON.stringify([courses, store]);
  const reason = "Microsoft ended it.";
  const dropped = dropPages({
    courses,
    store,
    entries: [{ path, reason }],
    today: TODAY,
  });
  assert.equal(JSON.stringify([courses, store]), before, "nothing is changed");
  assert.deepEqual(dropped.problems, []);
  for (const name of ["current", "next", "previous"]) {
    const after = dropped.courses[name];
    assert.doesNotMatch(
      JSON.stringify(after.domains),
      new RegExp(path),
      `${name} has no card and no pointer`,
    );
    assert.deepEqual(
      after.rejected.filter((r) => r.path === path).map((r) => r.taskKey),
      [keys[5], keys[6]].sort(),
    );
    assert.deepEqual(validateCourse(after, { guide }).errors, []);
    assert.deepEqual(
      dropped.results[0].files[name].toSorted(),
      [keys[5], keys[6]].sort(),
    );
  }
  // the decision list says so, and still says everything else
  assert.deepEqual(
    dropped.store.decisions
      .filter((d) => d.target === path)
      .map((d) => [d.task, d.decision, d.reason, d.by, d.at])
      .sort(),
    [keys[5], keys[6]]
      .map((task) => [task, "reject", reason, "maintainer", TODAY])
      .sort(),
  );
  assert.equal(
    dropped.store.decisions.filter((d) => d.target === "/azure/github/forks")
      .length,
    1,
  );
  assert.deepEqual(validateDecisions(dropped.store, "GH-900"), []);
  // and the page cannot be added to the task again by accident
  const again = addPages({
    courses: dropped.courses,
    store: dropped.store,
    entries: [entry(keys[5], path)],
    today: TODAY,
  });
  assert.match(again.problems[0], /reject/);
});

test("a dropped module takes its signature along, and a dropped basics page is rejected for its skill group", () => {
  const { course } = exampleCourse();
  const [module] = [...course.inputs.picked][0];
  const { courses, problems } = dropPages({
    courses: { current: course },
    store: emptyDecisions("GH-900"),
    entries: [{ path: module, reason: "Gone." }],
    today: TODAY,
  });
  assert.deepEqual(problems, []);
  assert.ok(!courses.current.inputs.picked.some(([p]) => p === module));

  const group = course.domains[0].groups[0];
  group.foundations = [
    pick({
      target: { kind: "docs", path: "/azure/github/basics" },
      class: "foundation",
    }),
  ];
  const basics = dropPages({
    courses: { current: course },
    store: emptyDecisions("GH-900"),
    entries: [{ path: "/azure/github/basics", reason: "Ended." }],
    today: TODAY,
  });
  assert.ok(
    !Object.hasOwn(basics.courses.current.domains[0].groups[0], "foundations"),
  );
  assert.match(basics.store.decisions[0].task, /\/@foundations$/);

  const unknown = dropPages({
    courses: { current: course },
    store: emptyDecisions("GH-900"),
    entries: [{ path: "/azure/nowhere", reason: "Ended." }],
    today: TODAY,
  });
  assert.match(unknown.problems[0], /no course of the exam has this page/);
  assert.deepEqual(unknown.store.decisions, []);
});

// ---- a page of the fundamentals moves to the skill group it introduces
const groupKeyOf = (key) => key.split("/").slice(0, 2).join("/");
const groupsOf = (course) => course.domains.flatMap((d) => d.groups);
const basic = (path, extra = {}) =>
  pick({
    target: { kind: path.startsWith("/training/") ? "module" : "docs", path },
    title: `Title of ${path}`,
    class: "foundation",
    source: path.startsWith("/training/") ? "P1" : "P4",
    why: "A concept.",
    evidence: "A sentence of the page.",
    ...extra,
  });
/** The example course with fundamentals in its first two skill groups, and the keys of these groups. */
function withBasics(first, second) {
  const { course, guide } = exampleCourse();
  const [one, two] = groupsOf(course);
  Object.assign(one, { foundations: first });
  if (second) Object.assign(two, { foundations: second });
  const [a, b] = [one, two].map((g) => groupKeyOf(g.tasks[0].key));
  return { course, guide, one, two, a, b };
}
const move = (courses, entries, store = emptyDecisions("GH-900")) =>
  movePages({ courses, store, entries, today: TODAY });
const pathsOf = (group) => (group.foundations ?? []).map((p) => p.target.path);

test("an introduction moves to the skill group it belongs to and is pinned there", () => {
  const { course, guide, a, b } = withBasics(
    [basic("/azure/github/basics"), basic("/azure/github/wikis")],
    [basic("/azure/github/markdown")],
  );
  const before = JSON.stringify(course);
  const { courses, store, results, problems } = move({ current: course }, [
    { path: "/azure/github/wikis", to: b, why: "Explains wikis." },
  ]);
  assert.deepEqual(problems, []);
  assert.equal(JSON.stringify(course), before, "nothing given is changed");
  const [one, two] = groupsOf(courses.current);
  assert.deepEqual(pathsOf(one), ["/azure/github/basics"]);
  assert.deepEqual(pathsOf(two), [
    "/azure/github/markdown",
    "/azure/github/wikis",
  ]);
  assert.deepEqual(two.foundations[1], {
    ...basic("/azure/github/wikis"),
    why: "Explains wikis.",
    decision: { by: "maintainer", at: TODAY },
  });
  assert.deepEqual(results[0].files, {
    current: {
      how: "moved",
      from: `${a}/@foundations`,
      to: `${b}/@foundations`,
    },
  });
  assert.deepEqual(store.decisions, [
    {
      task: `${b}/@foundations`,
      target: "/azure/github/wikis",
      decision: "accept",
      class: "foundation",
      reason: "Explains wikis.",
      by: "maintainer",
      at: TODAY,
      pinned: true,
      title: "Title of /azure/github/wikis",
    },
  ]);
  assert.deepEqual(validateCourse(courses.current, { guide }).errors, []);
  assert.deepEqual(validateDecisions(store, "GH-900"), []);
});

test("a skill group that loses its last introduction has none, and one without any gets its first before the tasks", () => {
  const { course, guide, b } = withBasics([basic("/azure/github/basics")]);
  const { courses } = move({ current: course }, [
    { path: "/azure/github/basics", to: `${b}/@foundations`, why: "Why." },
  ]);
  const [one, two] = groupsOf(courses.current);
  assert.ok(!Object.hasOwn(one, "foundations"));
  assert.deepEqual(Object.keys(two), ["title", "foundations", "tasks"]);
  assert.deepEqual(pathsOf(two), ["/azure/github/basics"]);
  assert.deepEqual(validateCourse(courses.current, { guide }).errors, []);
});

const basicsEntry = (group, path, extra = {}) =>
  entry(`${group}/@foundations`, path, { why: "Explains it.", ...extra });

test("a page is added to the introductions of a skill group, with what it teaches", () => {
  const { course, guide, b } = withBasics([basic("/azure/github/basics")]);
  const before = JSON.stringify(course);
  const { courses, store, results, problems } = addPages({
    courses: { current: course },
    store: emptyDecisions("GH-900"),
    entries: [basicsEntry(b, "/azure/github/wikis")],
    today: TODAY,
  });
  assert.deepEqual(problems, []);
  assert.equal(JSON.stringify(course), before, "nothing given is changed");
  const [one, two] = groupsOf(courses.current);
  assert.deepEqual(pathsOf(one), ["/azure/github/basics"]);
  assert.deepEqual(two.foundations, [
    {
      target: { kind: "docs", path: "/azure/github/wikis" },
      title: "Title of /azure/github/wikis",
      class: "foundation",
      source: "P4",
      why: "Explains it.",
      evidence: "A sentence of the page.",
      decision: { by: "maintainer", at: TODAY },
    },
  ]);
  assert.deepEqual(results[0].files, { current: { how: "card" } });
  assert.deepEqual(store.decisions, [
    {
      task: `${b}/@foundations`,
      target: "/azure/github/wikis",
      decision: "accept",
      class: "foundation",
      reason: "Explains it.",
      by: "maintainer",
      at: TODAY,
      pinned: true,
      title: "Title of /azure/github/wikis",
    },
  ]);
  assert.deepEqual(validateCourse(courses.current, { guide }).errors, []);
  assert.deepEqual(validateDecisions(store, "GH-900"), []);
  // a second time nothing changes
  const again = addPages({
    courses,
    store,
    entries: [basicsEntry(b, "/azure/github/wikis")],
    today: TODAY,
  });
  assert.deepEqual(again.problems, []);
  assert.deepEqual(again.courses, courses);
  assert.deepEqual(again.store, store);
});

test("every version of the course gets the introduction, under the key the skill group has there", () => {
  const { course, b } = withBasics([basic("/azure/github/basics")]);
  const next = clone(course);
  const renamed = `${b}-new`;
  for (const task of groupsOf(next)[1].tasks)
    task.key = task.key.replace(b, renamed);
  const { courses, store, problems } = addPages({
    courses: { current: course, next },
    store: emptyDecisions("GH-900"),
    entries: [basicsEntry(b, "/azure/github/wikis")],
    today: TODAY,
  });
  assert.deepEqual(problems, []);
  for (const name of ["current", "next"])
    assert.deepEqual(pathsOf(groupsOf(courses[name])[1]), [
      "/azure/github/wikis",
    ]);
  // the decision list has the keys of the course in force
  assert.deepEqual(
    store.decisions.map((d) => d.task),
    [`${b}/@foundations`],
  );
});

test("an introduction that the course shows already, or for a group it does not have, is not added", () => {
  const { course, a, b } = withBasics([basic("/azure/github/basics")]);
  const task = groupsOf(course)[0].tasks.find((t) => t.picks.length);
  const shown = task.picks[0].target.path;
  const { problems, courses } = addPages({
    courses: { current: course },
    store: emptyDecisions("GH-900"),
    entries: [
      basicsEntry(b, "/azure/github/basics"),
      basicsEntry(b, shown),
      basicsEntry("no-domain/no-group", "/azure/github/wikis"),
    ],
    today: TODAY,
  });
  assert.equal(problems.length, 3);
  assert.ok(
    problems.some(
      (p) => p.includes(`${a}/@foundations`) && /move it instead/.test(p),
    ),
    problems.join("\n"),
  );
  assert.ok(problems.some((p) => p.includes(task.key)));
  assert.ok(
    problems.some((p) => /no course of the exam has this task/.test(p)),
  );
  assert.equal(groupsOf(courses.current)[1].foundations, undefined);
});

test("a moved introduction stands where the builder puts it: general concepts first, then the order of the tasks", () => {
  const { course, two, b } = withBasics(
    [
      basic("/azure/github/general"),
      basic("/training/modules/general", { title: "General module" }),
    ],
    [],
  );
  // two introductions of the group's tasks, found by the words of the tasks
  two.foundations = [
    basic("/azure/github/first", { title: two.tasks[0].text }),
    basic("/azure/github/last", { title: two.tasks.at(-1).text }),
  ];
  const { courses } = move({ current: course }, [
    { path: "/azure/github/general", to: b, why: "Zzz." },
    { path: "/training/modules/general", to: b, why: "Zzz." },
  ]);
  assert.deepEqual(pathsOf(groupsOf(courses.current)[1]), [
    "/training/modules/general",
    "/azure/github/general",
    "/azure/github/first",
    "/azure/github/last",
  ]);
});

test("every version of the course moves the page, under the key the skill group has there", () => {
  const { course, a, b } = withBasics([basic("/azure/github/basics")]);
  // the upcoming course gives the second skill group another key; the previous one shows the page under a task
  const next = clone(course);
  const renamed = `${b}-new`;
  for (const task of groupsOf(next)[1].tasks)
    task.key = task.key.replace(b, renamed);
  const previous = clone(course);
  delete groupsOf(previous)[0].foundations;
  const holder = groupsOf(previous)[2].tasks[0];
  holder.picks = [
    pick({ target: { kind: "docs", path: "/azure/github/basics" } }),
  ];
  const { courses, store, results, problems } = move(
    { current: course, next, previous },
    [{ path: "/azure/github/basics", to: b, why: "Why." }],
  );
  assert.deepEqual(problems, []);
  assert.deepEqual(results[0].files, {
    current: {
      how: "moved",
      from: `${a}/@foundations`,
      to: `${b}/@foundations`,
    },
    next: {
      how: "moved",
      from: `${a}/@foundations`,
      to: `${renamed}/@foundations`,
    },
    previous: { how: "stays", from: holder.key },
  });
  assert.deepEqual(pathsOf(groupsOf(courses.next)[1]), [
    "/azure/github/basics",
  ]);
  // the decision list has the keys of the course in force
  assert.deepEqual(
    store.decisions.map((d) => [d.task, d.pinned]),
    [[`${b}/@foundations`, true]],
  );
});

test("a page moved again is pinned at its last place only", () => {
  const { course, a, b } = withBasics([basic("/azure/github/basics")]);
  const once = move({ current: course }, [
    { path: "/azure/github/basics", to: b, why: "First." },
  ]);
  const twice = move(
    once.courses,
    [{ path: "/azure/github/basics", to: a, why: "Second." }],
    once.store,
  );
  assert.deepEqual(twice.problems, []);
  assert.deepEqual(
    twice.store.decisions.map((d) => [d.task, d.reason, d.pinned ?? false]),
    [
      [`${b}/@foundations`, "First.", false],
      [`${a}/@foundations`, "Second.", true],
    ],
  );
  assert.deepEqual(validateDecisions(twice.store, "GH-900"), []);
  // to a group where it stands already: nothing moves, and the decision is written once
  const again = move(
    twice.courses,
    [{ path: "/azure/github/basics", to: a, why: "Second." }],
    twice.store,
  );
  assert.equal(again.results[0].files.current.how, "there");
  assert.deepEqual(again.courses, twice.courses);
  assert.equal(again.store.decisions.length, 2);
});

test("the sheet of a course lists every skill group with its key, its tasks and its introductions", () => {
  const { course, one, two, a, b } = withBasics([
    basic("/azure/github/basics"),
  ]);
  const lines = foundationsSheet(course);
  assert.deepEqual(lines.slice(0, 4), [
    `1. ${one.title}`,
    `   key: ${a}`,
    `   tasks: ${one.tasks.map((t) => t.text).join(" | ")}`,
    "   - Title of /azure/github/basics (/azure/github/basics): A concept.",
  ]);
  assert.deepEqual(lines.slice(4, 6), [`2. ${two.title}`, `   key: ${b}`]);
  assert.equal(
    lines.filter((line) => /^\d+\. /.test(line)).length,
    groupsOf(course).length,
  );
});

test("a page under a task, an unknown page or group and a rejected place are said", () => {
  const { course, a, b } = withBasics([
    basic("/azure/github/basics"),
    basic("/azure/github/wikis"),
  ]);
  course.rejected.push({
    taskKey: `${b}/@foundations`,
    path: "/azure/github/wikis",
    reason: "Not here.",
    at: TODAY,
  });
  const store = emptyDecisions("GH-900");
  store.decisions.push({
    task: `${b}/@foundations`,
    target: "/azure/github/basics",
    decision: "reject",
    reason: "Not here.",
    by: "maintainer",
    at: TODAY,
  });
  const why = "Why.";
  const { problems } = move(
    { current: course },
    [
      { path: "/azure/github/overview", to: b, why },
      { path: "/azure/github/nowhere", to: b, why },
      { path: "/azure/github/basics", to: "no/such-group", why },
      { path: "/azure/github/basics", to: b, why },
      { path: "/azure/github/wikis", to: b, why },
      { path: "/azure/github/wikis", to: a, why },
    ],
    store,
  );
  assert.equal(problems.length, 5);
  assert.match(problems[0], /shown under the task .*, not among the fund/);
  assert.match(problems[1], /no course of the exam has this page/);
  assert.match(problems[2], /there is no such skill group/);
  assert.match(problems[3], /rejected this page for this skill group on 20/);
  assert.match(problems[4], /rejected this page for this skill group$/);
});

test("a module of Microsoft's own course is left out with a reason, and comes back when a skill gets it", () => {
  const module = "/training/modules/intro-to-github";
  const { course } = exampleCourse();
  const store = emptyDecisions("GH-900");
  const leave = (courses, ...entries) =>
    leaveOut({ courses, store, entries, today: TODAY });

  // the course shows it: it is dropped there instead, and that says why it is left out too
  const shown = leave({ current: course }, { path: module, reason: "No." });
  assert.match(shown.problems[0], /the course shows it under .*drop it/);
  assert.equal(shown.store.leftOut, undefined);
  const dropped = dropPages({
    courses: { current: course },
    store,
    entries: [{ path: module, reason: "It fits no skill." }],
    today: TODAY,
  });
  const [left] = dropped.store.leftOut;
  assert.deepEqual(left, {
    target: module,
    reason: "It fits no skill.",
    at: TODAY,
  });
  assert.deepEqual(validateDecisions(dropped.store, "GH-900"), []);

  // a page of another course, or a documentation page, is no question
  const other = leave(
    { current: course },
    { path: "/training/modules/git-basics", reason: "No." },
    { path: "/azure/github/forks", reason: "No." },
  );
  assert.equal(other.problems.length, 2);
  assert.match(other.problems[0], /not a module of Microsoft's own course/);

  // left out once more with better words: one entry, the new reason
  const again = leaveOut({
    courses: dropped.courses,
    store: dropped.store,
    entries: [{ path: module, reason: "Better words." }],
    today: "2026-12-26",
  });
  assert.deepEqual(again.problems, []);
  assert.deepEqual(again.store.leftOut, [
    { target: module, reason: "Better words.", at: "2026-12-26" },
  ]);
  assert.equal(dropped.store.leftOut[0].reason, "It fits no skill.");

  // a skill that had no part in the drop takes it after all
  const key = keysOf(course).find(
    (k) =>
      !dropped.store.decisions.some((d) => d.task === k && d.target === module),
  );
  const back = addPages({
    courses: dropped.courses,
    store: again.store,
    entries: [entry(key, module)],
    today: TODAY,
  });
  assert.deepEqual(back.problems, []);
  assert.equal(back.store.leftOut, undefined);
  assert.deepEqual(validateDecisions(back.store, "GH-900"), []);
});

// ---------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------

const MARKDOWN = `---
title: "Work with Markdown | Microsoft Learn"
description: "How to write."
---
# Work with Markdown

Use [headings](/x) to structure a long issue.
`;

/** A repo root with the example course, its guide history and page, a learnsync checkout and a site. */
function world({ previous = false } = {}) {
  const { course, fixture } = exampleCourse();
  const lines = [
    "## Skills measured as of October 14, 2026",
    ...fixture.lines.slice(
      fixture.lines.findIndex((l) => /^#{1,6}\s+skills at a glance/i.test(l)),
    ),
  ];
  const root = mkdtempSync(join(tmpdir(), "course-add-"));
  temps.push(root);
  const data = (...p) => join(root, "src", "data_files", ...p);
  const pages = join(root, "src", "content", "docs", "courses");
  const learnsync = join(root, "learnsync");
  for (const d of [
    data("courses"),
    data("course-decisions"),
    data("study-guide-history"),
    pages,
    join(learnsync, "data"),
  ])
    mkdirSync(d, { recursive: true });
  const write = (file, value) => writeFileSync(file, JSON.stringify(value));
  course.inputs.guideVersion = {
    n: 2,
    asOf: asOfOfHeading(lines[0]),
    firstSeen: "2026-10-15",
  };
  write(data("courses", "GH-900.json"), course);
  write(data("study-guide-history", "GH-900.json"), {
    schemaVersion: 1,
    code: "GH-900",
    versions: [
      { n: 1, asOf: "2026-01-01", firstSeen: "2026-01-01", lines },
      {
        n: 2,
        asOf: asOfOfHeading(lines[0]),
        firstSeen: "2026-10-15",
        lines: [...lines, ""],
      },
    ],
  });
  if (previous) {
    const before = clone(course);
    before.inputs.guideVersion = {
      n: 1,
      asOf: "2026-01-01",
      firstSeen: "2026-01-01",
    };
    write(data("courses", "GH-900.previous.json"), before);
    const none = { added: 0, removed: 0 };
    write(data("course-changes.json"), {
      "GH-900": {
        2: {
          from: 1,
          asOf: "2026-10-14",
          modules: none,
          docs: none,
          other: none,
        },
      },
    });
  }
  write(join(learnsync, "data", "docs-catalog.json"), [
    { url: "https://docs.github.com/azure/markdown", title: "Not this one" },
    {
      url: "https://learn.microsoft.com/azure/markdown",
      title: "Work with Markdown - Azure DevOps",
    },
  ]);
  write(join(learnsync, "data", "learn-catalog.json"), {
    modules: [
      {
        path: "/training/modules/markdown",
        title: "Communicate with Markdown",
        unitSig: "sig-md",
      },
    ],
  });
  write(join(learnsync, "data", "module-links.json"), {
    modules: [
      {
        path: "/training/modules/intro-to-github",
        links: [
          { kind: "docs", path: "/azure/markdown" },
          { kind: "external" },
        ],
      },
    ],
  });
  writeFileSync(join(pages, "gh-900.mdx"), "an old page\n");
  const asked = [];
  const answers = {
    "/azure/markdown": MARKDOWN,
    "/azure/moved": MARKDOWN.replace(
      "description:",
      "canonicalUrl: https://learn.microsoft.com/en-us/azure/markdown\ndescription:",
    ),
    "/training/modules/markdown/":
      "---\ntitle: Markdown - Training\n---\nWrite an issue.",
  };
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname.replace("/en-us", "");
    asked.push(path);
    const answer = answers[path];
    return {
      ok: typeof answer === "string",
      status: answer ? 200 : 404,
      text: async () => answer,
    };
  };
  const run = async (...argv) => {
    const out = [];
    const err = [];
    const code = await main(argv, {
      root,
      env: { LEARNSYNC_DIR: learnsync, TODAY },
      log: (line) => out.push(line),
      error: (line) => err.push(line),
      fetchImpl,
      wait: async () => {},
    });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  return {
    root,
    data,
    learnsync,
    run,
    asked,
    keys: keysOf(course),
    read: (...p) => JSON.parse(readFileSync(data(...p), "utf8")),
    page: join(pages, "gh-900.mdx"),
  };
}

const one = (key, page, quote, ...more) => [
  "GH-900",
  "--task",
  key,
  "--page",
  page,
  "--quote",
  quote,
  ...more,
];
const QUOTE = "Use headings to structure a long issue.";

test("without --write the command only says what it would do", async () => {
  const w = world();
  const before = readFileSync(w.data("courses", "GH-900.json"), "utf8");
  const { code, out, err } = await w.run(
    ...one(w.keys[5], "/azure/markdown", QUOTE),
  );
  assert.equal(code, 0, err);
  assert.match(out, /Work with Markdown - Azure DevOps \(\/azure\/markdown\)/);
  assert.match(out, /current: a card/);
  assert.match(out, /Not written/);
  assert.equal(readFileSync(w.data("courses", "GH-900.json"), "utf8"), before);
  assert.ok(!existsSync(w.data("course-decisions", "GH-900.json")));
  assert.equal(readFileSync(w.page, "utf8"), "an old page\n");
});

test("with --write the course, the decision list and the page have the page", async () => {
  const w = world();
  const { code, err } = await w.run(
    ...one(w.keys[5], "/azure/markdown", QUOTE, "--write"),
  );
  assert.equal(code, 0, err);
  const [added] = taskOf(w.read("courses", "GH-900.json"), w.keys[5]).picks;
  assert.equal(added.title, "Work with Markdown - Azure DevOps");
  // a module of the exam's course lists it, so the builder writes no quote; the decision has it
  assert.equal(added.source, "P2");
  assert.equal(added.via, "/training/modules/intro-to-github");
  assert.equal(added.evidence, undefined);
  const [decision] = w.read("course-decisions", "GH-900.json").decisions;
  assert.equal(decision.reason, QUOTE);
  assert.equal(decision.pinned, true);
  assert.equal(decision.at, TODAY);
  assert.match(
    readFileSync(w.page, "utf8"),
    /title="Work with Markdown - Azure DevOps"/,
  );
});

test("a list of pages is written only when every page is right", async () => {
  const w = world();
  const list = join(w.root, "list.json");
  const pages = [
    { task: w.keys[5], page: "/azure/markdown", quote: QUOTE },
    {
      task: w.keys[6],
      page: "/training/modules/markdown",
      quote: "Write an issue.",
    },
  ];
  writeFileSync(list, JSON.stringify(pages));
  const good = await w.run("GH-900", "--from", list, "--write");
  assert.equal(good.code, 0, good.err);
  const course = w.read("courses", "GH-900.json");
  const [module] = taskOf(course, w.keys[6]).picks;
  assert.equal(module.title, "Communicate with Markdown");
  assert.deepEqual(course.inputs.picked.at(-1), [
    "/training/modules/markdown",
    "sig-md",
  ]);

  const w2 = world();
  const bad = [
    {
      task: w2.keys[5],
      page: "/azure/markdown",
      quote: "Not on the page at all.",
    },
    { task: w2.keys[5], page: "/azure/moved", quote: QUOTE },
    { task: w2.keys[5], page: "/azure/gone", quote: QUOTE },
    { task: w2.keys[6], page: "/azure/markdown", quote: QUOTE },
  ];
  const before = readFileSync(w2.data("courses", "GH-900.json"), "utf8");
  writeFileSync(list, JSON.stringify(bad));
  const { code, err } = await w2.run("GH-900", "--from", list, "--write");
  assert.equal(code, 1);
  assert.match(err, /the quote is not on the page: "Not on the page at all\."/);
  assert.match(err, /the page has moved to \/azure\/markdown/);
  assert.match(err, /\/azure\/gone: there is no such page/);
  assert.equal(readFileSync(w2.data("courses", "GH-900.json"), "utf8"), before);
  // a page that is there twice is read once
  assert.equal(w2.asked.filter((p) => p === "/azure/markdown").length, 1);
});

test("one list replaces a page: it is dropped everywhere before the other is added", async () => {
  const w = world({ previous: true });
  const first = await w.run(
    ...one(w.keys[5], "/azure/markdown", QUOTE, "--write"),
  );
  assert.equal(first.code, 0, first.err);
  const list = join(w.root, "list.json");
  writeFileSync(
    list,
    JSON.stringify([
      {
        task: w.keys[5],
        page: "/training/modules/markdown",
        quote: "Write an issue.",
      },
      { drop: "/azure/markdown", reason: "Microsoft ended it." },
    ]),
  );
  const { code, out, err } = await w.run("GH-900", "--from", list, "--write");
  assert.equal(code, 0, err);
  assert.match(out, /dropped \/azure\/markdown/);
  for (const file of ["GH-900.json", "GH-900.previous.json"])
    assert.deepEqual(
      taskOf(w.read("courses", file), w.keys[5]).picks.map(
        (p) => p.target.path,
      ),
      ["/training/modules/markdown"],
    );
  const page = readFileSync(w.page, "utf8");
  assert.doesNotMatch(page, /Work with Markdown - Azure DevOps/);
  assert.match(page, /Communicate with Markdown/);

  // one page from the command line, and what is wrong with a call
  const single = await w.run(
    "GH-900",
    "--drop",
    "/training/modules/markdown",
    "--reason",
    "It goes too.",
    "--write",
  );
  assert.equal(single.code, 0, single.err);
  assert.deepEqual(
    taskOf(w.read("courses", "GH-900.json"), w.keys[5]).picks,
    [],
  );
  const gone = await w.run("GH-900", "--drop", "/azure/x", "--reason", "Why.");
  assert.equal(gone.code, 1);
  assert.match(gone.err, /no course of the exam has this page/);
  assert.deepEqual(entryProblems({ drop: "/azure/x", reason: " " }), [
    "a page to drop needs drop (its address) and reason",
  ]);
});

test("an introduction moves without a page being read, and the page of the course shows it at its new place", async () => {
  const w = world();
  const file = w.data("courses", "GH-900.json");
  const course = w.read("courses", "GH-900.json");
  const [one, two] = groupsOf(course);
  one.foundations = [
    basic("/azure/github/basics", { title: "What is the product?" }),
  ];
  writeFileSync(file, JSON.stringify(course));
  const to = groupKeyOf(two.tasks[0].key);
  const args = ["--move", "/azure/github/basics", "--to", to, "--why", "Why."];
  const said = await w.run("GH-900", ...args);
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /moved \/azure\/github\/basics\n {2}current: .* -> /);
  assert.match(said.out, /Not written/);
  assert.ok(!existsSync(w.data("course-decisions", "GH-900.json")));

  const { code, err } = await w.run("GH-900", ...args, "--write");
  assert.equal(code, 0, err);
  assert.deepEqual(
    groupsOf(w.read("courses", "GH-900.json")).map(pathsOf).slice(0, 2),
    [[], ["/azure/github/basics"]],
  );
  assert.deepEqual(
    w
      .read("course-decisions", "GH-900.json")
      .decisions.map((d) => [d.task, d.class, d.pinned]),
    [[`${to}/@foundations`, "foundation", true]],
  );
  const page = readFileSync(w.page, "utf8");
  assert.ok(
    page.indexOf(`### ${two.title}`) < page.indexOf("What is the product?"),
  );
});

test("an introduction is added when its page has the quote, and the course page shows it before the tasks", async () => {
  const w = world();
  const [, two] = groupsOf(w.read("courses", "GH-900.json"));
  const group = groupKeyOf(two.tasks[0].key);
  const args = one(`${group}/@foundations`, "/azure/markdown", QUOTE);
  const { code, out, err } = await w.run(...args, "--why", "Why.", "--write");
  assert.equal(code, 0, err);
  assert.match(out, /current: a card/);
  assert.deepEqual(w.asked.length, 1, "the page is read");
  assert.deepEqual(
    groupsOf(w.read("courses", "GH-900.json"))[1].foundations.map((p) => [
      p.class,
      p.why,
      p.evidence,
    ]),
    [["foundation", "Why.", QUOTE]],
  );
  assert.match(readFileSync(w.page, "utf8"), /\/azure\/markdown/);
  // without the why nobody knows what it is there for
  const bare = await w.run(...args);
  assert.equal(bare.code, 1);
  assert.match(bare.err, /an introduction needs a why/);
});

test("a module that is left out is written down without a page being read", async () => {
  const w = world();
  const module = "/training/modules/intro-to-github";
  const shown = await w.run(
    ...["GH-900", "--leave-out", module, "--reason", "No.", "--write"],
  );
  assert.equal(shown.code, 1);
  assert.match(shown.err, /the course shows it under/);
  assert.ok(!existsSync(w.data("course-decisions", "GH-900.json")));

  const list = join(w.root, "list.json");
  writeFileSync(
    list,
    JSON.stringify([{ drop: module, reason: "It fits no skill." }]),
  );
  assert.equal((await w.run("GH-900", "--from", list, "--write")).code, 0);
  writeFileSync(
    list,
    JSON.stringify([{ leaveOut: module, reason: "Better words." }]),
  );
  const { code, out, err } = await w.run("GH-900", "--from", list, "--write");
  assert.equal(code, 0, err);
  assert.match(out, /left out \/training\/modules\/intro-to-github/);
  assert.deepEqual(w.read("course-decisions", "GH-900.json").leftOut, [
    { target: module, reason: "Better words.", at: TODAY },
  ]);
  assert.deepEqual(w.asked, []);
  assert.deepEqual(entryProblems({ leaveOut: module }), [
    "a module to leave out needs leaveOut (its address) and reason",
  ]);
});

test("the counts of the last change follow when only the new course has the task", async () => {
  const w = world({ previous: true });
  // the previous course shows the page elsewhere, so the task there can only point to it
  const { code, err } = await w.run(
    ...one(w.keys[5], "/azure/markdown", QUOTE, "--write"),
  );
  assert.equal(code, 0, err);
  assert.equal(
    taskOf(w.read("courses", "GH-900.previous.json"), w.keys[5]).picks.length,
    1,
  );
  // both courses have it: the counts stay
  assert.equal(w.read("course-changes.json")["GH-900"][2].docs.added, 0);

  const w2 = world({ previous: true });
  const file = w2.data("courses", "GH-900.previous.json");
  const before = JSON.parse(readFileSync(file, "utf8"));
  taskOf(before, w2.keys[2]).picks = [];
  writeFileSync(file, JSON.stringify(before));
  const again = await w2.run(
    ...one(w2.keys[5], "/azure/markdown", QUOTE, "--write"),
  );
  assert.equal(again.code, 0, again.err);
  const record = w2.read("course-changes.json")["GH-900"][2];
  assert.deepEqual(record.docs, { added: 1, removed: 0 });
  assert.equal(record.from, 1);
});

test("a rebuild keeps the page: the gates list it as the maintainer's", async () => {
  const w = world();
  await w.run(...one(w.keys[5], "/azure/markdown", QUOTE, "--write"));
  const runDir = join(w.root, "run");
  mkdirSync(join(runDir, "judge"), { recursive: true });
  writeFileSync(
    join(runDir, "judge", "GH-900.01-x.judged.json"),
    JSON.stringify({
      schemaVersion: 1,
      kind: "judged",
      exam: { code: "GH-900" },
      inputs: { guideHash: "x" },
      tasks: [],
    }),
  );
  const err = [];
  const code = await gatesMain(["gate", "GH-900", "--run-dir", runDir], {
    root: w.root,
    env: { LEARNSYNC_DIR: w.learnsync },
    log() {},
    error: (line) => err.push(line),
  });
  assert.equal(code, 0, err.join("\n"));
  const gated = JSON.parse(
    readFileSync(join(runDir, "gates", "GH-900.gated.json"), "utf8"),
  );
  assert.deepEqual(gated.manual, [
    {
      task: w.keys[5],
      target: { kind: "docs", path: "/azure/markdown" },
      class: "core",
      reason: QUOTE,
      at: TODAY,
      pinned: true,
      title: "Work with Markdown - Azure DevOps",
    },
  ]);
});

test("the command says what is wrong with a call or a line of the list", async () => {
  const w = world();
  for (const [argv, says] of [
    [[], /exam code is required/],
    [["GH-900"], /Give either --from FILE or one page/],
    [["GH-900", "--from", "x", "--task", "y"], /Give either/],
    [["GH-900", "--fundamentals", "--write"], /only lists/],
    [["GH-900", "--nope"], /Unknown option --nope/],
    [["GH-900", "--task"], /--task needs a value/],
    [["GH-900", "--from", join(w.root, "nothing.json")], /ENOENT/],
    [["AZ-104", ...one("a", "/b", "c").slice(1)], /there is no course/],
  ]) {
    const { code, err } = await w.run(...argv);
    assert.equal(code, 2, argv.join(" "));
    assert.match(err, says);
  }
  assert.deepEqual(entryProblems({ task: "a", page: "/b", quote: "c" }), []);
  assert.deepEqual(entryProblems({ class: "x" }), [
    "task is missing",
    "page is missing",
    "quote is missing",
    "class must be core or supporting",
  ]);
  assert.deepEqual(
    entryProblems({ task: "a", page: "/b", quote: "c", relation: "deeper" }),
    ["only a supporting page has a relation and a why"],
  );
  assert.equal(
    entryProblems({ task: "a", page: "/b", quote: "c", class: "supporting" })
      .length,
    2,
  );
  const intro = { task: "d/g/@foundations", page: "/b", quote: "c", why: "w" };
  assert.deepEqual(entryProblems(intro), []);
  assert.deepEqual(entryProblems({ ...intro, class: "core" }), [
    "an introduction has no class and no relation",
  ]);
  assert.deepEqual(entryProblems({ move: "/a", to: "d/g", why: "b" }), []);
  assert.match(entryProblems({ move: "/a", to: "d/g" })[0], /and why \(what/);
  const { code, err } = await w.run(
    ...one(w.keys[5], "/azure/markdown", QUOTE, "--class", "supporting"),
  );
  assert.equal(code, 1);
  assert.match(err, /needs a relation/);
  assert.deepEqual(w.asked, []);
});

test("the guide of the example is the one its history holds", () => {
  // a guard of this file: the world must validate, or every test above would only see problems
  const { fixture } = exampleCourse();
  assert.equal(parseGuide(fixture.lines).ok, true);
});
