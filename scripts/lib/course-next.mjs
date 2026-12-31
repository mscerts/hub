/**
 * The upcoming course: what a course becomes when the study guide announces other tasks (docs/courses.md, "The two
 * versions"; the decisions of the maintainers are in docs/course-next.md).
 *
 * The course in force (src/data_files/courses/<CODE>.json) is carried forward to the upcoming version of the
 * guide, and only what is new is built again:
 *
 *   same        the task is in the same place with the same words: its picks and decisions carry over untouched
 *   moved       the same words in another place: the picks carry over under the new key
 *   reworded    other words, same task (the old and the new wording share at least CONFIRM_SIMILARITY of their
 *               words, or have the same key: a key holds only the start of a long task): the picks carry over;
 *               from CARRY_SIMILARITY up they are trusted, below it a person confirms them (`pending.confirm`),
 *               so the course is not complete until they have
 *   added       a task with no counterpart: it has no picks yet (`pending.added`) and goes through the pipeline
 *   removed     a task of the old guide with no counterpart: its picks leave with it
 *
 * A group of the new guide that continues a group of the course (the same title, or a renamed group that at least
 * half of its tasks come from) keeps its fundamentals; one that is new gets them from the pipeline
 * (`pending.foundations`). When too much changed (MAJOR_SHARE of the tasks, or a domain or a group appeared or
 * went) the course is not patched: `planNext` says so and the whole pipeline is the way.
 *
 * Everything here is pure: the command line (scripts/course-next.mjs) reads and writes the files.
 */

import {
  REWORD_THRESHOLD,
  REWRITTEN_SHARE,
  align,
  norm,
  wordOverlap,
} from "../../src/utils/guide-changes/diff.mjs";
import {
  foundationKey,
  groupKeyOf,
  isFoundationKey,
} from "./course-foundations.mjs";
import { buildAudience, eachConcept } from "./course-audience.mjs";
import { DOC_KINDS, coversTask, moduleOfPick } from "./course-format.mjs";
import { squish } from "./course-guide.mjs";
import {
  dayBefore,
  prettyDate,
  untilDate,
} from "../../src/utils/guide-changes/state.mjs";
import { isMonth } from "../../src/utils/guide-change-date.mjs";
import { diffAudience } from "./course-status.mjs";
import { versionRef, withVersion } from "./course-version.mjs";

/** From this share of shared words a reworded task keeps its picks without anyone looking at them. */
export const CARRY_SIMILARITY = 0.8;
/** Below this share a task and its old wording are not the same task: removed and added. */
export const CONFIRM_SIMILARITY = REWORD_THRESHOLD;
/** More than this share of new or reworded tasks is a rewrite, not an update: the whole pipeline instead. */
export const MAJOR_SHARE = REWRITTEN_SHARE;

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The tasks of a tree (a parsed guide or a course file) as rows with their place, in order. */
function rowsOf(tree) {
  return (tree.domains ?? []).flatMap((domain) =>
    (domain.groups ?? []).flatMap((group) =>
      (group.tasks ?? []).map((task) => ({
        key: task.key,
        text: squish(task.text),
        domain: squish(domain.title),
        group: squish(group.title),
        task,
      })),
    ),
  );
}

/** How alike two wordings are, from 0 to 1; 1 is the same words (case, punctuation and a plural s aside). */
const likeness = (a, b) =>
  norm(a) === norm(b) ? 1 : Math.round(wordOverlap(a, b) * 100) / 100;

/**
 * How the tasks of the course pair with the tasks of the upcoming guide. Returns
 * [{ kind: "same" | "moved" | "reworded" | "added" | "removed", old?, new?, similarity? }]: the new tasks in the
 * guide's order (each as same, moved, reworded or added), then the removed ones.
 *
 * The same key is not enough for "same": a key holds only the first 60 characters of a task (`slug` in
 * course-guide.mjs), so Microsoft can change the end of a long task without changing its key.
 */
export function pairTasks(course, guide) {
  const olds = rowsOf(course);
  const news = rowsOf(guide);
  const oldAt = new Map(olds.map((o) => [o.key, o]));
  const pairs = new Map(); // new key -> { old, kind, similarity }
  const takenOld = new Set(); // the keys of the old tasks that have a pair
  const match = (old, now, similarity, kind) => {
    pairs.set(now.key, { old, kind, similarity });
    takenOld.add(old.key);
  };
  // what is left on both sides, by words: equal words (a move), then the most alike down to `threshold`
  const pairByWords = (threshold) => {
    const queueOf = (rows) => {
      const byWords = new Map();
      for (const row of rows) {
        const list = byWords.get(row.text) ?? [];
        list.push(row);
        byWords.set(row.text, list);
      }
      return (text) => byWords.get(text)?.shift();
    };
    const restOld = olds.filter((o) => !takenOld.has(o.key));
    const restNew = news.filter((n) => !pairs.has(n.key));
    const nextOld = queueOf(restOld);
    const nextNew = queueOf(restNew);
    for (const entry of align(
      restOld.map((r) => r.text),
      restNew.map((r) => r.text),
      threshold,
    )) {
      if (!entry.old || entry.new === undefined) continue;
      const score = likeness(entry.old, entry.new);
      match(
        nextOld(entry.old),
        nextNew(entry.new),
        score,
        score === 1 ? "moved" : "reworded",
      );
    }
  };
  // 1. the same key and the same words: the task did not change
  for (const n of news) {
    const old = oldAt.get(n.key);
    if (old && likeness(old.text, n.text) === 1) match(old, n, 1, "same");
  }
  // 2. the same words under another key: a move. Before the next step, because tasks of a group that start with
  // the same 60 characters have keys that only end in a number (`-2`), and the number follows their order
  pairByWords(1);
  // 3. the same key with other words: reworded, however few words are left (a low similarity is confirmed by a
  // person). A key that is in both guides is therefore never removed and added, which would drop its decisions
  for (const n of news) {
    const old = oldAt.get(n.key);
    if (old && !takenOld.has(old.key) && !pairs.has(n.key))
      match(old, n, likeness(old.text, n.text), "reworded");
  }
  // 4. what is left, the most alike first
  pairByWords(CONFIRM_SIMILARITY);
  // 5. a skill group that kept most of its tasks under a new title and has as many tasks left over on each side:
  // what is left is paired by position, as a reworded task, when each pair shares at least one word ("Create an
  // agent flow" and "Create a workflow": a rename the words alone miss). The pair carries a low similarity, so a
  // person confirms it before its picks are trusted.
  const groupOf = (row) => `${row.domain}\u0000${row.group}`;
  const claimed = new Set();
  const newGroups = [...new Set(news.map(groupOf))];
  for (const newGroup of newGroups) {
    const votes = new Map(); // old group -> how many tasks of this new group came from it
    for (const n of news) {
      const pair = pairs.get(n.key);
      if (groupOf(n) === newGroup && pair)
        votes.set(groupOf(pair.old), (votes.get(groupOf(pair.old)) ?? 0) + 1);
    }
    const oldGroup = [...votes.entries()]
      .filter(([group]) => !claimed.has(group))
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    if (oldGroup === undefined) continue;
    const leftOld = olds.filter(
      (o) => groupOf(o) === oldGroup && !takenOld.has(o.key),
    );
    const leftNew = news.filter(
      (n) => groupOf(n) === newGroup && !pairs.has(n.key),
    );
    if (!leftOld.length || leftOld.length !== leftNew.length) continue;
    // a group with the same title gives no hint that its words changed: a removed and an added task in it are
    // as likely two different tasks, so only a renamed group is trusted
    if (norm(leftOld[0].group) === norm(leftNew[0].group)) continue;
    const scores = leftOld.map((o, i) => wordOverlap(o.text, leftNew[i].text));
    if (scores.some((score) => score <= 0)) continue;
    claimed.add(oldGroup);
    leftOld.forEach((o, i) =>
      match(o, leftNew[i], Math.round(scores[i] * 100) / 100, "reworded"),
    );
  }
  return [
    ...news.map((n) =>
      pairs.has(n.key)
        ? { ...pairs.get(n.key), new: n }
        : { kind: "added", new: n },
    ),
    ...olds
      .filter((o) => !takenOld.has(o.key))
      .map((o) => ({ kind: "removed", old: o })),
  ];
}

const slug = (text) => norm(text);

/** The skill groups of a tree as [{ domain, group, key }] (the key is the group's key, from its first task). */
function groupsOf(tree) {
  return (tree.domains ?? []).flatMap((domain) =>
    (domain.groups ?? []).map((group) => ({
      domain: squish(domain.title),
      group: squish(group.title),
      key: group.tasks?.[0] ? groupKeyOf(group.tasks[0].key) : null,
      node: group,
    })),
  );
}

/** The group with the same title as `wanted`, in the same domain first. */
function sameTitle(wanted, groups) {
  const same = groups.filter((g) => slug(g.group) === slug(wanted.group));
  return (
    same.find((g) => slug(g.domain) === slug(wanted.domain)) ??
    (same.length === 1 ? same[0] : null)
  );
}

/**
 * Which group of the course every group of the guide continues, as a Map of the two (a group that is new has no
 * entry). The title decides. A group that Microsoft renamed is found by its tasks (`pairs` of pairTasks): it
 * continues the group that at least half of its tasks come from, when no other group of the guide continues that
 * one. Without this the fundamentals of a renamed group, and the decisions about them, would be left behind.
 */
function continuedGroups(oldGroups, newGroups, pairs) {
  const found = new Map();
  for (const group of newGroups) {
    const same = sameTitle(group, oldGroups);
    if (same) found.set(group, same);
  }
  const taken = new Set(found.values());
  const candidates = [];
  for (const group of newGroups) {
    if (found.has(group)) continue;
    const from = new Map(); // key of an old group -> how many tasks of the new group come from it
    for (const pair of pairs) {
      if (!pair.old || !pair.new || groupKeyOf(pair.new.key) !== group.key)
        continue;
      const key = groupKeyOf(pair.old.key);
      from.set(key, (from.get(key) ?? 0) + 1);
    }
    for (const old of oldGroups) {
      const shared = from.get(old.key) ?? 0;
      if (shared * 2 >= group.node.tasks.length && shared > 0)
        candidates.push({ group, old, shared });
    }
  }
  candidates.sort((a, b) => b.shared - a.shared);
  for (const { group, old } of candidates) {
    if (found.has(group) || taken.has(old)) continue;
    found.set(group, old);
    taken.add(old);
  }
  return found;
}

/**
 * What the change is, task by task, and whether it is an update or a rewrite.
 *   course  the course in force            guide  the parsed upcoming guide (`ok`)
 * Returns { pairs, counts, major }. `major` is null for an update, else the reasons the course is not patched.
 */
export function planNext({ course, guide }) {
  const pairs = pairTasks(course, guide);
  const count = (kind) => pairs.filter((p) => p.kind === kind).length;
  const counts = {
    same: count("same"),
    moved: count("moved"),
    reworded: count("reworded"),
    added: count("added"),
    removed: count("removed"),
    tasks: guide.domains.reduce(
      (n, d) => n + d.groups.reduce((m, g) => m + g.tasks.length, 0),
      0,
    ),
  };
  const reasons = [];
  const titles = (tree) =>
    new Set((tree.domains ?? []).map((d) => slug(d.title)));
  const before = titles(course);
  const after = titles(guide);
  for (const t of after)
    if (!before.has(t)) reasons.push("a domain is new in the upcoming guide");
  for (const t of before)
    if (!after.has(t)) reasons.push("a domain is gone from the upcoming guide");
  const oldGroups = groupsOf(course);
  const newGroups = groupsOf(guide);
  const continued = continuedGroups(oldGroups, newGroups, pairs);
  const kept = new Set(continued.values());
  const unmatchedNew = newGroups.filter((g) => !continued.has(g));
  const unmatchedOld = oldGroups.filter(
    (g) => !kept.has(g) && !sameTitle(g, newGroups),
  );
  if (unmatchedNew.length)
    reasons.push(
      `${unmatchedNew.length} skill group${unmatchedNew.length === 1 ? " is" : "s are"} new: ${unmatchedNew.map((g) => g.group).join("; ")}`,
    );
  if (unmatchedOld.length)
    reasons.push(
      `${unmatchedOld.length} skill group${unmatchedOld.length === 1 ? " is" : "s are"} gone: ${unmatchedOld.map((g) => g.group).join("; ")}`,
    );
  const share = counts.tasks
    ? (counts.added + counts.reworded) / counts.tasks
    : 0;
  if (share > MAJOR_SHARE)
    reasons.push(
      `${counts.added + counts.reworded} of ${counts.tasks} tasks are new or reworded (more than ${Math.round(MAJOR_SHARE * 100)}%)`,
    );
  return {
    pairs,
    counts,
    share: Math.round(share * 100) / 100,
    major: reasons.length ? [...new Set(reasons)] : null,
  };
}

const clone = (value) => structuredClone(value);

/**
 * The audience profile of the upcoming course: the new version's (the validator compares it with the guide
 * version the course names), with the picks of every prerequisite concept the course in force had decided whose
 * key is still there. A guide without an audience profile keeps the course's.
 */
function carryAudience(guideAudience, courseAudience) {
  if (!guideAudience) return clone(courseAudience);
  const concepts = eachConcept(courseAudience)
    .filter((item) => item.key && item.picks)
    .map((item) => ({ key: item.key, picks: item.picks }));
  return buildAudience(guideAudience, { concepts });
}

/**
 * Build the upcoming course. `course` is the course in force, `guide` the parsed upcoming guide and `version` its
 * history version ({ n, asOf, firstSeen, lines }) and `today` a day (YYYY-MM-DD). Returns
 *   { ok: false, plan }                      the change is a rewrite: nothing is built (the whole pipeline instead)
 *   { ok: true, next, plan, report, rekey }
 * `rekey` lists the tasks and groups whose key changed ({ tasks: [[from, to]], groups: [[from, to]], removed }):
 * the decision list (src/data_files/course-decisions/<CODE>.json) is keyed by task, so it is moved to the new keys
 * with rekeyDecisions when the upcoming course takes over, not before (the course in force still uses the old
 * ones). `force` builds the patch although the change is a rewrite.
 */
export function buildNext({ course, guide, version, today, force = false }) {
  const plan = planNext({ course, guide });
  if (plan.major && !force) return { ok: false, plan };

  const keyMap = new Map(); // old task key -> new task key, for every carried task
  const confirm = [];
  const added = [];
  for (const pair of plan.pairs) {
    if (pair.kind === "added") added.push(pair.new.key);
    if (!pair.old || !pair.new) continue;
    keyMap.set(pair.old.key, pair.new.key);
    if (pair.kind === "reworded" && pair.similarity < CARRY_SIMILARITY)
      confirm.push({
        key: pair.new.key,
        was: pair.old.text,
        similarity: pair.similarity,
      });
  }
  const pairOf = new Map(
    plan.pairs.filter((p) => p.new).map((p) => [p.new.key, p]),
  );
  const newGroups = groupsOf(guide);
  const continued = continuedGroups(groupsOf(course), newGroups, plan.pairs);
  const groupMap = new Map(); // old group key -> new group key
  const foundationsPending = [];

  const domains = guide.domains.map((domain) => ({
    title: domain.title,
    ...(domain.weight ? { weight: domain.weight } : {}),
    groups: domain.groups.map((group) => {
      const counterpart = continued.get(
        newGroups.find((g) => g.node === group),
      );
      const groupKey = group.tasks[0] ? groupKeyOf(group.tasks[0].key) : null;
      if (counterpart?.key && groupKey) groupMap.set(counterpart.key, groupKey);
      if (!counterpart && groupKey) foundationsPending.push(groupKey);
      const foundations = counterpart?.node.foundations;
      return {
        title: group.title,
        ...(foundations?.length ? { foundations: clone(foundations) } : {}),
        tasks: group.tasks.map((task) => {
          const pair = pairOf.get(task.key);
          const old = pair?.old?.task;
          const overlaps = (old?.overlaps ?? [])
            .map((o) => ({
              ...clone(o),
              shownUnder: keyMap.get(o.shownUnder),
            }))
            .filter((o) => o.shownUnder && !isFoundationKey(o.shownUnder));
          const docOverlaps = (old?.docOverlaps ?? [])
            .map((o) => ({
              ...clone(o),
              shownUnder: keyMap.get(o.shownUnder),
            }))
            .filter((o) => o.shownUnder && !isFoundationKey(o.shownUnder));
          return {
            key: task.key,
            text: task.text,
            picks: old?.picks ? clone(old.picks) : [],
            ...(overlaps.length ? { overlaps } : {}),
            ...(docOverlaps.length ? { docOverlaps } : {}),
          };
        }),
      };
    }),
  }));

  const taskKeys = new Set(
    plan.pairs.filter((p) => p.new).map((p) => p.new.key),
  );
  const rejected = (course.rejected ?? [])
    .map((entry) => {
      const key = keyMap.get(entry.taskKey);
      if (key) return { ...entry, taskKey: key };
      const group = groupMap.get(groupKeyOf(entry.taskKey));
      return isFoundationKey(entry.taskKey) && group
        ? { ...entry, taskKey: foundationKey(group) }
        : null;
    })
    .filter(
      (entry) =>
        entry &&
        (taskKeys.has(entry.taskKey) || isFoundationKey(entry.taskKey)),
    )
    .sort((a, b) => byText(a.taskKey, b.taskKey) || byText(a.path, b.path));

  const pending = {
    ...(added.length ? { added } : {}),
    ...(confirm.length ? { confirm } : {}),
    ...(foundationsPending.length ? { foundations: foundationsPending } : {}),
  };
  const inputs = { ...course.inputs };
  delete inputs.guideHash;
  delete inputs.guideAsOf;
  const base = {
    schemaVersion: course.schemaVersion,
    code: course.code,
    name: course.name,
    inputs: { ...inputs, builtAt: today },
    ...(guide.audience || course.audience
      ? { audience: carryAudience(guide.audience, course.audience) }
      : {}),
    domains,
    rejected,
    ...(Object.keys(pending).length ? { pending } : {}),
  };
  const withAsOf = guide.asOf?.text
    ? { ...base, inputs: { guideAsOf: guide.asOf.text, ...base.inputs } }
    : base;
  prunePicked(withAsOf);
  const next = withVersion(withAsOf, versionRef(version));

  // the keys that changed, for the decision list (see rekeyDecisions: it is done when the upcoming course takes over)
  const rekey = rekeyBetween(course, next);
  const audience = diffAudience(course.audience, guide.audience);
  return {
    ok: true,
    next,
    plan,
    rekey,
    report: {
      carried: plan.counts.same + plan.counts.moved + plan.counts.reworded,
      confirm,
      added,
      removed: plan.pairs
        .filter((p) => p.kind === "removed")
        .map((p) => p.old.key),
      foundations: foundationsPending,
      audienceChanged: Boolean(audience?.changed),
    },
  };
}

/** Whether an upcoming course is complete: nothing is left to build or to confirm. */
export function isComplete(next) {
  const pending = next?.pending;
  return (
    !pending ||
    ((pending.added ?? []).length === 0 &&
      (pending.confirm ?? []).length === 0 &&
      (pending.foundations ?? []).length === 0)
  );
}

function dropPendingIfEmpty(course) {
  if (!course.pending) return course;
  const pending = Object.fromEntries(
    Object.entries(course.pending).filter(([, list]) => list.length > 0),
  );
  const { pending: _old, ...rest } = course;
  return Object.keys(pending).length ? { ...rest, pending } : rest;
}

/** Say of reworded tasks that their carried picks still fit: `keys` (or every one with `all`). */
export function confirmPending(next, { keys = [], all = false } = {}) {
  const list = next.pending?.confirm ?? [];
  const unknown = keys.filter((k) => !list.some((c) => c.key === k));
  const left = list.filter((c) => !(all || keys.includes(c.key)));
  const pending = { ...next.pending, confirm: left };
  return {
    next: dropPendingIfEmpty({ ...next, pending }),
    confirmed: list.length - left.length,
    unknown,
  };
}

/** Say that the carried picks of a reworded task do not fit: they go, and the task is built like an added one. */
export function rejectPending(next, key) {
  const list = next.pending?.confirm ?? [];
  if (!list.some((c) => c.key === key)) return { next, rejected: false };
  const copy = clone(next);
  for (const d of copy.domains)
    for (const g of d.groups)
      for (const t of g.tasks)
        if (t.key === key) {
          t.picks = [];
          delete t.overlaps;
          delete t.docOverlaps;
        }
  copy.pending = {
    ...copy.pending,
    confirm: list.filter((c) => c.key !== key),
    added: [...(copy.pending.added ?? []), key],
  };
  repairOverlaps(copy);
  prunePicked(copy);
  return { next: dropPendingIfEmpty(copy), rejected: true };
}

/**
 * A page appears once in a course. The build that made the picks of `mergeBuilt` saw only the tasks it judged, so a
 * page it picked may already be shown under a task or fundamentals list the upcoming course carried over. The
 * carried one stays; the merged pick goes, and a task that no module (or documentation page) of its own covers
 * points to where the page is shown when that holder is another task (never a group's fundamentals).
 */
function dedupeMerged(course, mergedTasks, mergedGroups) {
  const holder = new Map();
  const pathOf = (pick) => pick?.target?.path;
  const groupKey = (g) => (g.tasks[0] ? groupKeyOf(g.tasks[0].key) : null);
  for (const d of course.domains)
    for (const g of d.groups) {
      const gk = groupKey(g);
      if (gk && !mergedGroups.has(gk))
        for (const pick of g.foundations ?? [])
          if (pathOf(pick) && !holder.has(pathOf(pick)))
            holder.set(pathOf(pick), foundationKey(gk));
      for (const t of g.tasks)
        if (!mergedTasks.has(t.key))
          for (const pick of t.picks ?? [])
            if (pathOf(pick) && !holder.has(pathOf(pick)))
              holder.set(pathOf(pick), t.key);
    }
  for (const d of course.domains)
    for (const g of d.groups) {
      const gk = groupKey(g);
      if (gk && mergedGroups.has(gk) && g.foundations) {
        g.foundations = g.foundations.filter((p) => !holder.has(pathOf(p)));
        if (!g.foundations.length) delete g.foundations;
      }
      for (const t of g.tasks) {
        if (!mergedTasks.has(t.key)) continue;
        const dropped = (t.picks ?? []).filter((p) => holder.has(pathOf(p)));
        if (!dropped.length) continue;
        t.picks = t.picks.filter((p) => !holder.has(pathOf(p)));
        const point = (kinds, field) => {
          const left = t.picks.some((p) => kinds.includes(p.target?.kind));
          const entries = dropped
            .filter(
              (p) =>
                kinds.includes(p.target?.kind) &&
                (!left || p.class !== "supporting"),
            )
            .map((p) => ({
              path: pathOf(p),
              title: p.title,
              shownUnder: holder.get(pathOf(p)),
            }))
            .filter((o) => o.shownUnder && !isFoundationKey(o.shownUnder));
          if (coversTask(t.picks, kinds)) delete t[field];
          else if (entries.length) t[field] = [...(t[field] ?? []), ...entries];
        };
        point(["module"], "overlaps");
        point(DOC_KINDS, "docOverlaps");
      }
    }
  repairOverlaps(course);
}

/**
 * Follow every overlap/docOverlap pointer across the course to the task that currently shows the page, dropping
 * pointers to pages shown nowhere or only in a group's fundamentals, self-pointers, duplicates, and pointers on
 * tasks that a pick of that kind already covers.
 */
function repairOverlaps(course) {
  const taskHolder = new Map();
  for (const d of course.domains)
    for (const g of d.groups)
      for (const t of g.tasks)
        for (const pick of t.picks ?? [])
          if (pick?.target?.path && !taskHolder.has(pick.target.path))
            taskHolder.set(pick.target.path, t.key);
  for (const d of course.domains)
    for (const g of d.groups)
      for (const t of g.tasks) {
        for (const [field, kinds] of [
          ["overlaps", ["module"]],
          ["docOverlaps", DOC_KINDS],
        ]) {
          if (!t[field]) continue;
          const seen = new Set();
          const fixed = coversTask(t.picks, kinds)
            ? []
            : t[field]
                .map((o) => ({ ...o, shownUnder: taskHolder.get(o.path) }))
                .filter((o) => {
                  if (
                    !o.shownUnder ||
                    isFoundationKey(o.shownUnder) ||
                    o.shownUnder === t.key ||
                    seen.has(o.path)
                  )
                    return false;
                  seen.add(o.path);
                  return true;
                });
          if (fixed.length) t[field] = fixed;
          else delete t[field];
        }
      }
}

/** Remove `inputs.picked` entries for modules no pick in the course references anymore. */
function prunePicked(course) {
  if (!course.inputs?.picked) return;
  const scopeModules = new Set(
    (course.inputs?.scope?.modules ?? []).map((e) => e[0]),
  );
  const used = new Set();
  for (const d of course.domains ?? [])
    for (const g of d.groups ?? []) {
      for (const p of g.foundations ?? []) {
        const m = moduleOfPick(p);
        if (m && !scopeModules.has(m)) used.add(m);
      }
      for (const t of g.tasks ?? [])
        for (const p of t.picks ?? []) {
          const m = moduleOfPick(p);
          if (m && !scopeModules.has(m)) used.add(m);
        }
    }
  const kept = course.inputs.picked.filter((e) => used.has(e[0]));
  if (kept.length)
    course.inputs.picked = kept.sort((a, b) => byText(a[0], b[0]));
  else delete course.inputs.picked;
}

/** Record modules used by merged picks in `inputs.picked` and prune any orphaned entries. */
function carryPicked(course, built) {
  const have = new Map((course.inputs?.picked ?? []).map((e) => [e[0], e]));
  for (const entry of built.inputs?.picked ?? [])
    if (!have.has(entry[0])) have.set(entry[0], entry);
  if (have.size) course.inputs.picked = [...have.values()];
  prunePicked(course);
}

/** Carry remembered rejections from `built` for the newly merged tasks and group fundamentals. */
function carryRejected(course, built, mergedTasks, mergedGroups) {
  const map = new Map(
    (course.rejected ?? []).map((e) => [`${e.taskKey}|${e.path}`, e]),
  );
  for (const entry of built.rejected ?? []) {
    const k = entry?.taskKey;
    if (!k || !entry?.path) continue;
    const relevant = isFoundationKey(k)
      ? mergedGroups.has(groupKeyOf(k))
      : mergedTasks.has(k);
    if (relevant) map.set(`${k}|${entry.path}`, clone(entry));
  }
  course.rejected = [...map.values()].sort(
    (a, b) => byText(a.taskKey, b.taskKey) || byText(a.path, b.path),
  );
}

/**
 * Take the picks that a build made for the tasks (and the groups' fundamentals) still to be built from `built`
 * (a course file of the same exam made from the same version), and clear them from `pending`. Returns
 * { next, merged: { tasks, groups }, missing: [keys the built course has no task for] }.
 */
export function mergeBuilt(next, built) {
  const copy = clone(next);
  const builtTasks = new Map();
  const builtGroups = new Map();
  for (const d of built.domains ?? [])
    for (const g of d.groups ?? []) {
      if (g.tasks?.[0]) builtGroups.set(groupKeyOf(g.tasks[0].key), g);
      for (const t of g.tasks ?? []) builtTasks.set(t.key, t);
    }
  const wantedTasks = new Set(copy.pending?.added ?? []);
  const wantedGroups = new Set(copy.pending?.foundations ?? []);
  const doneTasks = [];
  const doneGroups = [];
  for (const d of copy.domains)
    for (const g of d.groups) {
      const groupKey = g.tasks[0] ? groupKeyOf(g.tasks[0].key) : null;
      if (groupKey && wantedGroups.has(groupKey) && builtGroups.has(groupKey)) {
        const found = builtGroups.get(groupKey).foundations;
        if (found?.length) g.foundations = clone(found);
        else delete g.foundations;
        doneGroups.push(groupKey);
      }
      for (const t of g.tasks)
        if (wantedTasks.has(t.key) && builtTasks.has(t.key)) {
          const source = builtTasks.get(t.key);
          t.picks = clone(source.picks ?? []);
          if (source.overlaps?.length) t.overlaps = clone(source.overlaps);
          else delete t.overlaps;
          if (source.docOverlaps?.length)
            t.docOverlaps = clone(source.docOverlaps);
          else delete t.docOverlaps;
          doneTasks.push(t.key);
        }
    }
  const mergedTaskSet = new Set(doneTasks);
  const mergedGroupSet = new Set(doneGroups);
  dedupeMerged(copy, mergedTaskSet, mergedGroupSet);
  carryPicked(copy, built);
  carryRejected(copy, built, mergedTaskSet, mergedGroupSet);
  if (copy.pending) {
    copy.pending = {
      ...copy.pending,
      added: (copy.pending.added ?? []).filter((k) => !doneTasks.includes(k)),
      foundations: (copy.pending.foundations ?? []).filter(
        (k) => !doneGroups.includes(k),
      ),
    };
  }
  return {
    next: dropPendingIfEmpty(copy),
    merged: { tasks: doneTasks, groups: doneGroups },
    missing: [
      ...[...wantedTasks].filter((k) => !doneTasks.includes(k)),
      ...[...wantedGroups].filter((k) => !doneGroups.includes(k)),
    ],
  };
}

/**
 * The keys that differ between the course in force and an upcoming course, for the decision list:
 * { tasks: [[from, to]], groups: [[from, to]], removed: [task keys], groupsGone: [group keys] }. Computed the
 * same way whenever it is asked, from the two courses, so it can be done on the day the upcoming course takes over.
 */
export function rekeyBetween(current, next) {
  const pairs = pairTasks(current, next);
  const oldGroups = groupsOf(current);
  const groups = [];
  const counterparts = new Set();
  const newGroups = groupsOf(next);
  const continued = continuedGroups(oldGroups, newGroups, pairs);
  for (const group of newGroups) {
    const counterpart = continued.get(group);
    if (!counterpart) continue;
    counterparts.add(counterpart.key);
    if (counterpart.key && group.key && counterpart.key !== group.key)
      groups.push([counterpart.key, group.key]);
  }
  return {
    tasks: pairs
      .filter((p) => p.old && p.new && p.old.key !== p.new.key)
      .map((p) => [p.old.key, p.new.key]),
    groups,
    removed: pairs.filter((p) => p.kind === "removed").map((p) => p.old.key),
    groupsGone: oldGroups
      .filter((g) => g.key && !counterparts.has(g.key))
      .map((g) => g.key),
  };
}

/**
 * The decision list with its keys moved to the upcoming course: a decision of a task that changed key follows it
 * (so does a decision about the fundamentals of a group that changed key); a decision of a task that is gone is
 * dropped; everything else stays. `rekey` is the one buildNext returns. Returns { store, moved, dropped }.
 */
export function rekeyDecisions(store, rekey) {
  const tasks = new Map(rekey.tasks);
  const groups = new Map(rekey.groups);
  const removed = new Set(rekey.removed);
  const groupsGone = new Set(rekey.groupsGone ?? []);
  const byPair = new Map();
  let moved = 0;
  let dropped = 0;
  for (const decision of store.decisions ?? []) {
    const task = String(decision.task);
    let entry = null;
    if (isFoundationKey(task)) {
      const to = groups.get(groupKeyOf(task));
      if (to) {
        entry = { ...decision, task: foundationKey(to) };
        moved++;
      } else if (groupsGone.has(groupKeyOf(task))) dropped++;
      else entry = decision;
    } else if (removed.has(task)) dropped++;
    else if (tasks.has(task)) {
      entry = { ...decision, task: tasks.get(task) };
      moved++;
    } else entry = decision;
    if (entry) byPair.set(`${entry.task}|${entry.target}`, entry);
  }
  return {
    store: { ...store, decisions: [...byPair.values()] },
    moved,
    dropped,
  };
}

/**
 * What differs between the course in force and the upcoming course, for the page that shows both:
 * { counts, current: { task, card, moves }, upcoming: { task, card, moves } }. `task` maps a task key to what the
 * heading says ("new", "reworded-upcoming", "reworded-current", "leaves"). `card` maps `<task key>|<page path>` to
 * "added" (only the upcoming course has the page), "removed" (only the course in force has it) or "moved" (both
 * have it, in different places: `moves` maps the same key to the task on the other side, or the skill group whose
 * fundamentals it is, where the page goes or where it came from). The fundamentals a skill group opens with are
 * compared like a task (their key is foundationKey), so the marks add up to the numbers of courseContentChanges in the
 * banner. The cards of a new or a leaving task are marked like any other: a page that
 * only moves to another task is "moved", not removed and added. Every change is marked, however much of the
 * course it touches: showing what differs is the point of the page, so there is no limit (a rewrite is marked
 * like any other change; MAJOR_SHARE only stops `buildNext` from patching one).
 */
export function versionMarks({ current, next }) {
  // `was` maps the key of a reworded task to its wording on the other side, for the line "Was: ..." under it
  const side = () => ({
    task: new Map(),
    card: new Map(),
    moves: new Map(),
    was: new Map(),
    audience: false,
  });
  const { pairs, counts } = planNext({ course: current, guide: next });
  const marks = {
    counts,
    current: side(),
    upcoming: side(),
  };
  // a changed audience profile is marked on its heading in both versions (the cards under it are not compared)
  const audience = Boolean(
    diffAudience(current.audience, next.audience)?.changed,
  );
  marks.current.audience = audience;
  marks.upcoming.audience = audience;
  // A place that lists pages: a task, or the fundamentals a skill group opens with. A page is listed once in a course.
  const placeOfTask = (row) =>
    row && { key: row.key, name: row.text, picks: row.task.picks };
  const placeOfBasics = (group) =>
    group?.key &&
    group.node.foundations?.length && {
      key: foundationKey(group.key),
      name: `Fundamentals of ${group.group}`,
      picks: group.node.foundations,
    };
  const pathsOf = (place) =>
    new Set(
      ((place && place.picks) || [])
        .map((pick) => pick.target?.path)
        .filter(Boolean),
    );
  const namesOf = (course) =>
    new Map(
      [
        ...rowsOf(course).map(placeOfTask),
        ...groupsOf(course).map(placeOfBasics),
      ]
        .reverse()
        .flatMap((place) =>
          [...pathsOf(place)].map((path) => [path, place.name]),
        ),
    );
  const wasAt = namesOf(current);
  const nowAt = namesOf(next);
  const mark = (side, key, path, kind, elsewhere) => {
    marks[side].card.set(`${key}|${path}`, kind);
    if (elsewhere) marks[side].moves.set(`${key}|${path}`, elsewhere);
  };
  const compare = (old, now) => {
    const before = pathsOf(old);
    const after = pathsOf(now);
    for (const path of after)
      if (!before.has(path))
        if (wasAt.has(path))
          mark("upcoming", now.key, path, "moved", wasAt.get(path));
        else mark("upcoming", now.key, path, "added");
    for (const path of before)
      if (!after.has(path))
        if (nowAt.has(path))
          mark("current", old.key, path, "moved", nowAt.get(path));
        else mark("current", old.key, path, "removed");
  };
  for (const pair of pairs) {
    if (pair.kind === "added") marks.upcoming.task.set(pair.new.key, "new");
    else if (pair.kind === "removed")
      marks.current.task.set(pair.old.key, "leaves");
    else if (pair.kind === "reworded") {
      marks.upcoming.task.set(pair.new.key, "reworded-upcoming");
      marks.current.task.set(pair.old.key, "reworded-current");
      marks.upcoming.was.set(pair.new.key, pair.old.text);
      marks.current.was.set(pair.old.key, pair.new.text);
    }
    compare(placeOfTask(pair.old), placeOfTask(pair.new));
  }
  // the fundamentals of a group are compared with those of the group it continues
  const oldGroups = groupsOf(current);
  const newGroups = groupsOf(next);
  const continued = continuedGroups(oldGroups, newGroups, pairs);
  const kept = new Set(continued.values());
  for (const group of newGroups)
    compare(placeOfBasics(continued.get(group)), placeOfBasics(group));
  for (const group of oldGroups)
    if (!kept.has(group)) compare(placeOfBasics(group), null);
  return marks;
}

/**
 * Whether the two courses differ in more than wording: a task that is new or leaves, or a card that is added, removed
 * or moves to another place. When they do not (the guide only reworded some tasks, or moved them around), the page
 * is one course with the reworded tasks marked, not two tabs with the same pages in both (docs/course-next.md).
 */
export function versionsDiffer(marks) {
  const sides = [marks.current, marks.upcoming];
  return sides.some(
    (side) =>
      side.card.size > 0 ||
      [...side.task.values()].some((kind) => !kind.startsWith("reworded")),
  );
}

/**
 * What one side of versionMarks marks, counted: `{ reworded, taskNew, taskGone, cardNew, cardGone, cardMoved }`.
 * The strip above a tab says them (a number a reader can check against the cards below).
 */
export function sideCounts(side) {
  const count = (map, wanted) =>
    [...map.values()].filter((kind) => wanted.includes(kind)).length;
  return {
    reworded: count(side.task, ["reworded-upcoming", "reworded-current"]),
    taskNew: count(side.task, ["new"]),
    taskGone: count(side.task, ["leaves"]),
    cardNew: count(side.card, ["added"]),
    cardGone: count(side.card, ["removed"]),
    cardMoved: count(side.card, ["moved"]),
  };
}

/**
 * How the end of the old skills is written, from the date the new ones count from: `until` for a sentence ("until
 * January 18, 2027") and `end` for the mark of a card ("January 18, 2027"). A guide that names only the month has no
 * last day to name: "before March 2027" for both.
 */
const endWords = (effective) =>
  isMonth(effective)
    ? { until: untilDate(effective), end: untilDate(effective) }
    : { until: untilDate(effective), end: prettyDate(dayBefore(effective)) };

/**
 * The words of the page with a previous course (docs/course-next.md), from the date the skills of the course in
 * force count from (YYYY-MM-DD, or YYYY-MM for a guide that names only the month): the labels of the two tabs, the line above each, the words of the strip of counts
 * and the text of every mark. The old course is red here: what it has and the course in force has not is gone.
 */
export function previousLabels({ effective }) {
  const day = prettyDate(effective);
  const { until, end } = endWords(effective);
  return {
    current: `Current, from ${day}`,
    previous: `Previous, ${until}`,
    currentLegend: `For exams taken from ${day}. Green is new since the previous course and yellow moved here from another place.`,
    previousLegend: `For exams taken ${until}. Red is no longer in the course, yellow moved to another place, and a reworded task keeps its old wording.`,
    added: `New from ${day}`,
    reworded: "Reworded",
    rewordedCurrent: `Reworded from ${day}`,
    rewordedSingle: `Reworded from ${day}`,
    audience: `Updated from ${day}`,
    was: "Was",
    now: "Now",
    singleLegend: `Tasks marked “Reworded from ${day}” use new wording from that day, with the old wording under them. The modules and documentation pages are the same as before.`,
    leaves: `Left ${day}`,
    cardAdded: `New from ${day}`,
    cardRemoved: `${until[0].toUpperCase()}${until.slice(1)}`,
    movedOut: "Moved to",
    movedIn: "Moved here from",
    // the words after the number in the strip: "3 tasks reworded", "20 tasks gone"
    words: {
      reworded: "reworded",
      taskNew: "new",
      taskGone: "gone",
      cardNew: "new",
      cardGone: "gone",
      cardMoved: "moved",
    },
  };
}

/**
 * The words of the page with two tabs while the change is upcoming, from the date the new skills count from
 * (YYYY-MM-DD, or YYYY-MM). The course in force is not red: it is the course the exam measures until the day, so what leaves
 * is "ending", in grey; red is for the previous course after the change has taken effect.
 */
export function versionLabels({ effective }) {
  const day = prettyDate(effective);
  const { until, end } = endWords(effective);
  return {
    current: `Current, ${until}`,
    upcoming: `Upcoming, from ${day}`,
    currentLegend: `For exams taken ${until}. Grey ends ${isMonth(effective) ? end : `on ${end}`}, yellow moves to another place, and a reworded task keeps its old wording here.`,
    upcomingLegend: `For exams taken from ${day}. Green is new, and yellow moves here from another place.`,
    added: `New from ${day}`,
    reworded: "Reworded",
    rewordedCurrent: `Reworded from ${day}`,
    rewordedSingle: `Reworded from ${day}`,
    audience: `Updated from ${day}`,
    was: "Was",
    now: "Now",
    singleLegend: `Tasks marked “Reworded from ${day}” use new wording from that day, with the old wording under them. The modules and documentation pages are the same as before.`,
    leaves: `Ends ${end}`,
    cardAdded: `New from ${day}`,
    cardRemoved: `Ends ${end}`,
    movedOut: "Moves to",
    movedIn: "Moves here from",
    words: {
      reworded: "reworded",
      taskNew: "new",
      taskGone: "ending",
      cardNew: "new",
      cardGone: "ending",
      cardMoved: "moving",
    },
  };
}
