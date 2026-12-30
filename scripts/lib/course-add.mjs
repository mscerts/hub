/**
 * Pages put into a course by hand (docs/course-gates.md > "Pages added by hand, and pages placed by hand"): a person
 * found the page that covers a skill, for example for a skill no search found one for. The pure half of
 * scripts/course-add.mjs: it works on the parsed files and reads and writes nothing.
 *
 * A course file is built from scratch, so an edit made only there is gone at the next build. A page therefore goes to
 * two places at once: into every course file that has the skill (the course in force, the upcoming one and the previous
 * one, or the page of the exam would mark it as a difference between them) and into the exam's decision list, which a
 * rebuild takes it from again.
 */

import {
  OTHER_SITES,
  DOC_KINDS,
  coversTask,
  eachPick,
  kindOfPath,
} from "./course-format.mjs";
import {
  FOUNDATION_CLASS,
  foundationKey,
  foundationPlace,
  groupKeyOf,
  isFoundationKey,
} from "./course-foundations.mjs";
import { rekeyBetween } from "./course-next.mjs";
import { officialModules, takenIn } from "./course-official.mjs";
import { pickRank } from "./course-build.mjs";

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const clone = (value) => JSON.parse(JSON.stringify(value));

/** Copies of the course files the exam has: { current, next?, previous? }. */
const copiesOf = (courses) =>
  Object.fromEntries(
    Object.entries(courses)
      .filter(([, course]) => course)
      .map(([name, course]) => [name, clone(course)]),
  );

/** The field of a task that holds its pointers to pages of this kind that are shown under another task. */
const pointersOf = (kind) =>
  DOC_KINDS.includes(kind) ? "docOverlaps" : "overlaps";

/** The kinds that stand in the same tab of the page as this one: the modules, or the documentation. */
const tabOf = (kind) => (DOC_KINDS.includes(kind) ? DOC_KINDS : ["module"]);

export const taskOf = (course, key) => {
  for (const domain of course?.domains ?? [])
    for (const group of domain.groups ?? [])
      for (const task of group.tasks ?? []) if (task.key === key) return task;
  return null;
};

/** Where a course shows a page: { task: { key, text }, pick }, or null. */
export function placeOf(course, path) {
  for (const { task, pick } of eachPick(course))
    if (pick?.target?.path === path) return { task, pick };
  return null;
}

/**
 * Where a page comes from, as the builder says it for a page the maintainer added (course-build.mjs): a module of the
 * exam's own course (P1) or another module (P3), a documentation page that a module of the exam's course lists in its
 * last unit (P2, with that module as `via`) or any other (P4), a page of another site (P6). `links` maps a module to
 * the paths it lists.
 */
export function sourceOf(course, { kind, path }, links = new Map()) {
  if (Object.hasOwn(OTHER_SITES, kind)) return { source: "P6" };
  const own = officialModules(course);
  if (kind === "module") return { source: own.includes(path) ? "P1" : "P3" };
  const via = own.find((module) => links.get(module)?.includes(path));
  return via ? { source: "P2", via } : { source: "P4" };
}

/** The skill group with this key (`<domain>/<group>`), or null. */
const groupOf = (course, key) =>
  (course?.domains ?? [])
    .flatMap((domain) => domain.groups ?? [])
    .find((g) => g.tasks?.[0] && groupKeyOf(g.tasks[0].key) === key) ?? null;

/**
 * The key a skill group of the course in force has in every version of the course: { current, next?, previous? } of
 * functions. A group that was renamed or moved has another key in the upcoming or in the previous course.
 */
function groupKeysIn(files) {
  const same = (key) => key;
  const inNext = new Map(
    files.next && files.current
      ? rekeyBetween(files.current, files.next).groups
      : [],
  );
  const inPrevious = new Map(
    files.previous && files.current
      ? rekeyBetween(files.previous, files.current).groups.map(([a, b]) => [
          b,
          a,
        ])
      : [],
  );
  return {
    current: same,
    next: (key) => inNext.get(key) ?? key,
    previous: (key) => inPrevious.get(key) ?? key,
  };
}

/**
 * Puts one page under one task of one course file (changed in place). `entry` is { task, path, kind, title, quote,
 * class, relation?, why?, unitSig? }; the task `<domain>/<group>/@foundations` with a `why` stands for the fundamentals
 * of that skill group. Returns { how, under? }:
 *   card     the page is a card of the task now
 *   raised   the page was a supporting card of the task and is a core one now: it covers the task
 *   pointer  the course shows the page under another task (`under`), so the task points there: a page is shown once
 *   there    the task has the card or the pointer already
 *   own      the page is shown under another task and this one needs no pointer: a page of its own covers it, or it has
 *            pages of its own and the page is only a supporting one
 *   absent   the course has no such task
 *   refused  `problem` says why the page can't go there
 */
export function addToCourse(course, entry, { today, links } = {}) {
  const basics = isFoundationKey(entry.task);
  const group = basics ? groupOf(course, groupKeyOf(entry.task)) : null;
  const task = basics ? group : taskOf(course, entry.task);
  if (!task) return { how: "absent" };
  if (
    (course.rejected ?? []).some(
      (r) => r.taskKey === entry.task && r.path === entry.path,
    )
  )
    return {
      how: "refused",
      problem: "the maintainer rejected this page for this task",
    };
  const place = placeOf(course, entry.path);
  const raised =
    place?.task.key === entry.task &&
    place.pick.class === "supporting" &&
    entry.class === "core";
  if (place?.task.key === entry.task && !raised) return { how: "there" };
  if (basics && place)
    return {
      how: "refused",
      problem: `the course shows the page under ${place.task.key}, and a page is shown once${isFoundationKey(place.task.key) ? " (move it instead)" : ""}`,
    };
  const field = pointersOf(entry.kind);
  const tab = tabOf(entry.kind);
  if (place && !raised) {
    const enough =
      entry.class === "supporting"
        ? task.picks.some((p) => tab.includes(p.target.kind))
        : coversTask(task.picks, tab);
    if (isFoundationKey(place.task.key))
      return {
        how: "refused",
        problem: `the page is one of the fundamentals of a skill group (${place.task.key}), and a task can't point there`,
      };
    if (task[field]?.some((o) => o.path === entry.path))
      return { how: "there" };
    if (enough) return { how: "own", under: place.task.key };
    (task[field] ??= []).push({
      path: entry.path,
      title: place.pick.title,
      shownUnder: place.task.key,
    });
    return { how: "pointer", under: place.task.key };
  }
  const pick = {
    target: { kind: entry.kind, path: entry.path },
    title: entry.title,
    class: basics ? FOUNDATION_CLASS : entry.class,
    ...(entry.class === "supporting" ? { relation: entry.relation } : {}),
    ...sourceOf(course, entry, links),
    ...(basics || entry.class === "supporting" ? { why: entry.why } : {}),
  };
  // the builder keeps the quote of a page that the exam's own course does not name; the decision list has it always
  if (
    basics ||
    entry.class === "supporting" ||
    !["P1", "P2"].includes(pick.source)
  )
    pick.evidence = entry.quote;
  pick.decision = { by: "maintainer", at: today };
  // a module of another course is recorded with its signature, so that a change to it can be found later
  if (pick.source === "P3") {
    const picked = new Map(course.inputs.picked ?? []);
    if (!picked.has(entry.path) && !entry.unitSig)
      return {
        how: "refused",
        problem: "learnsync's catalog does not know this module",
      };
    if (!picked.has(entry.path)) picked.set(entry.path, entry.unitSig);
    course.inputs.picked = [...picked].sort((a, b) => byText(a[0], b[0]));
  }
  if (basics) {
    intoFoundations(group, pick, course.name);
    return { how: "card" };
  }
  if (raised) task.picks = task.picks.filter((p) => p !== place.pick);
  const after = task.picks.findLastIndex((p) => pickRank(p) <= pickRank(pick));
  task.picks.splice(after + 1, 0, pick);
  // a task that a page of its own covers needs no pointer to another task's
  if (coversTask(task.picks, tab)) delete task[field];
  return { how: raised ? "raised" : "card" };
}

/**
 * Takes pages out of a course again, for example because Microsoft ended what they describe (docs/course-gates.md >
 * "Pages added by hand"). `entries` is [{ path, reason }]; `courses`, `store` and `today` as in addPages. A page
 * leaves every course file of the exam with its pointers, and is rejected for each task that had it, so that a rebuild
 * does not bring it back. Returns { courses, store, results: [{ entry, files: { <name>: [task keys] } }], problems }.
 */
export function dropPages({ courses, store, entries, today }) {
  const files = copiesOf(courses);
  const list = clone(store);
  const results = [];
  const problems = [];
  for (const entry of entries) {
    const { path, reason } = entry;
    const done = {};
    for (const [name, course] of Object.entries(files)) {
      const keys = new Set();
      for (const { task, pick } of eachPick(course))
        if (pick?.target?.path === path) keys.add(task.key);
      for (const domain of course.domains)
        for (const group of domain.groups) {
          if (group.foundations) outOfFoundations(group, path);
          for (const task of group.tasks) {
            task.picks = task.picks.filter((p) => p.target.path !== path);
            for (const field of ["overlaps", "docOverlaps"]) {
              const left = task[field]?.filter((o) => o.path !== path);
              if (!left || left.length === task[field].length) continue;
              keys.add(task.key);
              if (left.length) task[field] = left;
              else delete task[field];
            }
          }
        }
      if (course.inputs?.picked)
        course.inputs.picked = course.inputs.picked.filter(
          ([module]) => module !== path,
        );
      if (!keys.size) continue;
      done[name] = [...keys];
      course.rejected = [
        ...(course.rejected ?? []),
        ...done[name].map((taskKey) => ({ taskKey, path, reason, at: today })),
      ].sort((a, b) => byText(a.taskKey, b.taskKey) || byText(a.path, b.path));
    }
    if (!Object.keys(done).length)
      problems.push(`${path}: no course of the exam has this page`);
    const tasks = new Set([
      ...(done.current ?? []),
      ...(done.next ?? []),
      ...list.decisions.filter((d) => d.target === path).map((d) => d.task),
    ]);
    list.decisions = list.decisions.filter((d) => d.target !== path);
    for (const task of tasks)
      list.decisions.push({
        task,
        target: path,
        decision: "reject",
        reason,
        by: "maintainer",
        at: today,
      });
    // a module of Microsoft's own course that is taken out is left out on purpose
    if (isOfficial(files, path)) leftOutEntry(list, { path, reason, today });
    results.push({ entry, files: done });
  }
  return { courses: files, store: list, results, problems };
}

function outOfFoundations(group, path) {
  group.foundations = group.foundations.filter((p) => p.target.path !== path);
  if (!group.foundations.length) delete group.foundations;
}

/**
 * Puts a page among the fundamentals of a skill group where the builder puts it (orderFoundations): the introduction of
 * the subject, the other general concepts, then the pages in the order of the tasks they lead into, each of these in the
 * order of the builder.
 */
function intoFoundations(group, pick, examName) {
  if (!group.foundations) {
    // in a course file the fundamentals stand before the tasks
    const { tasks } = group;
    delete group.tasks;
    Object.assign(group, { foundations: [], tasks });
  }
  const texts = group.tasks.map((t) => t.text);
  const placeAmong = (p) => foundationPlace(p, texts, group.title, examName);
  const place = placeAmong(pick);
  const after = group.foundations.findLastIndex((p) => {
    const other = placeAmong(p);
    return other < place || (other === place && pickRank(p) <= pickRank(pick));
  });
  group.foundations.splice(after + 1, 0, pick);
}

/**
 * The skill groups of a course with their tasks and their fundamentals, for a person who looks whether every
 * introduction stands in the right group: the lines `course-add.mjs <CODE> --fundamentals` prints.
 */
export function foundationsSheet(course) {
  const groups = course.domains.flatMap((domain) => domain.groups);
  return groups.flatMap((group, i) => {
    const first = group.tasks[0];
    return [
      `${i + 1}. ${group.title}`,
      ...(first ? [`   key: ${groupKeyOf(first.key)}`] : []),
      `   tasks: ${group.tasks.map((t) => t.text).join(" | ")}`,
      ...(group.foundations ?? []).map(
        (p) => `   - ${p.title} (${p.target.path}): ${p.why}`,
      ),
    ];
  });
}

/**
 * Moves pages of the fundamentals to the skill group they introduce (docs/course-gates.md > "Pages added by hand, and
 * pages placed by hand"). The judge answers for one group at a time, so a page can be right for a group and still
 * stand in the wrong one: "What is Microsoft Fabric" belongs to the first group of the course, not to the eighth.
 *   entries  [{ path, to, why }]: `to` is the key of the skill group in the course in force (`<domain>/<group>`), and
 *            `why` says what the page gives that group; it becomes the reason of the pick
 *   courses, store and today as in addPages
 * Every version of the course that has the page among its fundamentals moves it, or the course page would mark it as a
 * difference between the two. The decision list pins the page at its new place, so a rebuild shows it there. Returns
 * { courses, store, results: [{ entry, files: { <name>: { how, from, to? } } }], problems }, where `how` is
 *   moved    the page stands among the fundamentals of the group now
 *   there    it did already
 *   stays    this version shows the page under a task, or has no such group: it stays where it is (`from`)
 */
export function movePages({ courses, store, entries, today }) {
  const files = copiesOf(courses);
  const list = clone(store);
  const results = [];
  const problems = [];
  const keyIn = groupKeysIn(files);
  for (const entry of entries) {
    const { path, why } = entry;
    const group = groupKeyOf(entry.to);
    const label = `${path} | ${group}`;
    const done = {};
    let title;
    for (const [name, course] of Object.entries(files)) {
      const place = placeOf(course, path);
      if (!place) continue;
      const from = place.task.key;
      const to = foundationKey(keyIn[name](group));
      title ??= place.pick.title;
      const target = groupOf(course, groupKeyOf(to));
      if (from === to) done[name] = { how: "there", from };
      else if (!isFoundationKey(from) || !target)
        done[name] = { how: "stays", from };
      else {
        outOfFoundations(groupOf(course, groupKeyOf(from)), path);
        intoFoundations(
          target,
          {
            ...place.pick,
            why,
            decision: { by: "maintainer", at: today },
          },
          course.name,
        );
        done[name] = { how: "moved", from, to };
      }
      if (
        done[name].how !== "stays" &&
        (course.rejected ?? []).some((r) => r.taskKey === to && r.path === path)
      )
        problems.push(
          `${label} (${name}): the maintainer rejected this page for this skill group`,
        );
    }
    results.push({ entry, files: done });
    // the version that decides: the course in force, or the upcoming one when only that has the page
    const first = ["current", "next", "previous"].find((name) => done[name]);
    if (!first) problems.push(`${path}: no course of the exam has this page`);
    else if (done[first].how === "stays")
      problems.push(
        isFoundationKey(done[first].from)
          ? `${label} (${first}): there is no such skill group`
          : `${label} (${first}): the page is shown under the task ${done[first].from}, not among the fundamentals (drop it there and add it where it belongs)`,
      );
    else if (first !== "previous") {
      const task = foundationKey(keyIn[first](group));
      const here = (d) => d.target === path && d.task === task;
      const rejected = list.decisions.find(
        (d) => here(d) && d.decision === "reject",
      );
      if (rejected) {
        problems.push(
          `${label}: the maintainer rejected this page for this skill group on ${rejected.at} (${rejected.reason})`,
        );
        continue;
      }
      list.decisions = list.decisions.filter((d) => !here(d));
      for (const d of list.decisions) if (d.target === path) delete d.pinned;
      remember(
        list,
        {
          task,
          path,
          kind: kindOfPath(path),
          title,
          class: FOUNDATION_CLASS,
          reason: why,
        },
        { today, pinned: true },
      );
    }
  }
  return { courses: files, store: list, results, problems };
}

/** Whether a module belongs to Microsoft's own course of the exam (the previous course is not built again). */
const isOfficial = (files, path) =>
  ["current", "next"].some((name) =>
    officialModules(files[name]).includes(path),
  );

function leftOutEntry(store, { path, reason, today }) {
  store.leftOut = [
    ...(store.leftOut ?? []).filter((m) => m.target !== path),
    { target: path, reason, at: today },
  ].sort((a, b) => byText(a.target, b.target));
}

/**
 * Records in the decision list that the course leaves out a module of Microsoft's own course on purpose
 * (docs/course-gates.md > "Microsoft's own modules"). `entries` is [{ path, reason }]; `courses`, `store` and `today`
 * as in addPages. A page the course shows is dropped instead, which records it too. Returns { store, results: [{
 * entry }], problems }.
 */
export function leaveOut({ courses, store, entries, today }) {
  const list = clone(store);
  const results = [];
  const problems = [];
  for (const entry of entries) {
    const { path, reason } = entry;
    const shown = ["current", "next"]
      .map((name) => courses[name] && placeOf(courses[name], path))
      .find(Boolean);
    if (!isOfficial(courses, path))
      problems.push(
        `${path}: not a module of Microsoft's own course for the exam, so there is nothing to leave out`,
      );
    else if (shown)
      problems.push(
        `${path}: the course shows it under ${shown.task.key} (drop it there instead)`,
      );
    else {
      leftOutEntry(list, { path, reason, today });
      results.push({ entry });
    }
  }
  return { store: list, results, problems };
}

/** Remembers in the decision list that a page belongs to a task; `pinned` also fixes that it is shown there. */
function remember(store, entry, { today, pinned }) {
  const known = store.decisions.find(
    (d) => d.task === entry.task && d.target === entry.path,
  );
  const free = !store.decisions.some(
    (d) => d.target === entry.path && d.pinned === true,
  );
  if (known) {
    if (known.class === "supporting" && entry.class === "core") {
      delete known.relation;
      Object.assign(known, {
        class: entry.class,
        reason: entry.reason,
        by: "maintainer",
        at: today,
      });
    }
    if (pinned && free) known.pinned = true;
    return;
  }
  store.decisions.push({
    task: entry.task,
    target: entry.path,
    decision: "accept",
    class: entry.class,
    ...(entry.class === "supporting" ? { relation: entry.relation } : {}),
    reason: entry.reason,
    by: "maintainer",
    at: today,
    ...(pinned && free ? { pinned: true } : {}),
    ...(DOC_KINDS.includes(entry.kind) ? { title: entry.title } : {}),
  });
}

/**
 * Puts pages into the course files of one exam and into its decision list.
 *   courses  { current, next?, previous? }: the parsed course files the exam has
 *   store    its parsed decision list
 *   entries  [{ task, path, title, quote, class?, relation?, why?, unitSig? }], checked against the live pages; for
 *            the fundamentals of a skill group `task` is `<domain>/<group>/@foundations` and `why` says what it teaches
 *   links    Map: module path -> the documentation paths its last unit lists
 * Returns { courses, store, results, problems }: changed copies, one result per entry ({ entry, files: { current,
 * next, previous } } with addToCourse's answers) and what could not be added. With a problem nothing should be written.
 */
export function addPages({
  courses,
  store,
  entries,
  today,
  links = new Map(),
}) {
  const files = copiesOf(courses);
  const list = clone(store);
  const results = [];
  const problems = [];
  // a task of the upcoming course that continues one of the course in force: its decisions move along with it on the day
  // the upcoming course takes over (course-promote.mjs)
  const before = new Map(
    files.next && files.current
      ? rekeyBetween(files.current, files.next).tasks.map(([from, to]) => [
          to,
          from,
        ])
      : [],
  );
  const accepted = (task, path) =>
    list.decisions.some(
      (d) => d.task === task && d.target === path && d.decision === "accept",
    );
  // The tasks of the course in force come first: a page that covers one of them and a task only another version has is
  // shown under the task that both know. The pages of one task go in by address, the order the builder gives pages it
  // knows nothing else about.
  const versionsRank = (key) =>
    taskOf(files.current, key) || isFoundationKey(key)
      ? 0
      : taskOf(files.next, key)
        ? 1
        : 2;
  const keyIn = groupKeysIn(files);
  // the fundamentals of a skill group are named by its key in the course in force
  const entryIn = (name, entry) =>
    isFoundationKey(entry.task)
      ? {
          ...entry,
          task: foundationKey(keyIn[name](groupKeyOf(entry.task))),
        }
      : entry;
  const ordered = [
    ...Map.groupBy(
      entries.map((e) => ({ class: "core", ...e, kind: kindOfPath(e.path) })),
      (e) => e.task,
    ),
  ]
    .sort(([a], [b]) => versionsRank(a) - versionsRank(b))
    .flatMap(([, pages]) => pages.sort((a, b) => byText(a.path, b.path)));
  for (const entry of ordered) {
    const label = `${entry.task} | ${entry.path}`;
    const rejected = list.decisions.find(
      (d) =>
        d.task === entry.task &&
        d.target === entry.path &&
        d.decision === "reject",
    );
    if (rejected) {
      problems.push(
        `${label}: the maintainer rejected this page for this task on ${rejected.at} (${rejected.reason})`,
      );
      continue;
    }
    const done = Object.fromEntries(
      Object.entries(files).map(([name, course]) => [
        name,
        addToCourse(course, entryIn(name, entry), { today, links }),
      ]),
    );
    results.push({ entry, files: done });
    const answers = Object.values(done);
    if (answers.every((a) => a.how === "absent"))
      problems.push(`${label}: no course of the exam has this task`);
    for (const [name, a] of Object.entries(done))
      if (a.how === "refused")
        problems.push(`${label} (${name}): ${a.problem}`);
    // the decision list is read when the course is built again, which a previous course never is
    const live = ["current", "next"].filter(
      (name) => done[name] && !["absent", "refused"].includes(done[name].how),
    );
    if (!live.length) continue;
    if (
      done.current?.how === "absent" &&
      accepted(before.get(entry.task), entry.path)
    )
      continue;
    const card = live.some((name) =>
      ["card", "raised"].includes(done[name].how),
    );
    remember(
      list,
      isFoundationKey(entry.task)
        ? {
            ...entryIn(live[0], entry),
            class: FOUNDATION_CLASS,
            reason: entry.why,
          }
        : { ...entry, reason: entry.quote },
      { today, pinned: card },
    );
    // a pointer is built again when the page is also accepted, and stays, where it is shown
    const pointing = live.find((name) => done[name].how === "pointer");
    if (!pointing) continue;
    const { task, pick } = placeOf(files[pointing], entry.path);
    remember(
      list,
      {
        task: task.key,
        path: entry.path,
        kind: entry.kind,
        title: pick.title,
        class: pick.class,
        relation: pick.relation,
        reason:
          (pick.class === "supporting" ? pick.why : pick.evidence) ??
          "Shown here; the page also covers another task of the course.",
      },
      { today, pinned: true },
    );
  }
  // a module that was left out on purpose has found its skill
  const accepts = list.decisions.filter((d) => d.decision === "accept");
  const kept = takenIn(list, new Set(accepts.map((d) => d.target)));
  return { courses: files, store: kept, results, problems };
}
