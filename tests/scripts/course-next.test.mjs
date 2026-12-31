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
import { main as renderMain } from "../../scripts/course-file.mjs";
import { main } from "../../scripts/course-next.mjs";
import {
  renderCoursePrevious,
  renderCourseSingle,
  renderCourseVersions,
} from "../../scripts/lib/course-render.mjs";
import {
  CARRY_SIMILARITY,
  MAJOR_SHARE,
  buildNext,
  confirmPending,
  isComplete,
  mergeBuilt,
  pairTasks,
  planNext,
  rejectPending,
  rekeyBetween,
  rekeyDecisions,
  previousLabels,
  sideCounts,
  versionLabels,
  versionMarks,
  versionsDiffer,
} from "../../scripts/lib/course-next.mjs";
import { buildAudience } from "../../scripts/lib/course-audience.mjs";
import {
  foundationKey,
  groupKeyOf,
} from "../../scripts/lib/course-foundations.mjs";
import { courseContentChanges } from "../../src/utils/guide-changes/course-content.mjs";
import { validateCourse } from "../../scripts/lib/course-format.mjs";
import { parseGuide } from "../../scripts/lib/course-guide.mjs";
import { asOfOfHeading } from "../../scripts/lib/guide-history.mjs";
import { domains, guide } from "../fixtures/study-guide-changes/guides.mjs";
import { exampleCourse } from "./helpers/example-course.mjs";

const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const CODE = "DP-700";
const VERSION = { n: 2, asOf: "2026-12-01", firstSeen: "2026-11-10" };

/** A course with the tasks of a guide and two picks under every task (the format is not checked here). */
function courseOf(lines) {
  const tree = parseGuide(lines);
  assert.equal(tree.ok, true, "the fixture guide parses");
  return {
    schemaVersion: 1,
    code: CODE,
    name: "Example",
    inputs: {
      guideHash: "abc",
      guideAsOf: "June 1, 2026",
      builtAt: "2026-06-02",
    },
    domains: tree.domains.map((d) => ({
      title: d.title,
      ...(d.weight ? { weight: d.weight } : {}),
      groups: d.groups.map((g) => ({
        title: g.title,
        foundations: [{ title: `Fundamentals of ${g.title}` }],
        tasks: g.tasks.map((t) => ({
          key: t.key,
          text: t.text,
          picks: [{ title: `${t.text} one` }, { title: `${t.text} two` }],
        })),
      })),
    })),
    rejected: [],
  };
}

const V1 = guide({ asOf: "2026-06-01", domains: domains() });
const upcoming = (edit = () => {}) =>
  parseGuide(guide({ asOf: "2026-12-01", domains: domains(edit) }));

// one task added, one removed, one reworded with most of its words, one reworded with few of them,
// one moved to another skill group
const edits = (d) => {
  d[0].groups[0].tasks.push("Configure data workflow workspace settings"); // added
  const lifecycle = d[0].groups[1].tasks;
  lifecycle.splice(lifecycle.indexOf("Implement database projects"), 1); // removed
  const loading = d[1].groups[0].tasks;
  loading[1] =
    "Prepare data for loading into a dimensional model or a lakehouse"; // 80% of the words
  const monitor = d[2].groups[0].tasks;
  monitor[1] = "Monitor transformation of data workloads"; // 60%
  monitor.splice(monitor.indexOf("Monitor semantic model refresh"), 1);
  lifecycle.push("Monitor semantic model refresh"); // moved
};

// every task of the guide is another one
const rewriteEdit = (d) => {
  for (const group of d.flatMap((x) => x.groups))
    group.tasks = group.tasks.map(
      (t) =>
        `Something else entirely about ${t.split(" ").at(-1)} topics ${t.length}`,
    );
};

const keyOf = (tree, text) =>
  tree.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.text === text).key;

test("pairTasks: same, moved, reworded, added and removed tasks are told apart", () => {
  const course = courseOf(V1);
  const pairs = pairTasks(course, upcoming(edits));
  const kinds = Object.fromEntries(
    ["same", "moved", "reworded", "added", "removed"].map((k) => [
      k,
      pairs.filter((p) => p.kind === k).length,
    ]),
  );
  assert.deepEqual(kinds, {
    same: 8,
    moved: 1,
    reworded: 2,
    added: 1,
    removed: 1,
  });
  const moved = pairs.find((p) => p.kind === "moved");
  assert.equal(moved.new.text, "Monitor semantic model refresh");
  assert.notEqual(moved.old.key, moved.new.key);
  const reworded = pairs.filter((p) => p.kind === "reworded");
  assert.deepEqual(reworded.map((p) => p.similarity).sort(), [0.6, 0.8]);
  // the new tasks come in the guide's order, the removed ones last
  assert.equal(pairs.at(-1).kind, "removed");
  assert.equal(pairs.at(-1).old.text, "Implement database projects");
});

test("pairTasks: what is left over in a skill group that kept its other tasks is paired by position, when the group was renamed and the words share one", () => {
  const course = courseOf(V1);
  const lifecycle = (d) => d[0].groups[1];
  // the group is renamed and one task is reworded beyond what the words can pair
  const renamed = pairTasks(
    course,
    upcoming((d) => {
      lifecycle(d).title = "Manage the application lifecycle";
      lifecycle(d).tasks[1] = "Implement an SQL repository";
    }),
  );
  const pair = renamed.find(
    (p) => p.new?.text === "Implement an SQL repository",
  );
  assert.equal(pair.kind, "reworded");
  assert.equal(pair.old.text, "Implement database projects");
  assert.ok(pair.similarity > 0 && pair.similarity < 0.55);
  assert.equal(renamed.filter((p) => p.kind === "added").length, 0);
  assert.equal(renamed.filter((p) => p.kind === "removed").length, 0);
  // in a group that kept its title nothing is guessed: a removed and an added task stay two tasks
  const same = pairTasks(
    course,
    upcoming((d) => {
      lifecycle(d).tasks[1] = "Implement an SQL repository";
    }),
  );
  assert.equal(
    same.find((p) => p.new?.text === "Implement an SQL repository").kind,
    "added",
  );
  // no word in common: still one task added and one removed
  const unrelated = pairTasks(
    course,
    upcoming((d) => {
      lifecycle(d).title = "Manage the application lifecycle";
      lifecycle(d).tasks[1] = "Zzz qqq";
    }),
  );
  assert.equal(unrelated.find((p) => p.new?.text === "Zzz qqq").kind, "added");
  assert.equal(unrelated.filter((p) => p.kind === "removed").length, 1);
  // a different number of tasks left on each side: nothing is guessed
  const uneven = pairTasks(
    course,
    upcoming((d) => {
      lifecycle(d).title = "Manage the application lifecycle";
      lifecycle(d).tasks[1] = "Implement an SQL repository";
      lifecycle(d).tasks.push("Implement another thing");
    }),
  );
  assert.equal(uneven.filter((p) => p.kind === "added").length, 2);
  assert.equal(uneven.filter((p) => p.kind === "removed").length, 1);
});

// a task longer than the 60 characters its key holds: what comes after them is not in the key
const LONG =
  "Configure email notifications for every workspace of the solution, including incidents, actions,";
const longTasks =
  (...tasks) =>
  (d) =>
    d[0].groups[0].tasks.push(...tasks);
const longGuide = (asOf, ...tasks) =>
  guide({ asOf, domains: domains(longTasks(...tasks)) });
const pairOfText = (pairs, text) => pairs.find((p) => p.new?.text === text);

test("pairTasks: a change after the characters a key holds is a reworded task, not the same one", () => {
  const before = `${LONG} and threat analytics`;
  const after = `${LONG} and threat intelligence`;
  const course = courseOf(longGuide("2026-06-01", before));
  const next = parseGuide(longGuide("2026-12-01", after));
  assert.equal(keyOf(course, before), keyOf(next, after), "the key is cut");
  const pairs = pairTasks(course, next);
  const pair = pairOfText(pairs, after);
  assert.equal(pair.kind, "reworded");
  assert.equal(pair.old.text, before);
  assert.ok(pair.similarity >= CARRY_SIMILARITY && pair.similarity < 1);
  assert.equal(pairs.filter((p) => p.kind === "same").length, 12);

  // the page marks it, and says what it was
  const { next: built } = buildNext({
    course,
    guide: next,
    version: VERSION,
    today: "2026-11-16",
  });
  assert.equal(built.pending, undefined, "most of the words are the same");
  const marks = versionMarks({ current: course, next: built });
  const key = keyOf(next, after);
  assert.equal(marks.upcoming.task.get(key), "reworded-upcoming");
  assert.equal(marks.upcoming.was.get(key), before);
  assert.equal(marks.current.was.get(key), after);
  assert.equal(sideCounts(marks.upcoming).reworded, 1);

  // the decisions stay where they are: the key did not change
  const rekey = rekeyBetween(course, built);
  assert.deepEqual([rekey.tasks, rekey.removed], [[], []]);
});

test("pairTasks: another comma, capital or plural after the cut is no other wording", () => {
  const course = courseOf(longGuide("2026-06-01", `${LONG} alerts, and rules`));
  for (const text of [
    `${LONG} alerts and rules`,
    `${LONG} Alerts, and rules`,
    `${LONG} alert, and rule`,
  ]) {
    const pairs = pairTasks(course, parseGuide(longGuide("2026-12-01", text)));
    assert.equal(pairOfText(pairs, text).kind, "same", text);
  }
});

test("pairTasks: the same key keeps its task however few words are left, for a person to confirm", () => {
  const before = `${LONG} one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen`;
  const after = `${LONG} red green blue yellow orange purple brown black white grey pink teal gold silver bronze`;
  const course = courseOf(longGuide("2026-06-01", before));
  const next = parseGuide(longGuide("2026-12-01", after));
  const pairs = pairTasks(course, next);
  const pair = pairOfText(pairs, after);
  assert.equal(pair.kind, "reworded");
  assert.ok(pair.similarity < 0.55, String(pair.similarity));
  assert.equal(pairs.filter((p) => p.kind === "removed").length, 0);
  const { report } = buildNext({
    course,
    guide: next,
    version: VERSION,
    today: "2026-11-16",
  });
  assert.deepEqual(
    report.confirm.map((c) => c.was),
    [before],
  );
});

test("pairTasks: tasks that start alike are told apart by their words, not by the number in their keys", () => {
  const one = `${LONG} by using Power BI`;
  const two = `${LONG} by using Microsoft Excel`;
  const course = courseOf(longGuide("2026-06-01", one, two));
  const [first, second] = [keyOf(course, one), keyOf(course, two)];
  assert.equal(second, `${first}-2`);

  // the order changed: both kept their words, so nothing is reworded and the decisions follow the words
  const swapped = parseGuide(longGuide("2026-12-01", two, one));
  assert.deepEqual(
    pairTasks(course, swapped)
      .filter((p) => p.kind !== "same")
      .map((p) => [p.kind, p.old.text, p.new.text]),
    [
      ["moved", two, two],
      ["moved", one, one],
    ],
  );

  // the first one is gone: the second one takes over its key, with its own picks and decisions
  const left = parseGuide(longGuide("2026-12-01", two));
  assert.equal(keyOf(left, two), first);
  const pairs = pairTasks(course, left);
  assert.equal(pairOfText(pairs, two).old.text, two);
  assert.deepEqual(
    pairs.filter((p) => p.kind === "removed").map((p) => p.old.text),
    [one],
  );
  const { next } = buildNext({
    course,
    guide: left,
    version: VERSION,
    today: "2026-11-16",
  });
  const decision = (task, target) => ({ task, target, decision: "accept" });
  const { store } = rekeyDecisions(
    { decisions: [decision(first, "/power-bi"), decision(second, "/excel")] },
    rekeyBetween(course, next),
  );
  assert.deepEqual(store.decisions, [decision(first, "/excel")]);
});

test("planNext: a small change is an update; a rewrite, a gone domain or a new group is not patched", () => {
  const course = courseOf(V1);
  const update = planNext({ course, guide: upcoming(edits) });
  assert.equal(update.major, null);
  assert.equal(update.counts.tasks, 12);
  assert.equal(update.share, 0.25);

  // every task of one group is replaced: 3 of 12 new, then more than half of them in total
  const rewrite = planNext({
    course,
    guide: upcoming(rewriteEdit),
  });
  assert.ok(
    rewrite.major.some((r) => r.includes(`more than ${MAJOR_SHARE * 100}%`)),
  );

  const gone = planNext({ course, guide: upcoming((d) => d.pop()) });
  assert.ok(gone.major.some((r) => r.includes("a domain is gone")));

  const newGroup = planNext({
    course,
    guide: upcoming((d) =>
      d[0].groups.push({
        title: "Secure the workspace",
        tasks: ["Apply sensitivity labels"],
      }),
    ),
  });
  assert.ok(
    newGroup.major.some((r) =>
      r.includes("skill group is new: Secure the workspace"),
    ),
  );
});

test("buildNext: picks and decisions carry over, new tasks wait to be built, weak rewordings wait for a look", () => {
  const course = courseOf(V1);
  const target = upcoming(edits);
  const result = buildNext({
    course,
    guide: target,
    version: { ...VERSION, lines: [] },
    today: "2026-11-16",
  });
  assert.equal(result.ok, true);
  const { next, report, rekey } = result;

  const task = (text) =>
    next.domains
      .flatMap((d) => d.groups.flatMap((g) => g.tasks))
      .find((t) => t.text === text);
  // the same task keeps its picks, a carried copy and not the very same objects
  const kept = task("Configure Spark workspace settings");
  assert.deepEqual(kept.picks, course.domains[0].groups[0].tasks[0].picks);
  assert.notEqual(kept.picks[0], course.domains[0].groups[0].tasks[0].picks[0]);
  // a moved task keeps its picks under its new key
  assert.equal(task("Monitor semantic model refresh").picks.length, 2);
  // the new task has none and is pending
  const addedKey = keyOf(target, "Configure data workflow workspace settings");
  assert.deepEqual(
    task("Configure data workflow workspace settings").picks,
    [],
  );
  assert.deepEqual(next.pending.added, [addedKey]);
  // the weak rewording is to be confirmed, the strong one is trusted
  assert.deepEqual(
    next.pending.confirm.map((c) => [c.key, c.was, c.similarity]),
    [
      [
        keyOf(target, "Monitor transformation of data workloads"),
        "Monitor data transformation",
        0.6,
      ],
    ],
  );
  assert.equal(
    task("Prepare data for loading into a dimensional model or a lakehouse")
      .picks.length,
    2,
  );
  assert.ok(0.8 >= CARRY_SIMILARITY);
  // the removed task is gone with its picks; the groups keep their fundamentals; nothing needs fundamentals
  assert.equal(task("Implement database projects"), undefined);
  assert.equal(next.domains[0].groups[0].foundations.length, 1);
  assert.equal(next.pending.foundations, undefined);
  // the version and the date: the old guide's hash and date are not the upcoming version's
  assert.equal(next.inputs.guideHash, undefined);
  assert.equal(next.inputs.guideAsOf, "December 1, 2026");
  assert.deepEqual(next.inputs.guideVersion, {
    n: 2,
    asOf: "2026-12-01",
    firstSeen: "2026-11-10",
  });
  assert.equal(next.inputs.builtAt, "2026-11-16");
  assert.equal(isComplete(next), false);
  // what changed key, for the decisions
  assert.equal(report.carried, 11);
  assert.deepEqual(report.removed, [
    keyOf(parseGuide(V1), "Implement database projects"),
  ]);
  assert.ok(
    rekey.tasks.some(
      ([from, to]) =>
        from.endsWith("monitor-semantic-model-refresh") && to !== from,
    ),
  );
});

test("buildNext: the upcoming course follows the audience profile of the new version", () => {
  const course = {
    ...courseOf(V1),
    audience: buildAudience(parseGuide(V1).audience, null),
  };
  const changed = parseGuide(
    guide({
      asOf: "2026-12-01",
      domains: domains(),
      audience: [
        "## Audience profile",
        "As a candidate for this exam, you work with the renamed product and its new tools.",
      ],
    }),
  );
  const result = buildNext({
    course,
    guide: changed,
    version: { ...VERSION, lines: [] },
    today: "2026-11-16",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.next.audience, buildAudience(changed.audience, null));
  assert.notDeepEqual(result.next.audience, course.audience);
  assert.equal(result.report.audienceChanged, true);
});

test("buildNext: a rewrite builds nothing unless it is forced", () => {
  const course = courseOf(V1);
  const target = upcoming((d) => d.pop());
  const refused = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
  });
  assert.equal(refused.ok, false);
  assert.ok(refused.plan.major.length > 0);
  const forced = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
    force: true,
  });
  assert.equal(forced.ok, true);
});

test("buildNext: a group without a counterpart needs its fundamentals, and the overlaps follow the new keys", () => {
  const course = courseOf(V1);
  const first = course.domains[0].groups[0].tasks[1];
  const second = course.domains[0].groups[0].tasks[0];
  first.overlaps = [{ path: "/m", title: "m", shownUnder: second.key }];
  const target = upcoming(); // the same tasks
  const unchanged = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
  });
  assert.equal(
    unchanged.next.pending,
    undefined,
    "an unchanged tree is complete",
  );
  assert.deepEqual(unchanged.next.domains[0].groups[0].tasks[1].overlaps, [
    { path: "/m", title: "m", shownUnder: second.key },
  ]);
  const forced = buildNext({
    course,
    guide: upcoming((d) => {
      d[0].groups.push({
        title: "Secure the workspace",
        tasks: ["Apply sensitivity labels"],
      });
    }),
    version: VERSION,
    today: "2026-11-16",
    force: true,
  });
  assert.equal(forced.next.pending.foundations.length, 1);
  assert.match(forced.next.pending.foundations[0], /secure-the-workspace$/);
});

// Microsoft only renames a skill group: "Implement lifecycle management in Fabric" of the fixture guide
const lifecycleOf = (tree) => tree.domains[0].groups[1];
const renameLifecycle = (d) => {
  d[0].groups[1].title = "Run the application lifecycle";
};

test("a renamed skill group is found by its tasks: it is no rewrite and keeps its fundamentals", () => {
  const course = courseOf(V1);
  const old = lifecycleOf(course);
  course.rejected = [
    {
      taskKey: `${groupKeyOf(old.tasks[0].key)}/@foundations`,
      path: "/training/modules/no",
      reason: "no",
    },
  ];
  const target = upcoming(renameLifecycle);
  const plan = planNext({ course, guide: target });
  assert.equal(plan.major, null);
  assert.equal(plan.counts.added + plan.counts.removed, 0);

  const { next } = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
  });
  const renamed = lifecycleOf(next);
  assert.equal(renamed.title, "Run the application lifecycle");
  assert.deepEqual(renamed.foundations, old.foundations);
  assert.equal(next.pending, undefined, "nothing is left to build");
  const key = groupKeyOf(renamed.tasks[0].key);
  assert.match(key, /run-the-application-lifecycle$/);
  assert.equal(next.rejected[0].taskKey, `${key}/@foundations`);
});

test("the decisions about the fundamentals of a renamed skill group follow it", () => {
  const course = courseOf(V1);
  const { next } = buildNext({
    course,
    guide: upcoming(renameLifecycle),
    version: VERSION,
    today: "2026-11-16",
  });
  const from = groupKeyOf(lifecycleOf(course).tasks[0].key);
  const to = groupKeyOf(lifecycleOf(next).tasks[0].key);
  const rekey = rekeyBetween(course, next);
  assert.deepEqual(rekey.groups, [[from, to]]);
  assert.deepEqual(rekey.groupsGone, []);
  const accept = (task) => ({ task, target: "/m", decision: "accept" });
  const { store, dropped } = rekeyDecisions(
    { decisions: [accept(`${from}/@foundations`)] },
    rekey,
  );
  assert.equal(dropped, 0);
  assert.deepEqual(store.decisions, [accept(`${to}/@foundations`)]);
});

test("a skill group with another title continues an old one only when half of its tasks come from there, and only once", () => {
  const course = courseOf(V1);
  const from = groupKeyOf(lifecycleOf(course).tasks[0].key);
  const kept = lifecycleOf(course).tasks.length;
  const groupsAfter = (edit) => {
    const { next } = buildNext({
      course,
      guide: upcoming(edit),
      version: VERSION,
      today: "2026-11-16",
      force: true,
    });
    return { next, rekey: rekeyBetween(course, next) };
  };

  // as many new tasks as old ones: still the same group; one more, and it is a new one
  const grow = (n) => (d) => {
    renameLifecycle(d);
    for (let i = 0; i < n; i++)
      d[0].groups[1].tasks.push(`Zzz${i} qqq${i} xxx${i} www${i}`);
  };
  assert.equal(groupsAfter(grow(kept)).rekey.groups.length, 1);
  const outgrown = groupsAfter(grow(kept + 1));
  assert.deepEqual(outgrown.rekey.groups, []);
  assert.deepEqual(outgrown.rekey.groupsGone, [from]);
  assert.equal(outgrown.next.pending.foundations.length, 1);

  // a new group that takes a task from a group that keeps its title is new
  const split = groupsAfter((d) => {
    const tasks = d[0].groups[1].tasks;
    d[0].groups.push({ title: "Something of its own", tasks: [tasks.pop()] });
  });
  assert.deepEqual(split.rekey.groups, []);
  assert.deepEqual(split.rekey.groupsGone, []);
  assert.match(split.next.pending.foundations.join(), /something-of-its-own$/);
});

test("confirm, reject and merge clear the pending list, and an empty list leaves no pending at all", () => {
  const course = courseOf(V1);
  const target = upcoming(edits);
  const { next } = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
  });
  const confirmKey = next.pending.confirm[0].key;

  const unknown = confirmPending(next, { keys: ["nope"] });
  assert.deepEqual(unknown.unknown, ["nope"]);
  const confirmed = confirmPending(next, { keys: [confirmKey] });
  assert.equal(confirmed.confirmed, 1);
  assert.equal(confirmed.next.pending.confirm, undefined);
  assert.equal(confirmed.next.pending.added.length, 1);

  // reject: the carried picks go, the task becomes one to build
  const rejected = rejectPending(next, confirmKey);
  assert.equal(rejected.rejected, true);
  const rejectedTask = rejected.next.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.key === confirmKey);
  assert.deepEqual(rejectedTask.picks, []);
  assert.ok(rejected.next.pending.added.includes(confirmKey));
  assert.equal(rejected.next.pending.confirm, undefined);
  assert.equal(rejectPending(next, "nope").rejected, false);

  // merge: the picks a build made for the tasks still to be built come in
  const addedKey = next.pending.added[0];
  const built = structuredClone(next);
  built.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.key === addedKey).picks = [
    { title: "Built for the new task" },
  ];
  const merged = mergeBuilt(confirmed.next, built);
  assert.deepEqual(merged.merged.tasks, [addedKey]);
  assert.deepEqual(merged.missing, []);
  assert.equal(merged.next.pending, undefined, "nothing is left");
  assert.equal(isComplete(merged.next), true);
  const mergedTask = merged.next.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.key === addedKey);
  assert.equal(mergedTask.picks[0].title, "Built for the new task");
  // a task the build does not have stays pending and is reported
  const empty = mergeBuilt(next, { domains: [] });
  assert.equal(empty.missing.length, next.pending.added.length);
  assert.equal(empty.next.pending.added.length, next.pending.added.length);
});

test("mergeBuilt: a page the upcoming course already shows is not shown twice, and the task points to it", () => {
  const course = courseOf(V1);
  const { next } = buildNext({
    course,
    guide: upcoming(edits),
    version: VERSION,
    today: "2026-11-16",
  });
  const tasks = (c) =>
    c.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  const addedKey = next.pending.added[0];
  const carried = tasks(next).find((t) => t.key !== addedKey);
  carried.picks = [
    {
      title: "Shared module",
      target: { kind: "module", path: "/training/modules/shared" },
    },
  ];
  const built = structuredClone(next);
  tasks(built).find((t) => t.key === addedKey).picks = [
    {
      title: "Shared module",
      target: { kind: "module", path: "/training/modules/shared" },
    },
    {
      title: "Own article",
      target: { kind: "docs", path: "/azure/own-article" },
    },
  ];
  const merged = mergeBuilt(next, built);
  const task = tasks(merged.next).find((t) => t.key === addedKey);
  assert.deepEqual(
    task.picks.map((p) => p.target.path),
    ["/azure/own-article"],
  );
  assert.deepEqual(task.overlaps, [
    {
      path: "/training/modules/shared",
      title: "Shared module",
      shownUnder: carried.key,
    },
  ]);
  assert.equal(
    task.docOverlaps,
    undefined,
    "it has a documentation page of its own",
  );

  // a duplicate shown in a carried group's fundamentals is dropped without writing an @foundations overlap
  const next2 = structuredClone(next);
  next2.domains[0].groups[0].foundations = [
    {
      title: "Foundation module",
      target: { kind: "module", path: "/training/modules/found-mod" },
      class: "foundation",
      source: "P3",
      why: "Intro",
      evidence: "Intro",
      decision: { by: "auto", at: "2026-11-01" },
    },
  ];
  next2.inputs.picked = [
    ["/training/modules/found-mod", "sig1"],
    ["/training/modules/orphan", "sig2"],
  ];
  const built2 = structuredClone(next2);
  tasks(built2).find((t) => t.key === addedKey).picks = [
    {
      title: "Foundation module",
      target: { kind: "module", path: "/training/modules/found-mod" },
    },
    {
      title: "Own article",
      target: { kind: "docs", path: "/azure/own-article" },
    },
  ];
  built2.rejected = [
    {
      taskKey: addedKey,
      path: "/azure/out-of-scope",
      reason: "Another role.",
      at: "2026-11-16",
    },
  ];
  const merged2 = mergeBuilt(next2, built2);
  const task2 = tasks(merged2.next).find((t) => t.key === addedKey);
  assert.equal(
    task2.overlaps,
    undefined,
    "never points overlaps at @foundations",
  );
  assert.deepEqual(merged2.next.inputs.picked, [
    ["/training/modules/found-mod", "sig1"],
  ]);
  assert.equal(
    merged2.next.rejected.some(
      (r) => r.taskKey === addedKey && r.path === "/azure/out-of-scope",
    ),
    true,
  );
});

test("mergeBuilt: a task with nothing but supporting pages left points to the core page that is shown elsewhere", () => {
  const course = courseOf(V1);
  const { next } = buildNext({
    course,
    guide: upcoming(edits),
    version: VERSION,
    today: "2026-11-16",
  });
  const tasks = (c) =>
    c.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  const page = (path, cls) => ({
    title: path,
    class: cls,
    target: { kind: "docs", path },
  });
  const addedKey = next.pending.added[0];
  const carried = tasks(next).find((t) => t.key !== addedKey);
  carried.picks = [page("/azure/main", "core"), page("/azure/more", "core")];
  const built = structuredClone(next);
  tasks(built).find((t) => t.key === addedKey).picks = [
    page("/azure/main", "core"),
    page("/azure/more", "supporting"),
    page("/azure/own", "supporting"),
  ];
  const merged = mergeBuilt(next, built);
  const task = tasks(merged.next).find((t) => t.key === addedKey);
  assert.deepEqual(
    task.picks.map((p) => p.target.path),
    ["/azure/own"],
  );
  assert.deepEqual(task.docOverlaps, [
    { path: "/azure/main", title: "/azure/main", shownUnder: carried.key },
  ]);
  // with a core page of its own it needs none
  const own = structuredClone(built);
  tasks(own).find((t) => t.key === addedKey).picks[2].class = "core";
  assert.equal(
    tasks(mergeBuilt(next, own).next).find((t) => t.key === addedKey)
      .docOverlaps,
    undefined,
  );
});

test("rejectPending repairs sibling overlaps pointing to the rejected task, and validateCourse rejects @foundations overlaps", () => {
  const course = courseOf(V1);
  const { next } = buildNext({
    course,
    guide: upcoming(edits),
    version: VERSION,
    today: "2026-11-16",
  });
  const all = next.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  const confirmKey = next.pending.confirm[0].key;
  const targetTask = all.find((t) => t.key === confirmKey);
  const sibling = all.find((t) => t.key !== confirmKey && t.picks);
  targetTask.picks = [
    {
      title: "Reworded module",
      target: { kind: "module", path: "/training/modules/reworded-mod" },
      class: "core",
      source: "P1",
      decision: { by: "auto", at: "2026-11-01" },
    },
  ];
  sibling.picks = [];
  sibling.overlaps = [
    {
      path: "/training/modules/reworded-mod",
      title: "Reworded module",
      shownUnder: confirmKey,
    },
  ];
  const after = rejectPending(next, confirmKey);
  assert.equal(after.rejected, true);
  const siblingAfter = after.next.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.key === sibling.key);
  assert.equal(siblingAfter.overlaps, undefined);

  // validateCourse refuses an overlap whose shownUnder is @foundations
  const broken = structuredClone(course);
  broken.domains[0].groups[0].foundations = [
    {
      title: "Found",
      target: { kind: "module", path: "/training/modules/f" },
      class: "foundation",
      source: "P1",
      why: "Base",
      evidence: "Base",
      decision: { by: "auto", at: "2026-11-01" },
    },
  ];
  broken.domains[0].groups[0].tasks[0].picks = [];
  broken.domains[0].groups[0].tasks[0].overlaps = [
    {
      path: "/training/modules/f",
      title: "Found",
      shownUnder: `${broken.domains[0].groups[0].tasks[0].key.split("/").slice(0, 2).join("/")}/@foundations`,
    },
  ];
  const res = validateCourse(broken);
  assert.equal(res.ok, false);
  assert.match(res.errors.join("\n"), /points to a group's fundamentals/);
});

test("rekeyDecisions: decisions follow the tasks that changed key and leave with the tasks that are gone", () => {
  const rekey = {
    tasks: [["a/b/old", "a/b/new"]],
    groups: [["a/b", "a/c"]],
    removed: ["a/b/gone"],
  };
  const store = {
    schemaVersion: 1,
    code: CODE,
    decisions: [
      { task: "a/b/old", target: "/x", decision: "reject" },
      { task: "a/b/gone", target: "/y", decision: "reject" },
      { task: "a/b/same", target: "/z", decision: "reject" },
      { task: "a/b/@foundations", target: "/f", decision: "reject" },
    ],
    excludedFamilies: [],
  };
  const { store: out, moved, dropped } = rekeyDecisions(store, rekey);
  assert.deepEqual(
    out.decisions.map((d) => d.task),
    ["a/b/new", "a/b/same", "a/c/@foundations"],
  );
  assert.equal(moved, 2);
  assert.equal(dropped, 1);
});

// ---------------------------------------------------------------------------------------------------
// The command line, on the example course (a valid course on the real GH-900 guide)

/** The skills part of a guide the way the history keeps it: a "Skills measured" heading, then the guide from its glance list on. */
const skillsLines = (lines) => [
  "## Skills measured as of October 14, 2026",
  ...lines.slice(
    lines.findIndex((l) => /^#{1,6}\s+skills at a glance/i.test(l)),
  ),
];

/** A repo root with the example course for GH-900 and its guide history: version 1 is its guide, version 2 an upcoming one. */
function world({ withEdits = true, rewordOnly = false } = {}) {
  const { course, fixture } = exampleCourse();
  const v1 = skillsLines(fixture.lines);
  const tree = parseGuide(v1);
  const tasks = tree.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  let v2 = v1.map((l) =>
    l.replace(
      /^## Skills measured.*$/,
      "## Skills measured as of December 1, 2026",
    ),
  );
  if (rewordOnly) {
    const reword = tasks[0].text;
    v2 = v2.map((l) =>
      l === `- ${reword}` ? `- ${reword} and its history` : l,
    );
  } else if (withEdits) {
    const reword = tasks[0].text;
    const removed = tasks[3].text;
    const added = tasks[5].text;
    v2 = v2.flatMap((l) => {
      if (l === `- ${reword}`) return [`- ${reword} and its history`];
      if (l === `- ${removed}`) return [];
      if (l === `- ${added}`) return [l, "- Describe the brand new capability"];
      return [l];
    });
  }
  const heading = v1[0];
  const asOf1 = asOfOfHeading(heading);
  const root = mkdtempSync(join(tmpdir(), "course-next-"));
  temps.push(root);
  mkdirSync(join(root, "src", "data_files", "courses"), { recursive: true });
  mkdirSync(join(root, "src", "data_files", "study-guide-history"), {
    recursive: true,
  });
  course.inputs.guideVersion = { n: 1, asOf: asOf1, firstSeen: "2026-10-15" };
  writeFileSync(
    join(root, "src", "data_files", "courses", "GH-900.json"),
    JSON.stringify(course),
  );
  writeFileSync(
    join(root, "src", "data_files", "study-guide-history", "GH-900.json"),
    JSON.stringify({
      schemaVersion: 1,
      code: "GH-900",
      versions: [
        { n: 1, asOf: asOf1, firstSeen: "2026-10-15", lines: v1 },
        { n: 2, asOf: "2026-12-01", firstSeen: "2026-11-10", lines: v2 },
      ],
    }),
  );
  return { root, course, tasks };
}

const capture = () => {
  const out = [];
  const err = [];
  return {
    out,
    err,
    log: (m) => out.push(String(m)),
    error: (m) => err.push(String(m)),
  };
};
const NOW = new Date("2026-11-16T12:00:00Z");
const run = (root, argv, io = capture()) => ({
  code: main(argv, { root, now: NOW, ...io, env: {} }),
  ...io,
});
const nextPath = (root) =>
  join(root, "src", "data_files", "courses", "GH-900.next.json");

test("course-next build: says what changes and writes nothing without --write", () => {
  const { root } = world();
  const r = run(root, ["build", "GH-900"]);
  assert.equal(r.code, 0, r.err.join("\n"));
  assert.match(r.out.join("\n"), /version 1 to 2 \(as of 2026-12-01\)/);
  assert.match(r.out.join("\n"), /Not written \(add --write\)/);
  assert.equal(existsSync(nextPath(root)), false);
});

test("course-next build --write, status, merge: the upcoming file is valid and becomes complete", () => {
  const { root } = world();
  const io = capture();
  assert.equal(
    run(root, ["build", "GH-900", "--write"], io).code,
    0,
    io.err.join("\n"),
  );
  const next = JSON.parse(readFileSync(nextPath(root), "utf8"));
  assert.deepEqual(next.inputs.guideVersion, {
    n: 2,
    asOf: "2026-12-01",
    firstSeen: "2026-11-10",
  });
  assert.equal(next.pending.added.length, 1);
  // a second --write is refused, --force replaces it
  assert.equal(run(root, ["build", "GH-900", "--write"]).code, 1);
  const status = run(root, ["status", "GH-900"]);
  assert.equal(status.code, 0, status.err.join("\n"));
  assert.match(status.out.join("\n"), /1 tasks to build/);

  // a build of the new task (the pipeline's answer: none for it) clears the list
  const built = structuredClone(next);
  writeFileSync(join(root, "built.json"), JSON.stringify(built));
  const merged = run(root, [
    "merge",
    "GH-900",
    "--from",
    join(root, "built.json"),
  ]);
  assert.equal(merged.code, 0, merged.err.join("\n"));
  assert.match(merged.out.join("\n"), /The upcoming course is complete\./);
  const after = JSON.parse(readFileSync(nextPath(root), "utf8"));
  assert.equal(after.pending, undefined);
  // the file stays valid against the version it names (the checks of the validator, with the history)
  const history = JSON.parse(
    readFileSync(
      join(root, "src", "data_files", "study-guide-history", "GH-900.json"),
      "utf8",
    ),
  );
  const guide = parseGuide(history.versions[1].lines);
  const v = validateCourse(after, { guide, history, next: true });
  assert.deepEqual(v.errors, []);
});

test("course-next: the other commands refuse what does not apply", () => {
  const { root } = world();
  assert.equal(run(root, ["status", "GH-900"]).code, 2, "no upcoming file yet");
  assert.equal(run(root, ["build", "GH-900", "--version", "9"]).code, 2);
  assert.equal(run(root, ["build"]).code, 2);
  assert.equal(run(root, ["confirm", "GH-900"]).code, 2);
  assert.equal(run(root, ["build", "GH-900", "--bogus"]).code, 2);
  // nothing is dated ahead on a later day
  const later = run(root, ["build", "GH-900"], { ...capture() });
  assert.equal(later.code, 0);
  const io = capture();
  const after = main(["build", "GH-900"], {
    root,
    now: new Date("2027-01-01T00:00:00Z"),
    ...io,
    env: {},
  });
  assert.equal(after, 0);
  assert.match(
    io.out.join("\n"),
    /no version of the study guide is dated ahead/,
  );
});

test("course-next build: a rewrite is refused with its reasons", () => {
  const { root } = world();
  // every task of the upcoming guide is another one: more than half of the tasks are new
  const file = join(
    root,
    "src",
    "data_files",
    "study-guide-history",
    "GH-900.json",
  );
  const history = JSON.parse(readFileSync(file, "utf8"));
  let inTasks = false;
  let n = 0;
  history.versions[1].lines = history.versions[1].lines.map((line) => {
    if (/^####\s/.test(line)) inTasks = true;
    return inTasks && /^- /.test(line)
      ? `- Unrelated skill number ${++n}`
      : line;
  });
  writeFileSync(file, JSON.stringify(history));
  const r = run(root, ["build", "GH-900", "--write"]);
  const said = r.err.join(" | ");
  assert.equal(r.code, 1, said);
  assert.match(said, /This is a rewrite, not an update/);
  assert.match(said, /are new or reworded \(more than 50%\)/);
  assert.equal(existsSync(nextPath(root)), false);
});

test("course-next build: a course that names no version is sent to the backfill", () => {
  const { root, course } = world();
  delete course.inputs.guideVersion;
  writeFileSync(
    join(root, "src", "data_files", "courses", "GH-900.json"),
    JSON.stringify(course),
  );
  const r = run(root, ["build", "GH-900"]);
  assert.equal(r.code, 2);
  assert.match(r.err.join("\n"), /course-versions-backfill/);
});

// ---------------------------------------------------------------------------------------------------
// The page with two versions

const pagePick = (path, title = path) => ({
  target: { kind: "docs", path },
  title,
  class: "core",
  source: "P4",
  decision: { by: "auto", at: "2026-11-01" },
});

/** The course in force and the upcoming course of the fixture guides, with picks that differ in one card. */
function twoVersions() {
  const course = courseOf(V1);
  for (const group of course.domains.flatMap((d) => d.groups))
    group.foundations = [
      {
        ...pagePick(`/f/${group.title.toLowerCase().replace(/ /g, "-")}`),
        class: "foundation",
      },
    ];
  for (const task of course.domains.flatMap((d) =>
    d.groups.flatMap((g) => g.tasks),
  ))
    task.picks = [pagePick(`/p/${task.key.split("/").at(-1)}`)];
  const target = upcoming(edits);
  const { next } = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
  });
  const taskOf = (c, text) =>
    c.domains
      .flatMap((d) => d.groups.flatMap((g) => g.tasks))
      .find((t) => t.text === text);
  // a card only the upcoming course has, and one only the course in force has
  taskOf(next, "Configure Spark workspace settings").picks.push(
    pagePick("/p/new-card", "A new card"),
  );
  taskOf(course, "Configure Spark workspace settings").picks.push(
    pagePick("/p/old-card", "An old card"),
  );
  // the new task has picks from the pipeline
  taskOf(next, "Configure data workflow workspace settings").picks = [
    pagePick("/p/workflow"),
  ];
  // a page that goes from a task that leaves to the new task, and one that hops between two tasks that stay
  taskOf(course, "Implement database projects").picks.push(
    pagePick("/p/leaving-and-moving", "A card that changes task"),
  );
  taskOf(next, "Configure data workflow workspace settings").picks.push(
    pagePick("/p/leaving-and-moving", "A card that changes task"),
  );
  taskOf(course, "Configure Spark workspace settings").picks.push(
    pagePick("/p/hop", "A card that hops"),
  );
  taskOf(next, "Monitor semantic model refresh").picks.push(
    pagePick("/p/hop", "A card that hops"),
  );
  return { course, next };
}

test("versionMarks: new and reworded tasks, leaving tasks and the cards only one version has", () => {
  const { course, next } = twoVersions();
  const marks = versionMarks({ current: course, next });
  const target = upcoming(edits);
  const before = parseGuide(V1);
  const up = (text) => marks.upcoming.task.get(keyOf(target, text));
  const cur = (text) => marks.current.task.get(keyOf(before, text));
  assert.equal(up("Configure data workflow workspace settings"), "new");
  assert.equal(
    up("Prepare data for loading into a dimensional model or a lakehouse"),
    "reworded-upcoming",
  );
  assert.equal(cur("Implement database projects"), "leaves");
  assert.equal(cur("Monitor data transformation"), "reworded-current");
  // a moved task is not marked: its words did not change
  assert.equal(up("Monitor semantic model refresh"), undefined);
  // the cards: every card of a new or leaving task is marked too, and a page that only changes task is yellow
  // on both sides, with the task it goes to or comes from, not red and green
  const spark = "Configure Spark workspace settings";
  const workflow = "Configure data workflow workspace settings";
  const semantic = "Monitor semantic model refresh";
  const dropped = "Implement database projects";
  assert.deepEqual(Object.fromEntries(marks.upcoming.card), {
    [`${keyOf(target, spark)}|/p/new-card`]: "added",
    [`${keyOf(target, workflow)}|/p/workflow`]: "added",
    [`${keyOf(target, workflow)}|/p/leaving-and-moving`]: "moved",
    [`${keyOf(target, semantic)}|/p/hop`]: "moved",
  });
  assert.deepEqual(Object.fromEntries(marks.upcoming.moves), {
    [`${keyOf(target, workflow)}|/p/leaving-and-moving`]: dropped,
    [`${keyOf(target, semantic)}|/p/hop`]: spark,
  });
  assert.deepEqual(Object.fromEntries(marks.current.card), {
    [`${keyOf(before, spark)}|/p/old-card`]: "removed",
    [`${keyOf(before, dropped)}|/p/implement-database-projects`]: "removed",
    [`${keyOf(before, dropped)}|/p/leaving-and-moving`]: "moved",
    [`${keyOf(before, spark)}|/p/hop`]: "moved",
  });
  assert.deepEqual(Object.fromEntries(marks.current.moves), {
    [`${keyOf(before, dropped)}|/p/leaving-and-moving`]: workflow,
    [`${keyOf(before, spark)}|/p/hop`]: semantic,
  });
});

test("versionMarks: the fundamentals of a skill group are compared too, so the marks add up to the numbers of the banner", () => {
  const { course, next } = twoVersions();
  const basics = (tree, title) => {
    const group = tree.domains
      .flatMap((d) => d.groups)
      .find((g) => g.title === title);
    return {
      group,
      key: foundationKey(groupKeyOf(group.tasks[0].key)),
      add: (path) =>
        (group.foundations = [
          ...(group.foundations ?? []),
          { ...pagePick(path, `Card ${path}`), class: "foundation" },
        ]),
    };
  };
  const [first, second] = course.domains
    .flatMap((d) => d.groups)
    .map((g) => g.title);
  const was = basics(course, first);
  const now = basics(next, first);
  was.add("/f/gone");
  was.add("/f/stays");
  now.add("/f/stays");
  now.add("/f/fresh");
  // from the fundamentals of one group to those of another, and from the fundamentals to a task
  was.add("/f/other-group");
  basics(next, second).add("/f/other-group");
  was.add("/f/to-a-task");
  const task = now.group.tasks[0];
  task.picks.push(pagePick("/f/to-a-task", "Card /f/to-a-task"));

  const marks = versionMarks({ current: course, next });
  const kind = (side, key, path) => marks[side].card.get(`${key}|${path}`);
  assert.equal(kind("current", was.key, "/f/gone"), "removed");
  assert.equal(kind("upcoming", now.key, "/f/fresh"), "added");
  for (const [side, key] of [
    ["current", was.key],
    ["upcoming", now.key],
  ])
    assert.equal(kind(side, key, "/f/stays"), undefined);
  assert.equal(kind("current", was.key, "/f/other-group"), "moved");
  assert.equal(
    marks.current.moves.get(`${was.key}|/f/other-group`),
    `Fundamentals of ${second}`,
  );
  assert.equal(
    marks.upcoming.moves.get(`${task.key}|/f/to-a-task`),
    `Fundamentals of ${first}`,
  );
  const changes = Object.values(courseContentChanges(course, next));
  const total = (side) => changes.reduce((n, kinds) => n + kinds[side], 0);
  assert.equal(sideCounts(marks.upcoming).cardNew, total("added"));
  assert.equal(sideCounts(marks.current).cardGone, total("removed"));

  // the page tags them, in the block of the fundamentals
  const page = renderCoursePrevious(next, course, {
    marks,
    labels: previousLabels({ effective: "2026-12-01" }),
  });
  assert.match(
    page,
    /title="Card \/f\/fresh"[^>]* change="added" tag="New from December 1, 2026"\/>/,
  );
  assert.match(
    page,
    /title="Card \/f\/gone"[^>]* change="removed" tag="Until November 30, 2026"\/>/,
  );
  assert.ok(page.includes(`tag="Moved here from: Fundamentals of ${first}"`));
  assert.match(page, /title="Card \/f\/stays" href="[^"]*"[^>]*\/>/);
  assert.doesNotMatch(page, /title="Card \/f\/stays"[^>]* change=/);
});

test("versionMarks: a rewrite is marked like any other change, there is no limit", () => {
  const course = courseOf(V1);
  const target = upcoming(rewriteEdit);
  const { next } = buildNext({
    course,
    guide: target,
    version: VERSION,
    today: "2026-11-16",
    force: true,
  });
  const marks = versionMarks({ current: course, next });
  assert.equal("largely" in marks, false);
  assert.ok(
    marks.upcoming.task.size + marks.current.task.size > 0,
    "a mostly rewritten course still marks its new and leaving tasks",
  );
  const { course: validCur, next: validNext } = twoVersions();
  const rewritePage = renderCourseVersions(validCur, validNext, {
    marks,
    effective: "2026-12-01",
    labels: versionLabels({ effective: "2026-12-01", counts: marks.counts }),
  });
  assert.match(rewritePage, /Grey ends on /);
  assert.match(rewritePage, /course-chip course-chip--/);
  assert.doesNotMatch(rewritePage, /largely rewritten|nothing is marked/);
  // no caution box above the tabs: the banner above the page says what the tabs are for
  assert.doesNotMatch(rewritePage, /slot="intro"|:::caution/);
});

test("versionLabels: the words come from the day, with the day before for the course in force", () => {
  const labels = versionLabels({
    effective: "2026-12-01",
    counts: { added: 1, reworded: 2, tasks: 12 },
  });
  assert.equal(labels.current, "Current, until November 30, 2026");
  assert.equal(labels.upcoming, "Upcoming, from December 1, 2026");
  // the course in force is still right for the exam until the day: what leaves is ending (grey), not red
  assert.equal(labels.leaves, "Ends November 30, 2026");
  assert.equal(labels.cardRemoved, "Ends November 30, 2026");
  assert.equal(labels.words.taskGone, "ending");
  assert.equal(
    previousLabels({ effective: "2026-12-01" }).leaves,
    "Left December 1, 2026",
  );
  assert.equal(
    previousLabels({ effective: "2026-12-01" }).words.cardGone,
    "gone",
  );
  assert.equal(labels.cardAdded, "New from December 1, 2026");
  assert.match(
    labels.currentLegend,
    /^For exams taken until November 30, 2026\. Grey ends on November 30, 2026, /,
  );
});

test("versionLabels and previousLabels: a guide that names only the month has no last day to name", () => {
  const labels = versionLabels({
    effective: "2027-03",
    counts: { added: 1, reworded: 2, tasks: 12 },
  });
  assert.equal(labels.current, "Current, before March 2027");
  assert.equal(labels.upcoming, "Upcoming, from March 2027");
  assert.equal(labels.leaves, "Ends before March 2027");
  assert.equal(labels.cardRemoved, "Ends before March 2027");
  assert.equal(labels.cardAdded, "New from March 2027");
  assert.match(
    labels.currentLegend,
    /^For exams taken before March 2027\. Grey ends before March 2027, /,
  );
  const past = previousLabels({ effective: "2027-03" });
  assert.equal(past.current, "Current, from March 2027");
  assert.equal(past.previous, "Previous, before March 2027");
  assert.equal(past.cardRemoved, "Before March 2027");
  assert.match(past.previousLegend, /^For exams taken before March 2027\. /);
});

test("renderCourseVersions: two slots, plain HTML headings with their own ids, and every mark in words", () => {
  const { course, next } = twoVersions();
  const marks = versionMarks({ current: course, next });
  const page = renderCourseVersions(course, next, {
    marks,
    effective: "2026-12-01",
    labels: versionLabels({ effective: "2026-12-01", counts: marks.counts }),
  });
  assert.match(
    page,
    /^import CourseVersions from '@components\/CourseVersions\.astro';$/m,
  );
  assert.match(
    page,
    /<CourseVersions effective="2026-12-01" currentLabel="Current, until November 30, 2026" upcomingLabel="Upcoming, from December 1, 2026">/,
  );
  for (const slot of ["current", "upcoming"])
    assert.match(page, new RegExp(`<div slot="${slot}">`));
  assert.doesNotMatch(page, /<div slot="intro">/);
  // no markdown heading: the page's table of contents would list every version
  assert.doesNotMatch(page, /^#{1,6} /m);
  assert.match(page, /<h2 id="current-[^"]+">/);
  assert.match(page, /<h2 id="upcoming-[^"]+">/);
  // the marks, as text
  assert.match(
    page,
    /<ins class="course-ins">Configure data workflow workspace settings<\/ins> <span class="course-mark course-mark--added">New from December 1, 2026<\/span>/,
  );
  // the course in force is grey, not red: it is the course for the exam until the day
  assert.match(
    page,
    /<span class="course-ends">Implement database projects<\/span> <span class="course-mark course-mark--ending">Ends November 30, 2026<\/span>/,
  );
  assert.match(
    page,
    /title="A new card"[^>]* change="added" tag="New from December 1, 2026"\/>/,
  );
  assert.match(
    page,
    /title="An old card"[^>]* change="ending" tag="Ends November 30, 2026"\/>/,
  );
  // the strip says what each tab marks, counted
  assert.match(
    page,
    /<p class="course-strip">.*course-chip--ending">\d+ tasks? ending<\/span>/,
  );
  // the notes can be switched off on the day
  assert.equal((page.match(/<div class="course-legend">/g) ?? []).length, 2);
});

test("renderCourseVersions: a card that differs between the versions is never behind the button of a long task", () => {
  const { course, next } = twoVersions();
  for (const version of [course, next])
    version.domains
      .flatMap((d) => d.groups.flatMap((g) => g.tasks))
      .find((t) => t.text === "Configure Spark workspace settings")
      .picks.push(
        ...Array.from({ length: 25 }, (_, i) => ({
          ...pagePick(`/p/more-${i}`, `Page ${i}`),
          class: "supporting",
        })),
        // the difference is among the supporting pages, after all the others
        {
          ...pagePick(
            version === next ? "/p/late-new" : "/p/late-old",
            version === next ? "A late new card" : "A late old card",
          ),
          class: "supporting",
        },
      );
  const marks = versionMarks({ current: course, next });
  const page = renderCourseVersions(course, next, {
    marks,
    effective: "2026-12-01",
    labels: versionLabels({ effective: "2026-12-01", counts: marks.counts }),
  });
  assert.equal((page.match(/title="More pages \(25\)"/g) ?? []).length, 2);
  const folds = page.match(/<Dropdown[\s\S]*?<\/Dropdown>/g);
  assert.equal(folds.length, 2);
  for (const fold of folds) assert.doesNotMatch(fold, / change="/);
  assert.match(page, /title="A late new card"[^>]* change="added"/);
  assert.match(page, /title="A late old card"[^>]* change="ending"/);
});

test("course-file render: a complete upcoming course makes the page with two versions, an incomplete one does not", async () => {
  const { root } = world();
  const out = join(root, "page.mdx");
  const io = capture();
  const render = () =>
    renderMain(["render", "GH-900", "--out", out], {
      log: io.log,
      error: io.error,
      write() {},
      env: {},
      root,
    });
  const page = () => readFileSync(out, "utf8");
  // no upcoming course: the page of the course in force
  assert.equal(await render(), 0);
  assert.doesNotMatch(page(), /CourseVersions/);
  // an upcoming course with things left to build: still that page, and the render says why
  assert.equal(run(root, ["build", "GH-900", "--write"]).code, 0);
  assert.equal(await render(), 0);
  assert.doesNotMatch(page(), /CourseVersions/);
  assert.match(io.out.join(" | "), /upcoming course is not complete/);
  // complete: the page with two versions, from the day the upcoming version names
  writeFileSync(join(root, "built.json"), readFileSync(nextPath(root)));
  assert.equal(
    run(root, ["merge", "GH-900", "--from", join(root, "built.json")]).code,
    0,
  );
  assert.equal(await render(), 0);
  assert.match(page(), /<CourseVersions effective="2026-12-01"/);
  // a broken upcoming course stops the render
  const broken = JSON.parse(readFileSync(nextPath(root), "utf8"));
  delete broken.inputs.guideVersion;
  writeFileSync(nextPath(root), JSON.stringify(broken));
  assert.equal(await render(), 1);
  assert.match(io.err.join(" | "), /upcoming course has errors/);
});

test("previousLabels: the course in force counts from the day, the previous one ran until the day before", () => {
  const labels = previousLabels({ effective: "2026-12-01" });
  assert.equal(labels.current, "Current, from December 1, 2026");
  assert.equal(labels.previous, "Previous, until November 30, 2026");
  assert.equal(labels.leaves, "Left December 1, 2026");
  assert.equal(labels.cardAdded, "New from December 1, 2026");
  assert.equal(labels.cardRemoved, "Until November 30, 2026");
});

test("renderCoursePrevious: the course in force first, the course before it second, every difference marked in words", () => {
  const { course: before, next: after } = twoVersions();
  // the course in force is the one that was upcoming; the previous course is the one it replaced
  const marks = versionMarks({ current: before, next: after });
  const page = renderCoursePrevious(after, before, {
    marks,
    labels: previousLabels({ effective: "2026-12-01" }),
  });
  assert.match(
    page,
    /<CourseVersions currentLabel="Current, from December 1, 2026" previousLabel="Previous, until November 30, 2026">/,
  );
  // no day: the component has nothing to switch
  assert.doesNotMatch(page, /effective=/);
  for (const slot of ["current", "previous"])
    assert.match(page, new RegExp(`<div slot="${slot}">`));
  assert.doesNotMatch(page, /<div slot="intro">/);
  // the old course is red here: what it has and the course in force has not is gone
  assert.match(page, /course-chip--removed">\d+ tasks? gone<\/span>/);
  assert.doesNotMatch(page, /^#{1,6} /m);
  assert.match(page, /<h2 id="current-[^"]+">/);
  assert.match(page, /<h2 id="previous-[^"]+">/);
  // green in the course in force, red in the previous one, both in words
  assert.match(
    page,
    /<ins class="course-ins">Configure data workflow workspace settings<\/ins> <span class="course-mark course-mark--added">New from December 1, 2026<\/span>/,
  );
  assert.match(
    page,
    /<span class="course-leaves">Implement database projects<\/span> <span class="course-mark course-mark--removed">Left December 1, 2026<\/span>/,
  );
  assert.match(
    page,
    /title="A new card"[^>]* change="added" tag="New from December 1, 2026"\/>/,
  );
  assert.match(
    page,
    /title="An old card"[^>]* change="removed" tag="Until November 30, 2026"\/>/,
  );
  // the new card sits in the first tab and the old one in the second
  assert.ok(page.indexOf("A new card") < page.indexOf('<div slot="previous">'));
  assert.ok(
    page.indexOf("An old card") > page.indexOf('<div slot="previous">'),
  );
});

test("course-file render: a previous course next to the course in force makes the page with two tabs, a broken one stops the render", async () => {
  const { root } = world();
  const out = join(root, "page.mdx");
  const io = capture();
  const render = () =>
    renderMain(["render", "GH-900", "--out", out], {
      log: io.log,
      error: io.error,
      write() {},
      env: {},
      root,
    });
  const page = () => readFileSync(out, "utf8");
  const coursePath = join(root, "src", "data_files", "courses", "GH-900.json");
  const previousPath = join(
    root,
    "src",
    "data_files",
    "courses",
    "GH-900.previous.json",
  );
  // a previous course that follows the same version as the course in force is no previous course
  writeFileSync(previousPath, readFileSync(coursePath));
  assert.equal(await render(), 0);
  assert.doesNotMatch(page(), /CourseVersions/);
  assert.match(io.out.join(" | "), /follows the same or a newer version/);
  // the upcoming course takes over by hand: it is the course in force, the old one the previous course
  assert.equal(run(root, ["build", "GH-900", "--write"]).code, 0);
  writeFileSync(join(root, "built.json"), readFileSync(nextPath(root)));
  assert.equal(
    run(root, ["merge", "GH-900", "--from", join(root, "built.json")]).code,
    0,
  );
  const upcoming = readFileSync(nextPath(root), "utf8");
  const old = readFileSync(coursePath, "utf8");
  const { pending: _done, ...promoted } = JSON.parse(upcoming);
  writeFileSync(coursePath, JSON.stringify(promoted));
  writeFileSync(previousPath, old);
  rmSync(nextPath(root));
  assert.equal(await render(), 0);
  assert.match(
    page(),
    /<CourseVersions currentLabel="Current, from December 1, 2026" previousLabel="Previous, until November 30, 2026">/,
  );
  assert.match(page(), /<h2 id="previous-/);
  // a broken previous course stops the render
  const broken = JSON.parse(old);
  delete broken.domains;
  writeFileSync(previousPath, JSON.stringify(broken));
  assert.equal(await render(), 1);
  assert.match(io.err.join(" | "), /previous course has errors/);
});

test("a page that moves to another task is yellow on both sides and says which task", () => {
  const { course, next } = twoVersions();
  const marks = versionMarks({ current: course, next });
  const upcomingPage = renderCourseVersions(course, next, {
    marks,
    effective: "2026-12-01",
    labels: versionLabels({ effective: "2026-12-01", counts: marks.counts }),
  });
  // the old side says where the page goes, the new side where it came from
  assert.match(
    upcomingPage,
    /title="A card that changes task"[^>]* change="moved" tag="Moves to: Configure data workflow workspace settings"\/>/,
  );
  assert.match(
    upcomingPage,
    /title="A card that changes task"[^>]* change="moved" tag="Moves here from: Implement database projects"\/>/,
  );
  assert.match(
    upcomingPage,
    /title="A card that hops"[^>]* change="moved" tag="Moves to: Monitor semantic model refresh"\/>/,
  );
  // a leaving task's own card is grey while the change is upcoming (the exam still measures it until the day) and
  // a new task's own card is green: the heading and the cards agree
  assert.match(upcomingPage, /change="ending" tag="Ends November 30, 2026"\/>/);
  assert.doesNotMatch(upcomingPage, /change="removed"/);
  assert.match(
    upcomingPage,
    /<LinkCard title="\/p\/workflow"[^>]* change="added" tag="New from December 1, 2026"\/>/,
  );
  assert.match(upcomingPage, /yellow moves to another place/);
  assert.match(upcomingPage, /yellow moves here from another place/);

  // the page with a previous course says it in the past tense
  const previousPage = renderCoursePrevious(next, course, {
    marks,
    labels: previousLabels({ effective: "2026-12-01" }),
  });
  assert.match(
    previousPage,
    /title="A card that changes task"[^>]* change="moved" tag="Moved to: Configure data workflow workspace settings"\/>/,
  );
  assert.match(
    previousPage,
    /title="A card that changes task"[^>]* change="moved" tag="Moved here from: Implement database projects"\/>/,
  );
  assert.match(previousPage, /yellow moved here from another place/);
});

test("the task named on a moved card is cut when it is long", () => {
  const { course, next } = twoVersions();
  const long = `${"Configure data workflow workspace settings ".repeat(4)}end`;
  const dest = next.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.text === "Configure data workflow workspace settings");
  dest.text = long;
  const marks = versionMarks({ current: course, next });
  const page = renderCourseVersions(course, next, {
    marks,
    effective: "2026-12-01",
    labels: versionLabels({ effective: "2026-12-01", counts: marks.counts }),
  });
  const tag = page.match(
    /change="moved" tag="Moves to: (Configure data workflow[^"]*)"/,
  )?.[1];
  assert.ok(tag, "a moved card names the task");
  assert.ok(tag.endsWith("…"), tag);
  assert.ok(tag.length <= 70, tag);
});

test("versionMarks: a reworded task keeps the wording of the other version, and a changed audience is marked", () => {
  const { course, next } = twoVersions();
  const marks = versionMarks({ current: course, next });
  const reworded = [...marks.upcoming.task].filter(
    ([, kind]) => kind === "reworded-upcoming",
  );
  assert.ok(reworded.length > 0, "the fixture rewords a task");
  for (const [key] of reworded) {
    assert.ok(
      marks.upcoming.was.get(key),
      "the new side says what the task was",
    );
  }
  for (const [key, kind] of marks.current.task)
    if (kind === "reworded-current")
      assert.ok(
        marks.current.was.get(key),
        "the old side says what the task is now",
      );
  // the same audience profile on both sides is not a change; a changed one is marked on both
  const profile = (intro) => ({ intro: [intro], lists: [] });
  const before = structuredClone(course);
  const after = structuredClone(next);
  before.audience = profile("A profile.");
  after.audience = profile("A profile.");
  assert.equal(
    versionMarks({ current: before, next: after }).upcoming.audience,
    false,
  );
  after.audience = profile("A changed profile.");
  const changed = versionMarks({ current: before, next: after });
  assert.equal(changed.upcoming.audience, true);
  assert.equal(changed.current.audience, true);
});

test("versionsDiffer: two tabs only when more than wording differs", () => {
  const side = (task = [], card = []) => ({
    task: new Map(task),
    card: new Map(card),
    moves: new Map(),
  });
  // only reworded tasks: the same pages in both versions, so there is nothing to compare in two tabs
  assert.equal(
    versionsDiffer({
      current: side([["a", "reworded-current"]]),
      upcoming: side([["a", "reworded-upcoming"]]),
    }),
    false,
  );
  // a new or a leaving task, or any card that is added, removed or moves, is a difference
  for (const marks of [
    { current: side(), upcoming: side([["b", "new"]]) },
    { current: side([["b", "leaves"]]), upcoming: side() },
    { current: side(), upcoming: side([], [["a|/p", "added"]]) },
    { current: side([], [["a|/p", "moved"]]), upcoming: side() },
  ])
    assert.equal(versionsDiffer(marks), true);
  // and on the real fixture, whose new and leaving tasks and cards are all marked
  const { course, next } = twoVersions();
  assert.equal(versionsDiffer(versionMarks({ current: course, next })), true);
});

test("sideCounts: what one side marks, counted for the strip above its tab", () => {
  const { course, next } = twoVersions();
  const marks = versionMarks({ current: course, next });
  const up = sideCounts(marks.upcoming);
  const cur = sideCounts(marks.current);
  assert.ok(up.taskNew > 0 && up.cardNew > 0 && up.cardMoved > 0);
  assert.ok(cur.taskGone > 0 && cur.cardGone > 0 && cur.cardMoved > 0);
  assert.equal(
    up.reworded,
    [...marks.upcoming.task.values()].filter((k) => k.startsWith("reworded"))
      .length,
  );
});

test("renderCourseSingle: one course when only wording differs, reworded tasks marked and no tabs", () => {
  const { next } = twoVersions();
  const keys = next.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .slice(0, 2)
    .map((t) => t.key);
  const side = {
    task: new Map(keys.map((k) => [k, "reworded-upcoming"])),
    card: new Map(),
    moves: new Map(),
    was: new Map([[keys[0], "The old wording of the first task"]]),
    audience: true,
  };
  const labels = versionLabels({ effective: "2026-12-01" });
  const page = renderCourseSingle(next, { side, labels });
  // the old wording is under a reworded task, and a changed audience profile is marked on its heading
  assert.match(
    page,
    /<span class="course-was">Was: The old wording of the first task<\/span>/,
  );
  assert.match(
    page,
    /<h2 id="audience-profile">Audience profile <span class="course-mark course-mark--neutral">Updated from December 1, 2026<\/span><\/h2>/,
  );
  assert.match(page, /<CourseVersions single>/);
  // no tabs of versions, no slots, no day for a script to switch on
  assert.doesNotMatch(page, /slot=|effective=|previousLabel|upcomingLabel/);
  // the ids are those of an ordinary page, so a link to a task keeps working
  assert.doesNotMatch(page, /id="(current|upcoming|previous)-/);
  // a reworded task keeps its new wording and says from which day, in a neutral badge (never red or green)
  assert.equal(
    (
      page.match(
        /course-mark course-mark--neutral">Reworded from December 1, 2026</g,
      ) ?? []
    ).length,
    2,
  );
  assert.doesNotMatch(page, /course-ins|course-leaves|change="/);
  assert.match(
    page,
    /Tasks marked “Reworded from December 1, 2026” use new wording/,
  );
  assert.match(
    page,
    /The modules and documentation pages are the same as before/,
  );
  // no markdown heading: the page's table of contents is read from the HTML headings
  assert.doesNotMatch(page, /^#{1,6} /m);
  assert.match(page, /<h2 id="/);
});

test("the switch that hides unchanged tasks leaves the headings of a course page without a class, or they lose their style", () => {
  const source = (path) =>
    readFileSync(
      join(import.meta.dirname, "../../src/components", path),
      "utf8",
    );
  // the docs shell styles the headings that have no class
  for (const level of ["h2", "h3", "h4"])
    assert.ok(
      source("docs/DocsShell.astro").includes(`:global(${level}:not([class]))`),
      `DocsShell.astro styles ${level} another way now: is this rule still needed?`,
    );
  const component = source("CourseVersions.astro");
  assert.doesNotMatch(component, /classList|className/);
  // what the script sets is what "On this page" reads and what the switch hides, over the shell's own display
  assert.match(component, /setAttribute\("data-course-unchanged", ""\)/);
  assert.match(component, /hasAttribute\("data-course-unchanged"\)/);
  assert.match(
    component,
    /\.course-versions\[data-only-changes\] \[data-course-unchanged\] \{\s*display: none !important;/,
  );
});

test("a link to a task that the switch hides turns the switch off, so that there is a place to go to", () => {
  const component = readFileSync(
    join(import.meta.dirname, "../../src/components/CourseVersions.astro"),
    "utf8",
  );
  const reveal = /const reveal = [\s\S]*?\n    \};/.exec(component)[0];
  // only for a hidden task: a link to one that is shown leaves the switch as it is
  assert.match(
    reveal,
    /if \(!target\.closest\("\[data-course-unchanged\]"\)\) return null;\s*toggle\.checked = false;\s*update\(\);/,
  );
  // the click comes before the browser goes to the anchor; an address with an anchor needs the way there too
  assert.match(component, /if \(link\) reveal\(link\.hash\);/);
  assert.match(
    component,
    /addEventListener\("hashchange", \(\) =>\s*reveal\(location\.hash\)\?\.scrollIntoView\(\)/,
  );
});

test("the tabs of the two versions have a mark of their own: a page that is one course has the tabs of its tasks in their place", () => {
  const component = readFileSync(
    join(import.meta.dirname, "../../src/components/CourseVersions.astro"),
    "utf8",
  );
  // both kinds of pages with two versions carry it
  assert.equal((component.match(/<Tabs data-course-strip>/g) ?? []).length, 2);
  assert.equal((component.match(/<Tabs[ >]/g) ?? []).length, 2);
  // the script and the styles go by it: with the general mark of a tabs component, "On this page" was empty after a
  // reader of a course with one version used the switch or opened a "Documentation" tab
  assert.doesNotMatch(component, /\[data-docs-tabs\]/);
  assert.equal(
    (component.match(/> \[data-course-strip\] > \[data-docs-tabs-/g) ?? [])
      .length,
    3,
  );
});

test("course-file render: a change of wording only makes one course, a change of content two tabs", async () => {
  const { root } = world({ rewordOnly: true });
  const out = join(root, "page.mdx");
  const io = capture();
  const render = () =>
    renderMain(["render", "GH-900", "--out", out], {
      log: io.log,
      error: io.error,
      write() {},
      env: {},
      root,
    });
  assert.equal(run(root, ["build", "GH-900", "--write"]).code, 0);
  assert.equal(await render(), 0, io.err.join("\n"));
  const page = readFileSync(out, "utf8");
  // only a task was reworded: the same pages in both versions, so one course with that task marked
  assert.match(page, /<CourseVersions single>/);
  assert.doesNotMatch(page, /<Tabs>\s*<TabItem label="Current/);
  assert.equal((page.match(/Reworded from December 1, 2026/g) ?? []).length, 2);
  assert.match(page, /and its history/);
});
