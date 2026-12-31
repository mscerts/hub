/**
 * The approval gates (docs/course-gates.md): what happens to a judged candidate. Each is accepted into the course
 * by the gates, rejected, or queued for the maintainer, and what the maintainer decides is remembered and never
 * asked twice. Pure: no I/O, no network (the freshness of a page and its age are injected). The command line is
 * scripts/course-gates.mjs.
 *
 * Input: the judged files of an exam (course-judge.mjs merge). Output: a decision per candidate, and the queue.
 *
 *   accept   a pick the gates take on their own: the judge picked it and its quote is in the evidence, whatever
 *            the source (P1 to P5) and the class (maintainer, 2026-10-21: everything the judge includes is in the
 *            course by default). A pick the judge is not sure of (low confidence) or flagged as out of scope
 *            (other-role, other-sub-product, licensing-tier) is accepted too, with a `review` list on the decision:
 *            the builder marks it on the review copy of the course page, with the judge's reason, for the
 *            maintainer to look at there. What else could be said against a pick (a level, a preview, a weak quote,
 *            another sub-product than the anchor, an old page) is kept in the decision's `warnings`. Hands-on
 *            pages the judge picked are accepted the same way (the builder sends them to the lab page)
 *   reject   remembered before, in an excluded sub-product, not a current Learn page, a page no course shows
 *            (classic material, a FAQ page, a page for one country), a hands-on page the judge did not pick, or
 *            rejected by the judge
 *   queue    everything else (a quote that is not in the evidence, a reject the judge is not sure of), with the
 *            reasons, for the maintainer
 *
 * The maintainer's decisions live in src/data_files/course-decisions/<CODE>.json (committed, like the course file);
 * they are applied before anything else, so a decided candidate never comes back to the queue. An accept stands
 * even when the candidate generator does not propose the page (a page the maintainer added by hand, or one the
 * generator stopped offering): gateJudged lists those in `manual`, and the builder turns them into picks. An accept
 * with `pinned: true` is where the page is shown, whatever the builder's page rules would choose.
 */

import { docFamily } from "./course-candidates.mjs";
import {
  CLASSES,
  RELATIONS,
  coversTask,
  isLearnKind,
  kindOfPath,
} from "./course-format.mjs";
import { FOUNDATION_CLASS, isFoundationKey } from "./course-foundations.mjs";
import { handsOnReason } from "./course-handson.mjs";
import { notShown } from "./course-not-shown.mjs";
import { takenIn } from "./course-official.mjs";

export const GATES_SCHEMA_VERSION = 1;

/** The reason stored for an accept the maintainer gave no note to: not a reason a course page can show. */
export const ACCEPTED_BY_MAINTAINER = "accepted by the maintainer";

export const GATE_DEFAULTS = Object.freeze({
  // a core pick's quote that carries less than this share of the task's distinctive words is a warning: a quote
  // that says nothing of the task is weak evidence for it
  coreQuoteCoverage: 0.5,
  // a page not modified for longer than this is a warning (24 months)
  maxAgeDays: 730,
  // a pick is accepted although it carries warnings (a level or preview flag, a weak quote, another sub-product
  // than the anchor, old); false queues it too
  acceptWithWarnings: true,
  // true queues a pick the judge is not sure of or flagged as out of scope for the maintainer (the review sheets of
  // 2026-10-21); false accepts it with a `review` list, to be looked at on the review copy of the course page
  queueUnsure: false,
});

// the flags that say a candidate is out of scope: a rejection with one is worth remembering
const OUT_OF_SCOPE_FLAGS = [
  "other-role",
  "other-sub-product",
  "licensing-tier",
];

/**
 * The classes an accept can have under a task (core, supporting) or under a skill group's fundamentals
 * (`foundation`, the pseudo-task key `<group>/@foundations`).
 */
const classesFor = (taskKey) =>
  isFoundationKey(taskKey) ? [FOUNDATION_CLASS] : CLASSES;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value) =>
  typeof value === "string" &&
  ISO_DAY.test(value) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const present = (value) => typeof value === "string" && value.trim() !== "";
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const pairKey = (task, path) => `${task}|${path}`;

// ---------------------------------------------------------------------------
// The maintainer's decisions
// ---------------------------------------------------------------------------

export const emptyDecisions = (code) => ({
  schemaVersion: GATES_SCHEMA_VERSION,
  code,
  decisions: [],
  excludedFamilies: [],
});

/**
 * Check a decisions file. A decision is { task, target, decision: accept | reject, class + relation for an accept,
 * reason, by: "maintainer", at }; an excluded family is { family, reason, at }. An accept may also carry
 * `pinned: true` (the page is shown under this task; one pinned accept per page) and `title` (the card title of a
 * page the generator does not propose, when learnsync's module catalog cannot supply it: a documentation page).
 * `leftOut` (optional) lists the modules of Microsoft's own course that the course does without: { target, reason, at }.
 * Returns a list of problems.
 */
export function validateDecisions(store, code = null) {
  const errors = [];
  if (!store || typeof store !== "object")
    return ["the decisions file is not a JSON object"];
  if (store.schemaVersion !== GATES_SCHEMA_VERSION)
    errors.push(`schemaVersion must be ${GATES_SCHEMA_VERSION}`);
  if (code && store.code !== code)
    errors.push(`code is "${store.code}", expected "${code}"`);
  if (!Array.isArray(store.decisions)) errors.push("decisions must be a list");
  if (!Array.isArray(store.excludedFamilies))
    errors.push("excludedFamilies must be a list");
  const seen = new Set();
  const pinnedAt = new Map();
  for (const d of Array.isArray(store.decisions) ? store.decisions : []) {
    const label = `${d?.task} | ${d?.target}`;
    if (!present(d?.task) || !present(d?.target)) {
      errors.push(`a decision needs a task and a target: ${JSON.stringify(d)}`);
      continue;
    }
    if (seen.has(pairKey(d.task, d.target)))
      errors.push(`${label}: decided twice`);
    seen.add(pairKey(d.task, d.target));
    if (!["accept", "reject"].includes(d.decision))
      errors.push(`${label}: decision must be accept or reject`);
    if (d.decision === "accept") {
      if (!classesFor(d.task).includes(d.class))
        errors.push(
          `${label}: an accept needs a class (${classesFor(d.task).join(", ")})`,
        );
      if (d.class === "supporting" && !Object.hasOwn(RELATIONS, d.relation))
        errors.push(
          `${label}: a supporting accept needs a relation (${Object.keys(RELATIONS).join(", ")})`,
        );
      if (d.class !== "supporting" && d.relation !== undefined)
        errors.push(`${label}: only a supporting accept has a relation`);
      if (d.pinned !== undefined && d.pinned !== true)
        errors.push(`${label}: pinned is true or left out`);
      if (d.pinned === true) {
        if (pinnedAt.has(d.target))
          errors.push(
            `${label}: the page is already pinned under ${pinnedAt.get(d.target)} (a page is shown once)`,
          );
        else pinnedAt.set(d.target, d.task);
      }
      if (d.title !== undefined && !present(d.title))
        errors.push(`${label}: title must be a non-empty text when given`);
    } else if (d.class !== undefined || d.relation !== undefined)
      errors.push(`${label}: only an accept has a class or a relation`);
    else if (d.pinned !== undefined || d.title !== undefined)
      errors.push(`${label}: only an accept is pinned or has a title`);
    if (!present(d.reason)) errors.push(`${label}: reason is required`);
    if (d.by !== "maintainer") errors.push(`${label}: by must be "maintainer"`);
    if (!isDay(d.at)) errors.push(`${label}: at must be a YYYY-MM-DD day`);
  }
  const families = new Set();
  for (const f of Array.isArray(store.excludedFamilies)
    ? store.excludedFamilies
    : []) {
    if (!present(f?.family) || !f.family.startsWith("/"))
      errors.push(
        `an excluded family needs a path like /entra/id-governance: ${JSON.stringify(f)}`,
      );
    else if (families.has(f.family)) errors.push(`${f.family}: excluded twice`);
    families.add(f?.family);
    if (!present(f?.reason)) errors.push(`${f?.family}: reason is required`);
    if (!isDay(f?.at)) errors.push(`${f?.family}: at must be a YYYY-MM-DD day`);
  }
  if (store.leftOut !== undefined && !Array.isArray(store.leftOut))
    errors.push("leftOut must be a list when given");
  const left = new Set();
  for (const m of Array.isArray(store.leftOut) ? store.leftOut : []) {
    if (kindOfPath(String(m?.target)) !== "module") {
      errors.push(
        `a module left out needs a target like /training/modules/intro-to-git: ${JSON.stringify(m)}`,
      );
      continue;
    }
    if (left.has(m.target)) errors.push(`${m.target}: left out twice`);
    left.add(m.target);
    const shown = (store.decisions ?? []).find(
      (d) => d?.target === m.target && d.decision === "accept",
    );
    if (shown)
      errors.push(`${m.target}: left out, but accepted for ${shown.task}`);
    if (!present(m.reason)) errors.push(`${m.target}: reason is required`);
    if (!isDay(m.at)) errors.push(`${m.target}: at must be a YYYY-MM-DD day`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Gating
// ---------------------------------------------------------------------------

/** The Learn address of a target, for a person to open. */
export const learnUrl = (path) => `https://learn.microsoft.com${path}`;

const daysBetween = (from, to) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );

/**
 * The gates for one judged candidate. `task` is { key, text, group }; `item` is an entry of a judged file.
 * `ctx` is { decisions, today, isCurrent, ageOf, options }. Returns
 *   { decision: "accept" | "reject" | "queue", class?, relation?, by, via, reasons: [text], remember? }
 * `via` says what decided: "remembered" (a maintainer decision), "excluded" (an excluded sub-product),
 * "current" (not a current page), "judge" (the judge rejected it), "gates" (the rules below).
 */
export function gateItem(task, item, ctx) {
  const { decisions, ageOf } = ctx;
  // Learn's validator knows nothing of a page of another site: the search or the lookup that found it has read it
  const isCurrent = isLearnKind(item.target.kind) ? ctx.isCurrent : undefined;
  const options = { ...GATE_DEFAULTS, ...(ctx.options ?? {}) };
  const path = item.target.path;
  const flags = item.flags ?? [];

  const remembered = decisions?.byPair.get(pairKey(task.key, path));
  if (remembered) {
    if (remembered.decision === "reject")
      return {
        decision: "reject",
        by: "maintainer",
        via: "remembered",
        reasons: [`rejected by the maintainer: ${remembered.reason}`],
        reason: remembered.reason,
        at: remembered.at,
      };
    const current = isCurrent?.(path, item.target.kind);
    if (current && current.ok === false)
      return {
        decision: "reject",
        by: "gates",
        via: "current",
        reasons: [
          `not a current Learn page${current.reason ? ` (${current.reason})` : ""}`,
        ],
      };
    return {
      decision: "accept",
      class: remembered.class,
      ...(remembered.relation ? { relation: remembered.relation } : {}),
      by: "maintainer",
      via: "remembered",
      reasons: [`accepted by the maintainer: ${remembered.reason}`],
      reason: remembered.reason,
      at: remembered.at,
      ...(remembered.pinned ? { pinned: true } : {}),
    };
  }

  if (item.target.kind === "docs") {
    const family = docFamily(path);
    const excluded = decisions?.families.get(family);
    if (excluded)
      return {
        decision: "reject",
        by: "gates",
        via: "excluded",
        reasons: [
          `in ${family}, which the maintainer excluded: ${excluded.reason}`,
        ],
      };
  }

  const current = isCurrent?.(path, item.target.kind);
  if (current && current.ok === false)
    return {
      decision: "reject",
      by: "gates",
      via: "current",
      reasons: [
        `not a current Learn page${current.reason ? ` (${current.reason})` : ""}`,
      ],
    };

  const j = item.judge;

  // Classic material, FAQ pages and pages for one country (course-not-shown.mjs): rejected, nobody is asked.
  const unwanted = notShown({
    kind: item.target.kind,
    title: item.title,
    path,
  });
  if (unwanted)
    return {
      decision: "reject",
      by: "gates",
      via: unwanted.reason,
      reasons: [`${unwanted.what}: a course leaves it out`],
    };

  // A pick is the class the judge gave.
  const proposal = {
    class: j.verdict,
    ...(j.relation ? { relation: j.relation } : {}),
  };

  // Hands-on material (an exercise, a guided project, a tutorial, a quickstart) is not in the course: the lab page
  // collects it (course-handson.mjs). There is nothing to decide for the course, so the maintainer is not asked:
  // a page the judge picked is accepted (the builder sends it to the lab page), one it rejected is rejected.
  const handsOn = handsOnReason({
    kind: item.target.kind,
    path,
    title: item.title,
    moduleTitle: item.module?.title,
  });
  if (handsOn) {
    if (j.verdict === "reject" || j.quoteVerified === false)
      return {
        decision: "reject",
        by: "gates",
        via: "hands-on",
        reasons: [
          j.verdict === "reject"
            ? `hands-on (${handsOn}): it goes on the lab page, and the judge did not pick it`
            : `hands-on (${handsOn}): its quote is not in the evidence`,
        ],
      };
    const notes = [];
    if (j.confidence === "low")
      notes.push("the judge is not sure (low confidence)");
    if (flags.length) notes.push(`flagged: ${flags.join(", ")}`);
    return {
      decision: "accept",
      class: proposal.class,
      ...(proposal.relation ? { relation: proposal.relation } : {}),
      by: "gates",
      via: "hands-on",
      reasons: [
        `${item.source}, hands-on (${handsOn}): the judge picked it; it goes on the lab page, so nobody is asked`,
      ],
      ...(notes.length ? { warnings: notes } : {}),
    };
  }

  if (j.verdict === "reject") {
    // A judge that is not sure does not get to dismiss a page: the maintainer is the final judge of what it
    // cannot place. Only a reject with high or medium confidence is final.
    if (j.confidence === "low")
      return {
        decision: "queue",
        by: "maintainer",
        via: "gates",
        reasons: [
          `the judge rejected it but is not sure (low confidence): ${j.why}`,
        ],
      };
    return {
      decision: "reject",
      by: "gates",
      via: "judge",
      reasons: [`rejected by the judge: ${j.why}`],
      reason: j.why,
      remember: flags.some((f) => OUT_OF_SCOPE_FLAGS.includes(f)),
    };
  }

  // A pick is accepted when the judge picked it and its quote is in the evidence, whatever its source (P1 to P5)
  // and class. The only BLOCKER is a quote that is not in the evidence. A pick the judge is not sure of (low
  // confidence) or flagged out of scope (other-role, other-sub-product, licensing-tier) carries a `review` list: the
  // builder marks it on the review copy of the course page, where the maintainer looks at it with its reason
  // (`queueUnsure: true` makes them blockers again, as in the review sheets). Everything else that speaks against a
  // pick is a WARNING: an accepted pick keeps it in `warnings`, and `acceptWithWarnings: false` makes them queue too.
  // (There is no skeptic any more, removed 2026-10-21: on a marked sample it refuted 18 pages, 13 of which the
  // maintainer kept, and its narrowed prompt caught none of the 6 pages the maintainer dropped; see course-judging.md.)
  const blockers = [];
  const warnings = [];
  const review = [];
  if (j.quoteVerified === false)
    blockers.push("the quote is not in the evidence");
  (options.queueUnsure ? blockers : review).push(
    ...(j.confidence === "low"
      ? ["the judge is not sure (low confidence)"]
      : []),
  );
  const outOfScope = flags.filter((f) => OUT_OF_SCOPE_FLAGS.includes(f));
  if (outOfScope.length)
    (options.queueUnsure ? blockers : review).push(
      `flagged: ${outOfScope.join(", ")}`,
    );
  const otherFlags = flags.filter((f) => !OUT_OF_SCOPE_FLAGS.includes(f));
  if (otherFlags.length) warnings.push(`flagged: ${otherFlags.join(", ")}`);
  if (
    j.quoteVerified !== false &&
    j.verdict === "core" &&
    (j.quoteTermCoverage ?? 0) < options.coreQuoteCoverage
  )
    warnings.push(
      `the quote carries ${Math.round((j.quoteTermCoverage ?? 0) * 100)}% of the task's words`,
    );
  const s = item.signals ?? {};
  if (s.foreignFamily || s.siblingSection || s.anchored === false)
    warnings.push(
      "another sub-product than the task's anchor" +
        (s.foreignFamily
          ? " (a family the exam's course does not list)"
          : s.siblingSection
            ? " (a section the exam's course does not list)"
            : ""),
    );
  const age = ageOf?.(item.target);
  if (typeof age === "number" && age > options.maxAgeDays)
    warnings.push(`not modified for ${Math.round(age / 30)} months`);

  // every reason is listed for the maintainer: the blockers, and the warnings too
  if (blockers.length || (!options.acceptWithWarnings && warnings.length))
    return {
      decision: "queue",
      class: proposal.class,
      ...(proposal.relation ? { relation: proposal.relation } : {}),
      by: "maintainer",
      via: "gates",
      reasons: [...blockers, ...warnings],
    };
  return {
    decision: "accept",
    class: proposal.class,
    ...(proposal.relation ? { relation: proposal.relation } : {}),
    by: "gates",
    via: "gates",
    reasons: [
      `${item.source}, the judge picked it` +
        (item.source === "P3" && warnings.length === 0
          ? ", same sub-product"
          : ""),
    ],
    ...(warnings.length ? { warnings } : {}),
    ...(review.length ? { review } : {}),
  };
}

/**
 * Index a decisions file for the gates: by (task, target) and by excluded family.
 */
export function indexDecisions(store) {
  return {
    byPair: new Map(
      (store?.decisions ?? []).map((d) => [pairKey(d.task, d.target), d]),
    ),
    families: new Map(
      (store?.excludedFamilies ?? []).map((f) => [f.family, f]),
    ),
  };
}

/**
 * The maintainer's accepts that no judged candidate answers: a page added by hand, or one the generator stopped
 * proposing for that task. They stand (a decision is remembered), so they are listed for the builder, which turns
 * them into picks. `candidates` is the Set of "<task>|<path>" of the judged candidates. Returns
 * { manual: [{ task, target: { kind, path }, class, relation?, reason, at, pinned?, title? }], notCurrent }:
 * a page that is no longer a current Learn page (`isCurrent`) is left out and counted.
 */
export function manualAccepts(store, candidates, { isCurrent } = {}) {
  const manual = [];
  let notCurrent = 0;
  for (const d of store?.decisions ?? []) {
    if (d.decision !== "accept" || candidates.has(pairKey(d.task, d.target)))
      continue;
    const kind = kindOfPath(d.target);
    const current = isLearnKind(kind) ? isCurrent?.(d.target, kind) : undefined;
    if (current && current.ok === false) {
      notCurrent++;
      continue;
    }
    manual.push({
      task: d.task,
      target: { kind, path: d.target },
      class: d.class,
      ...(d.relation ? { relation: d.relation } : {}),
      reason: d.reason,
      at: d.at,
      ...(d.pinned ? { pinned: true } : {}),
      ...(d.title ? { title: d.title } : {}),
    });
  }
  manual.sort(
    (a, b) => byText(a.task, b.task) || byText(a.target.path, b.target.path),
  );
  return { manual, notCurrent };
}

/**
 * Gate every candidate of the judged files of an exam. Returns { items, manual, stats }; an item is
 * { task: { key, text, group }, target, title, source, via?, signals, flags, judge, gate }
 * with `gate` the result of gateItem; `manual` is manualAccepts (the maintainer's accepts without a candidate).
 * `today` is a YYYY-MM-DD day.
 */
export function gateJudged(judgedFiles, ctx) {
  const decisions = ctx.decisions ? indexDecisions(ctx.decisions) : null;
  const items = [];
  for (const file of judgedFiles)
    for (const task of file.tasks)
      for (const item of task.items) {
        const info = {
          key: task.key,
          text: task.text,
          group: file.group.title,
        };
        items.push({
          task: info,
          target: item.target,
          title: item.title,
          source: item.source,
          ...(item.via ? { via: item.via } : {}),
          ...(item.module ? { module: item.module } : {}),
          ...(item.unitSig ? { unitSig: item.unitSig } : {}),
          ...(item.coverage !== undefined ? { coverage: item.coverage } : {}),
          signals: item.signals ?? {},
          flags: item.flags ?? [],
          judge: item.judge,
          gate: gateItem(info, item, { ...ctx, decisions }),
        });
      }
  items.sort(
    (a, b) =>
      byText(a.task.key, b.task.key) || byText(a.target.path, b.target.path),
  );
  const { manual, notCurrent } = manualAccepts(
    ctx.decisions,
    new Set(items.map((i) => pairKey(i.task.key, i.target.path))),
    { isCurrent: ctx.isCurrent },
  );
  return {
    items,
    manual,
    stats: {
      ...gateStats(items),
      // the maintainer's accepts that no candidate answers: the builder adds them as picks
      acceptedWithoutCandidate: manual.length,
      acceptedWithoutCandidateNotCurrent: notCurrent,
    },
  };
}

export function gateStats(items) {
  const count = (fn) => items.filter(fn).length;
  const queued = items.filter((i) => i.gate.decision === "queue");
  const reasons = {};
  for (const i of queued)
    for (const r of i.gate.reasons) {
      const key = r.split(":")[0].replace(/\b\d+%?(?=\s)/g, "N");
      reasons[key] = (reasons[key] ?? 0) + 1;
    }
  // what an accepted pick carries although it was accepted (flagged, a weak quote, another sub-product, old)
  const warned = items.filter(
    (i) => i.gate.decision === "accept" && i.gate.warnings?.length,
  );
  const warnings = {};
  for (const i of warned)
    for (const w of i.gate.warnings) {
      const key = w
        .split(":")[0]
        .replace(/\s*\(.*$/, "")
        .replace(/\b\d+%?(?=\s)/g, "N");
      warnings[key] = (warnings[key] ?? 0) + 1;
    }
  // accepted picks that are marked for the maintainer on the review copy of the course page
  const forReview = items.filter(
    (i) => i.gate.decision === "accept" && i.gate.review?.length,
  );
  return {
    candidates: items.length,
    accepted: count((i) => i.gate.decision === "accept"),
    acceptedForReview: forReview.length,
    acceptedCore: count(
      (i) => i.gate.decision === "accept" && i.gate.class === "core",
    ),
    acceptedSupporting: count(
      (i) => i.gate.decision === "accept" && i.gate.class === "supporting",
    ),
    acceptedWithWarnings: warned.length,
    acceptedWarnings: Object.fromEntries(
      Object.entries(warnings).sort(
        (a, b) => b[1] - a[1] || byText(a[0], b[0]),
      ),
    ),
    acceptedByMaintainer: count(
      (i) => i.gate.decision === "accept" && i.gate.by === "maintainer",
    ),
    rejected: count((i) => i.gate.decision === "reject"),
    rejectedRemembered: count(
      (i) => i.gate.via === "remembered" && i.gate.decision === "reject",
    ),
    rejectedExcluded: count((i) => i.gate.via === "excluded"),
    rejectedNotCurrent: count((i) => i.gate.via === "current"),
    rejectedByJudge: count((i) => i.gate.via === "judge"),
    queued: queued.length,
    // pages the judge rejected without being sure: the maintainer decides them
    queuedJudgeRejects: queued.filter((i) => i.judge.verdict === "reject")
      .length,
    queueReasons: Object.fromEntries(
      Object.entries(reasons).sort((a, b) => b[1] - a[1] || byText(a[0], b[0])),
    ),
  };
}

// ---------------------------------------------------------------------------
// The queue and the maintainer's answers
// ---------------------------------------------------------------------------

/**
 * The queue file: the candidates that wait for the maintainer, with what they need to decide. The maintainer
 * edits the file by hand: `decision` ("accept" or "reject"), and optionally `class` and `relation` (to accept as
 * another class than proposed), `excludeFamily: true` (with a reject of a documentation page: every page of that
 * family is rejected from now on) and `note` (the reason; for a reject it is what is remembered).
 */
export function buildQueue(code, gated, { builtAt }) {
  const queued = gated.items.filter((i) => i.gate.decision === "queue");
  return {
    schemaVersion: GATES_SCHEMA_VERSION,
    kind: "queue",
    code,
    builtAt,
    items: queued.map((i, n) => ({
      id: `q${String(n + 1).padStart(3, "0")}`,
      task: i.task.key,
      taskText: i.task.text,
      group: i.task.group,
      target: i.target,
      title: i.title,
      source: i.source,
      ...(i.via ? { via: i.via } : {}),
      url: learnUrl(i.target.path),
      // a page the judge rejected without being sure has no proposed class: the maintainer gives one to accept it
      proposal: i.gate.class
        ? {
            class: i.gate.class,
            ...(i.gate.relation ? { relation: i.gate.relation } : {}),
          }
        : { verdict: "reject" },
      reasons: i.gate.reasons,
      judge: {
        verdict: i.judge.verdict,
        why: i.judge.why,
        ...(i.judge.quote ? { quote: i.judge.quote } : {}),
        confidence: i.judge.confidence,
        flags: i.judge.flags ?? [],
      },
      decision: null,
      class: null,
      relation: null,
      excludeFamily: false,
      note: "",
    })),
  };
}

/**
 * Apply the maintainer's answers of a queue file to the decisions file. Items without a `decision` stay
 * pending. Returns { store, applied, pending, problems }; a queue with a problem applies nothing.
 * An item already decided is a problem unless `replace` is set.
 */
export function applyAnswers(store, queue, { today, replace = false }) {
  const problems = [];
  if (!queue || queue.kind !== "queue" || !Array.isArray(queue.items))
    return { store, applied: [], pending: 0, problems: ["not a queue file"] };
  if (queue.code !== store.code)
    problems.push(
      `the queue is for ${queue.code}, the decisions are ${store.code}`,
    );
  const decisions = new Map(
    store.decisions.map((d) => [pairKey(d.task, d.target), d]),
  );
  const families = new Map(store.excludedFamilies.map((f) => [f.family, f]));
  const applied = [];
  let pending = 0;
  for (const q of queue.items) {
    if (q.decision === null || q.decision === undefined || q.decision === "") {
      pending++;
      continue;
    }
    const label = `${q.id} (${q.task} | ${q.target?.path})`;
    if (!["accept", "reject"].includes(q.decision)) {
      problems.push(`${label}: decision must be "accept" or "reject"`);
      continue;
    }
    const key = pairKey(q.task, q.target.path);
    if (decisions.has(key) && !replace) {
      problems.push(`${label}: already decided (use --replace to change it)`);
      continue;
    }
    const entry = { task: q.task, target: q.target.path, decision: q.decision };
    if (q.decision === "accept") {
      const overruled = q.proposal?.verdict === "reject";
      entry.class = q.class || q.proposal?.class;
      if (!classesFor(q.task).includes(entry.class)) {
        problems.push(
          `${label}: class must be ${classesFor(q.task).join(" or ")}${overruled ? " (the judge rejected this page, so no class is proposed: give one)" : ""}`,
        );
        continue;
      }
      if (overruled && !present(q.note)) {
        problems.push(
          `${label}: the judge rejected this page; say in note why you accept it (it becomes the pick's reason)`,
        );
        continue;
      }
      if (entry.class === "supporting") {
        entry.relation =
          q.relation ||
          (q.proposal.class === "supporting" ? q.proposal.relation : undefined);
        if (!Object.hasOwn(RELATIONS, entry.relation)) {
          problems.push(
            `${label}: a supporting accept needs a relation (${Object.keys(RELATIONS).join(", ")})`,
          );
          continue;
        }
      } else if (q.relation) {
        problems.push(`${label}: a core accept has no relation`);
        continue;
      }
      if (q.excludeFamily) {
        problems.push(`${label}: excludeFamily goes with a reject`);
        continue;
      }
      entry.reason = present(q.note) ? q.note.trim() : ACCEPTED_BY_MAINTAINER;
    } else {
      entry.reason = present(q.note)
        ? q.note.trim()
        : "rejected by the maintainer";
      if (q.excludeFamily) {
        if (q.target.kind !== "docs") {
          problems.push(
            `${label}: only a documentation page can exclude a family`,
          );
          continue;
        }
        const family = docFamily(q.target.path);
        if (!families.has(family))
          families.set(family, { family, reason: entry.reason, at: today });
      }
    }
    entry.by = "maintainer";
    entry.at = today;
    decisions.set(key, entry);
    applied.push(entry);
  }
  if (problems.length) return { store, applied: [], pending, problems };
  const accepted = applied.filter((d) => d.decision === "accept");
  return {
    store: {
      ...takenIn(store, new Set(accepted.map((d) => d.target))),
      decisions: [...decisions.values()].sort(
        (a, b) => byText(a.task, b.task) || byText(a.target, b.target),
      ),
      excludedFamilies: [...families.values()].sort((a, b) =>
        byText(a.family, b.family),
      ),
    },
    applied,
    pending,
    problems,
  };
}

/**
 * The numbers of a "--drop 3,8,10-12" list as a sorted list of whole numbers; `max` is the highest number on the
 * review page. Throws on anything else.
 */
export function parseNumbers(text, max) {
  const numbers = new Set();
  for (const part of String(text).split(",")) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!range)
      throw new Error(`"${part.trim()}" is not a number or a range like 4-9`);
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    if (from < 1 || to > max || from > to)
      throw new Error(
        `${part.trim()} is not on the page (the numbers go from 1 to ${max})`,
      );
    for (let n = from; n <= to; n++) numbers.add(n);
  }
  return [...numbers].sort((a, b) => a - b);
}

/**
 * The maintainer's answers on the review copy of a course page, as a queue file that applyAnswers takes: the
 * numbers in `drop` are rejected, every other marked pick is kept (accepted with the class and relation it has in
 * the course). `numbered` is numberReview(course, review).
 */
export function answersFromReview(code, numbered, drop, { note = "" } = {}) {
  const dropped = new Set(drop);
  return {
    schemaVersion: GATES_SCHEMA_VERSION,
    kind: "queue",
    code,
    items: numbered.map((m) => ({
      id: `r${String(m.n).padStart(3, "0")}`,
      task: m.task,
      target: { kind: m.kind, path: m.path },
      proposal: {
        class: m.class,
        ...(m.relation ? { relation: m.relation } : {}),
      },
      decision: dropped.has(m.n) ? "reject" : "accept",
      class: null,
      relation: null,
      excludeFamily: false,
      note: dropped.has(m.n)
        ? note || "dropped on the review copy of the course page"
        : "",
    })),
  };
}

/** Count how many numbered review picks carry an out-of-scope flag (other-role, other-sub-product, licensing-tier). */
export function countOutOfScopeReviewMarks(numbered) {
  let count = 0;
  for (const m of numbered ?? []) {
    const hasFlag = (m.flags ?? []).some((f) => OUT_OF_SCOPE_FLAGS.includes(f));
    const hasReason = (m.reasons ?? []).some((r) =>
      OUT_OF_SCOPE_FLAGS.some((f) => r.includes(f)),
    );
    if (hasFlag || hasReason) count++;
  }
  return count;
}

/**
 * Build a queue file that rejects one or more target paths across EVERY task where the gated file accepted or
 * queued them (so dropping an unsuitable page cannot bounce back onto a sibling task at the next build).
 * Already-rejected pairs in `existing` are skipped unless `replace` is true.
 */
export function answersForTargetDrop(
  code,
  gated,
  targets,
  { note = "", existing = null, replace = false } = {},
) {
  const wanted = new Set(Array.isArray(targets) ? targets : [targets]);
  const existingMap = new Map(
    (existing?.decisions ?? []).map((d) => [pairKey(d.task, d.target), d]),
  );
  const items = [];
  const seen = new Set();
  let skippedExisting = 0;
  for (const item of gated?.items ?? []) {
    const path = item.target?.path;
    if (!wanted.has(path)) continue;
    if (!["accept", "queue"].includes(item.gate?.decision)) continue;
    const key = pairKey(item.task.key, path);
    if (seen.has(key)) continue;
    seen.add(key);
    const prev = existingMap.get(key);
    if (prev && prev.decision === "reject" && !replace) {
      skippedExisting++;
      continue;
    }
    items.push({
      id: `d${String(items.length + 1).padStart(3, "0")}`,
      task: item.task.key,
      target: { kind: item.target.kind, path },
      proposal: { verdict: "reject" },
      decision: "reject",
      class: null,
      relation: null,
      excludeFamily: false,
      note: present(note)
        ? note.trim()
        : "rejected across all tasks by the maintainer",
    });
  }
  return {
    queue: {
      schemaVersion: GATES_SCHEMA_VERSION,
      kind: "queue",
      code,
      items,
    },
    matchedTasks: items.length,
    skippedExisting,
  };
}

/**
 * Render a compact, domain-grouped Markdown audit sheet of every accepted non-hands-on pick and every queued item
 * in a gated file, enriched with optional built-course placement (`SHOWN` vs `dedup->...`), bare/heavy task
 * warnings, and batch evidence snippets (`evidenceByPair`: Map<"<task>|<path>", evidence[]>).
 */
export function formatAuditSheet({
  code,
  gated,
  course = null,
  evidenceByPair = null,
  heavyTaskThreshold = 20,
}) {
  const targetTasks = new Map();
  const byTaskAcc = new Map();
  const byTaskQ = new Map();
  let totalAcc = 0;
  let totalQ = 0;
  for (const item of gated?.items ?? []) {
    if (item.gate?.decision === "accept" && item.gate.via !== "hands-on") {
      totalAcc++;
      const p = item.target.path;
      if (!targetTasks.has(p)) targetTasks.set(p, []);
      targetTasks.get(p).push(item.task.key);
      const list = byTaskAcc.get(item.task.key) ?? [];
      list.push(item);
      byTaskAcc.set(item.task.key, list);
    } else if (item.gate?.decision === "queue") {
      totalQ++;
      const list = byTaskQ.get(item.task.key) ?? [];
      list.push(item);
      byTaskQ.set(item.task.key, list);
    }
  }

  const shownAt = new Map();
  const bareTasks = [];
  const looseTasks = [];
  const heavyTasks = [];
  const sections = [];
  if (course?.domains?.length) {
    for (const dom of course.domains) {
      const domEntry = { title: dom.title, groups: [] };
      for (const grp of dom.groups ?? []) {
        const groupKey = grp.tasks?.[0]?.key
          ? grp.tasks[0].key.split("/").slice(0, 2).join("/")
          : grp.title;
        const fKey = `${groupKey}/@foundations`;
        for (const f of grp.foundations ?? []) shownAt.set(f.target.path, fKey);
        const tasks = [
          { key: fKey, text: "@foundations (Fundamentals)" },
          ...(grp.tasks ?? []).map((t) => ({ key: t.key, text: t.text })),
        ];
        for (const t of grp.tasks ?? []) {
          for (const p of t.picks ?? []) shownAt.set(p.target.path, t.key);
          const count = (t.picks ?? []).length;
          const hasOverlap =
            (t.overlaps ?? []).length > 0 || (t.docOverlaps ?? []).length > 0;
          const row = { group: grp.title, text: t.text, key: t.key };
          if (!hasOverlap && !coversTask(t.picks))
            (count === 0 ? bareTasks : looseTasks).push(row);
          if (count > heavyTaskThreshold) heavyTasks.push({ ...row, count });
        }
        domEntry.groups.push({ title: grp.title, groupKey, tasks });
      }
      sections.push(domEntry);
    }
  } else {
    const groups = new Map();
    for (const item of gated?.items ?? []) {
      if (
        !(item.gate?.decision === "accept" && item.gate.via !== "hands-on") &&
        item.gate?.decision !== "queue"
      )
        continue;
      const gKey = item.task.key.split("/").slice(0, 2).join("/");
      if (!groups.has(gKey))
        groups.set(gKey, {
          title: item.task.group || gKey,
          groupKey: gKey,
          tasks: new Map(),
        });
      groups.get(gKey).tasks.set(item.task.key, item.task.text);
    }
    sections.push({
      title: code,
      groups: [...groups.values()].map((g) => ({
        title: g.title,
        groupKey: g.groupKey,
        tasks: [...g.tasks.entries()]
          .sort((a, b) => byText(a[0], b[0]))
          .map(([key, text]) => ({ key, text })),
      })),
    });
  }

  const lines = [
    `# ${code} Course Audit Sheet`,
    "",
    `- Accepted non-hands-on pairs: **${totalAcc}** (${targetTasks.size} unique targets)`,
    `- Unresolved queue items: **${totalQ}**`,
  ];
  if (course) {
    lines.push(
      `- Bare tasks (0 picks, 0 overlaps): **${bareTasks.length}**`,
      `- Tasks with supporting picks only: **${looseTasks.length}**`,
      `- Heavy tasks (>${heavyTaskThreshold} picks): **${heavyTasks.length}**`,
    );
    if (bareTasks.length) {
      lines.push("", "## Bare tasks");
      for (const t of bareTasks)
        lines.push(`- ${t.group} > ${t.text} (\`${t.key}\`)`);
    }
    if (looseTasks.length) {
      lines.push("", "## Tasks with supporting picks only");
      for (const t of looseTasks)
        lines.push(`- ${t.group} > ${t.text} (\`${t.key}\`)`);
    }
    if (heavyTasks.length) {
      lines.push("", `## Heavy tasks (>${heavyTaskThreshold} picks)`);
      for (const t of heavyTasks.sort((a, b) => b.count - a.count))
        lines.push(
          `- **${t.count} picks**: ${t.group} > ${t.text} (\`${t.key}\`)`,
        );
    }
  }

  let seq = 0;
  for (const dom of sections) {
    lines.push("", `## Domain: ${dom.title}`);
    for (const grp of dom.groups) {
      lines.push("", `### Group: ${grp.title} (${grp.groupKey})`);
      for (const task of grp.tasks) {
        const acc = (byTaskAcc.get(task.key) ?? []).sort((a, b) =>
          byText(a.target.path, b.target.path),
        );
        const qs = (byTaskQ.get(task.key) ?? []).sort((a, b) =>
          byText(a.target.path, b.target.path),
        );
        if (acc.length === 0 && qs.length === 0) continue;
        lines.push(
          "",
          `#### ${task.text} [${task.key}] (acc=${acc.length}, queue=${qs.length})`,
        );
        for (const item of acc) {
          seq++;
          const ev =
            evidenceByPair?.get(pairKey(task.key, item.target.path)) ?? [];
          const desc =
            ev.find((e) => e.where === "page description")?.text ??
            ev
              .filter((e) => e.where === "unit title")
              .slice(0, 6)
              .map((e) => e.text)
              .join(" | ");
          const where = course
            ? shownAt.get(item.target.path) === task.key
              ? "SHOWN"
              : `dedup->${shownAt.get(item.target.path)?.split("/").pop() ?? "none"}`
            : "ACCEPTED";
          const multi =
            (targetTasks.get(item.target.path)?.length ?? 0) > 1
              ? ` [x${targetTasks.get(item.target.path).length} tasks]`
              : "";
          const reviewTag =
            item.judge?.confidence === "low" ||
            (item.flags ?? []).some((f) => OUT_OF_SCOPE_FLAGS.includes(f))
              ? " *WAS_REVIEW*"
              : "";
          const cls =
            item.gate.class +
            (item.gate.relation ? `/${item.gate.relation}` : "");
          const flagsStr = (item.flags ?? []).length
            ? ` flags=${item.flags.join(",")}`
            : "";
          lines.push(
            `- [A${seq}] (${where}${multi}${reviewTag}) [${cls}|${item.source}|${item.judge?.confidence ?? "?"}${flagsStr}] ${item.target.path}`,
            `  Title: ${item.title}`,
            `  Why: ${item.judge?.why ?? ""}`,
          );
          if (desc) lines.push(`  Desc/Units: ${desc.slice(0, 260)}`);
        }
        for (const item of qs) {
          seq++;
          const ev =
            evidenceByPair?.get(pairKey(task.key, item.target.path)) ?? [];
          const desc =
            ev.find((e) => e.where === "page description")?.text ??
            ev
              .filter((e) => e.where === "unit title")
              .slice(0, 6)
              .map((e) => e.text)
              .join(" | ");
          const flagsStr = (item.flags ?? []).length
            ? ` flags=${item.flags.join(",")}`
            : "";
          lines.push(
            `- [Q${seq}] (QUEUE low-reject) [${item.source}|${item.judge?.confidence ?? "?"}${flagsStr}] ${item.target.path}`,
            `  Title: ${item.title}`,
            `  JudgeRejWhy: ${item.judge?.why ?? ""}`,
          );
          if (desc) lines.push(`  Desc/Units: ${desc.slice(0, 260)}`);
        }
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Days since an ISO timestamp or day, or null when it is not one. */
export function ageInDays(stamp, today) {
  if (!present(stamp)) return null;
  const day = String(stamp).slice(0, 10);
  return isDay(day) ? daysBetween(day, today) : null;
}
