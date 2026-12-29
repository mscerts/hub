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
  eachPick,
  kindOfPath,
} from "./course-format.mjs";
import { isFoundationKey } from "./course-foundations.mjs";
import { rekeyBetween } from "./course-next.mjs";
import { officialModules, takenIn } from "./course-official.mjs";
import { pickRank } from "./course-build.mjs";

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const clone = (value) => JSON.parse(JSON.stringify(value));

/** The field of a task that holds its pointers to pages of this kind that are shown under another task. */
const pointersOf = (kind) =>
  DOC_KINDS.includes(kind) ? "docOverlaps" : "overlaps";

/** Whether two kinds stand in the same tab of the page: the modules, or the documentation. */
const sameTab = (a, b) => DOC_KINDS.includes(a) === DOC_KINDS.includes(b);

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

/**
 * Puts one page under one task of one course file (changed in place). `entry` is { task, path, kind, title, quote,
 * class, relation?, why?, unitSig? }. Returns { how, under? }:
 *   card     the page is a card of the task now
 *   pointer  the course shows the page under another task (`under`), so the task points there: a page is shown once
 *   there    the task has the card or the pointer already
 *   own      the page is shown under another task and this one has pages of its own, so nothing is added
 *   absent   the course has no such task
 *   refused  `problem` says why the page can't go there
 */
export function addToCourse(course, entry, { today, links } = {}) {
  const task = taskOf(course, entry.task);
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
  const field = pointersOf(entry.kind);
  const ownPages = task.picks.filter((p) => sameTab(p.target.kind, entry.kind));
  const place = placeOf(course, entry.path);
  if (place) {
    if (place.task.key === entry.task) return { how: "there" };
    if (isFoundationKey(place.task.key))
      return {
        how: "refused",
        problem: `the page is one of the fundamentals of a skill group (${place.task.key}), and a task can't point there`,
      };
    if (task[field]?.some((o) => o.path === entry.path))
      return { how: "there" };
    if (ownPages.length) return { how: "own", under: place.task.key };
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
    class: entry.class,
    ...(entry.class === "supporting" ? { relation: entry.relation } : {}),
    ...sourceOf(course, entry, links),
    ...(entry.class === "supporting" ? { why: entry.why } : {}),
  };
  // the builder keeps the quote of a page that the exam's own course does not name; the decision list has it always
  if (entry.class === "supporting" || !["P1", "P2"].includes(pick.source))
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
  const after = task.picks.findLastIndex((p) => pickRank(p) <= pickRank(pick));
  task.picks.splice(after + 1, 0, pick);
  // a task with a page of its own needs no pointer to another task's
  delete task[field];
  return { how: "card" };
}

/**
 * Takes pages out of a course again, for example because Microsoft ended what they describe (docs/course-gates.md >
 * "Pages added by hand"). `entries` is [{ path, reason }]; `courses`, `store` and `today` as in addPages. A page
 * leaves every course file of the exam with its pointers, and is rejected for each task that had it, so that a rebuild
 * does not bring it back. Returns { courses, store, results: [{ entry, files: { <name>: [task keys] } }], problems }.
 */
export function dropPages({ courses, store, entries, today }) {
  const files = Object.fromEntries(
    Object.entries(courses)
      .filter(([, course]) => course)
      .map(([name, course]) => [name, clone(course)]),
  );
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
          if (group.foundations)
            group.foundations = group.foundations.filter(
              (p) => p.target.path !== path,
            );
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
 *   entries  [{ task, path, title, quote, class?, relation?, why?, unitSig? }], checked against the live pages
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
  const files = Object.fromEntries(
    Object.entries(courses)
      .filter(([, course]) => course)
      .map(([name, course]) => [name, clone(course)]),
  );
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
    taskOf(files.current, key) ? 0 : taskOf(files.next, key) ? 1 : 2;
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
        addToCourse(course, entry, { today, links }),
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
    const card = live.some((name) => done[name].how === "card");
    remember(list, { ...entry, reason: entry.quote }, { today, pinned: card });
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
