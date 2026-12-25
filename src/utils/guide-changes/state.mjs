// What a study guide history means today: which version is current, which is upcoming or previous,
// what changed between them and what the exam page's banner should say. Pure. Runbook:
// docs/study-guide-changes.md.
import { guideChangeWhen } from "../guide-change-date.mjs";
import { VERSION_TITLE_THRESHOLD, changeKind, diffVersions } from "./diff.mjs";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-11-16" -> "November 16, 2026". */
export function prettyDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** The day before an ISO date. */
export function dayBefore(iso) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000)
    .toISOString()
    .slice(0, 10);
}

/** Whole days from one ISO day to another. */
export const daysBetween = (from, to) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86400000,
  );

/** Short, unique names for domain titles: the first words that tell them apart ("Plan", "Design", "Deploy"). */
export function shortLabels(titles) {
  const split = titles.map((title) => title.split(/\s+/));
  return split.map((parts, index) => {
    for (let k = 1; k <= parts.length; k++) {
      const label = parts.slice(0, k).join(" ");
      const clash = split.some(
        (other, i) => i !== index && other.slice(0, k).join(" ") === label,
      );
      if (!clash) return label;
    }
    return parts.join(" ");
  });
}

const midpoint = (w) => (w.min + w.max) / 2;

const tasks = (n) => `${n} task${n === 1 ? "" : "s"}`;

/** "one task", "a few tasks", "several tasks": how much was reworded or moved, without a count that suggests more than it is. */
const someTasks = (n) =>
  n === 1
    ? "one task"
    : n === 2
      ? "two tasks"
      : n <= 5
        ? "a few tasks"
        : n <= 12
          ? "several tasks"
          : "many tasks";

const list = (items) =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * What happened to the tasks, in plain words: wording only, small, partial or substantial. The share is the tasks
 * that are new or gone against the size of the guide; rewording and moving a task do not change what the exam
 * asks for.
 */
/** The tiers of a change: the share of the tasks that are new or gone below which it is small, and below which partial. */
const SMALL_SHARE = 0.15;
const PARTIAL_SHARE = 0.35;

/**
 * How big a change is, for the colour and the first word of the banner: "minor" (wording, headings, the audience
 * profile, the weights, or a small share of new and removed tasks), "moderate" (part of the guide) or "major" (a
 * rewrite, or a substantial share). The same tiers as the sentence of `summarise`. null when nothing changed or the
 * guides could not be compared (the banner then has its neutral colour).
 */
export function changeSize(diff, kind) {
  if (!diff || kind === "none" || kind === "unreadable") return null;
  if (kind === "rewritten") return "major";
  const { added, removed, totalBefore, totalNow } = diff.stats;
  const share = (added + removed) / Math.max(totalBefore, totalNow, 1);
  if (share < SMALL_SHARE) return "minor";
  if (share < PARTIAL_SHARE) return "moderate";
  return "major";
}

function tasksSentence(stats) {
  const { added, removed, reworded, moved } = stats;
  const changed = added + removed;
  if (!changed) {
    const did = [];
    if (reworded) did.push(`reworded ${someTasks(reworded)}`);
    if (moved)
      did.push(`moved ${someTasks(moved)} to another place in the guide`);
    return did.length
      ? `Microsoft ${list(did)}, but the content of the study guide has not materially changed.`
      : "";
  }
  const did = [];
  if (added) did.push(`added ${tasks(added)}`);
  if (removed) did.push(`removed ${tasks(removed)}`);
  if (reworded) did.push(`reworded ${someTasks(reworded)}`);
  const share = changed / Math.max(stats.totalBefore, stats.totalNow, 1);
  if (share < SMALL_SHARE)
    return `Microsoft made small changes to the study guide: it ${list(did)}. Most of the guide is the same.`;
  if (share < PARTIAL_SHARE)
    return `Microsoft updated part of the study guide: it ${list(did)}. The rest of the guide is largely the same.`;
  return `Microsoft made substantial changes to the study guide: it ${list(did)}. Read the new version before you rely on older material.`;
}

/** "Plan +10, Design +5, Deploy −20 points" for the domains whose weight changed. */
function weightsSentence(diff) {
  const domains = diff.domains.filter(
    (d) =>
      d.status === "same" &&
      (d.weights.old.min !== d.weights.new.min ||
        d.weights.old.max !== d.weights.new.max),
  );
  if (!domains.length) return "";
  const labels = shortLabels(
    diff.domains.filter((d) => d.status !== "removed").map((d) => d.title),
  );
  const names = new Map(
    diff.domains
      .filter((d) => d.status !== "removed")
      .map((d, i) => [d.title, labels[i]]),
  );
  const parts = domains.map((d) => {
    const delta = midpoint(d.weights.new) - midpoint(d.weights.old);
    return `${names.get(d.title)} ${delta > 0 ? "+" : "−"}${Math.abs(delta)}`;
  });
  return `${parts.join(", ")} points`;
}

/**
 * A short, plain-language message saying what Microsoft changed, from a comparison and its kind: the exam page's
 * banner, the course page and the change page all show it (docs/study-guide-changes.md). Empty for no change.
 */
export function summarise(diff, kind) {
  if (kind === "rewritten")
    return `Microsoft largely rewrote the study guide: ${diff.stats.added + diff.stats.reworded} of its ${diff.stats.totalNow} tasks are new or reworded, so expect noticeably different material.`;
  if (kind === "weights")
    return `Microsoft changed how much each area counts toward the exam (${weightsSentence(diff)}). The tasks themselves are the same.`;
  if (kind === "topics") {
    const parts = [];
    const tasksText = tasksSentence(diff.stats);
    if (tasksText) parts.push(tasksText);
    if (diff.stats.weightsChanged)
      parts.push(
        `The share of the exam each area counts for ${parts.length ? "also " : ""}changed (${weightsSentence(diff)}).`,
      );
    if (diff.audience.changed)
      parts.push(
        parts.length
          ? "The audience profile was updated too."
          : "Microsoft updated the audience profile of the study guide; the tasks themselves are the same.",
      );
    if (
      !parts.length &&
      diff.domains?.some((d) => d.oldTitle || d.groups?.some((g) => g.oldTitle))
    )
      parts.push(
        "Microsoft reworded some headings in the study guide; the tasks themselves are the same.",
      );
    return parts.join(" ");
  }
  if (kind === "unreadable")
    return "Microsoft changed the wording of the study guide, but it could not be compared task by task.";
  return "";
}

/**
 * Whether the version at `index` never counted for anybody: it was still dated ahead on the day the next version
 * was first seen, so Microsoft replaced it (postponed it, corrected it or took it back) before its day came.
 */
export function neverCounted(versions, index) {
  const { asOf } = versions[index];
  const next = versions[index + 1];
  return Boolean(next && asOf && asOf > next.firstSeen);
}

/**
 * The announced version that Microsoft replaced before its day came, when there is one between `from` and `to`:
 * `{ asOf, change }`. `change` says what became of it: "moved" (`to` has the same skills and another day),
 * "replaced" (`to` was announced for a day of its own, with other skills) or "withdrawn" (`to` counted from the
 * day it appeared: the announced change was off). null when nothing was announced in between.
 */
function announcedBefore(versions, from, to) {
  const first = versions.indexOf(from); // -1 for Microsoft's own "prior to" section
  for (let i = versions.indexOf(to) - 1; i > first; i--) {
    if (!neverCounted(versions, i)) continue;
    const { asOf, lines } = versions[i];
    const diff = diffVersions(lines, to.lines, {
      titleThreshold: VERSION_TITLE_THRESHOLD,
    });
    const ahead = to.asOf !== null && to.asOf > to.firstSeen;
    if (changeKind(diff) === "none") return { asOf, change: "moved" };
    return { asOf, change: ahead ? "replaced" : "withdrawn" };
  }
  return null;
}

/** What became of an announced version (`announcedBefore`), in a sentence. Empty without one. */
export function announcedSentence(announced, to) {
  if (!announced) return "";
  const day = prettyDate(announced.asOf);
  if (announced.change === "moved")
    return `Microsoft first announced this change for ${day}${to.asOf ? ` and then moved it to ${prettyDate(to.asOf)}` : ""}.`;
  if (announced.change === "replaced")
    return `Microsoft had announced other skills for ${day} and replaced them before they took effect.`;
  return `Microsoft had announced a new version for ${day} and took it back before it took effect.`;
}

/**
 * The state of a history at `now`:
 * - `upcoming`: the newest version, when its date is still ahead;
 * - `current`: the newest version that is not dated in the future (the page wins whatever the dates
 *   say, so an earlier-dated replacement is still the current one);
 * - `previous`: the version that counted before `current`, else the version Microsoft's page lists as
 *   "prior to" (`previousSource` says which);
 * - `pair`: the two versions the Changes tab compares: current to upcoming when one is announced,
 *   otherwise previous to current;
 * - `announced`: the version Microsoft had announced between the two and replaced before its day came
 *   (`announcedBefore`), or null.
 * A version that was replaced before its day (`neverCounted`) is never the current or the previous one.
 */
export function versionState(history, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const versions = history.versions;
  const future = (v) => v.asOf !== null && v.asOf > today;
  /** The newest version before `end` that counted on some day until today; -1 when there is none. */
  const newestThatCounted = (end) => {
    let i = end - 1;
    while (i >= 0 && (future(versions[i]) || neverCounted(versions, i))) i--;
    return i;
  };
  const newest = versions.at(-1);
  const upcoming = newest && future(newest) ? newest : null;
  const index = newestThatCounted(versions.length);
  const current = index >= 0 ? versions[index] : null;
  const before = newestThatCounted(index);
  const anchor = current ?? upcoming; // the version whose "prior to" section is Microsoft's own previous
  let previous = null;
  let previousSource = null;
  if (before >= 0) {
    previous = versions[before];
    previousSource = "recorded";
  } else if (anchor?.priorOnPage) {
    previous = {
      ...anchor.priorOnPage,
      firstSeen: anchor.firstSeen,
      onPage: true,
    };
    previousSource = "onPage";
  }

  let pair = null;
  if (upcoming && current)
    pair = { from: current, to: upcoming, fromSource: "recorded" };
  else if (upcoming && previous)
    pair = { from: previous, to: upcoming, fromSource: previousSource };
  else if (current && previous)
    pair = { from: previous, to: current, fromSource: previousSource };

  const announced = pair ? announcedBefore(versions, pair.from, pair.to) : null;
  const result = {
    today,
    versions,
    current,
    upcoming,
    previous,
    previousSource,
    pair,
    announced,
  };
  if (!pair)
    return { ...result, diff: null, kind: "none", change: null, banner: null };

  const diff = diffVersions(pair.from.lines, pair.to.lines, {
    titleThreshold: VERSION_TITLE_THRESHOLD,
  });
  const kind = changeKind(diff);

  // When did the change take effect, and on what footing: a date the guide states, or the day we saw it.
  let effective = null;
  if (pair.to === upcoming)
    effective = { date: pair.to.asOf, basis: "effective" };
  else if (pair.fromSource === "onPage")
    effective = pair.to.asOf
      ? { date: pair.to.asOf, basis: "effective" }
      : null;
  else if (pair.to.asOf && pair.to.asOf > pair.to.firstSeen)
    effective = { date: pair.to.asOf, basis: "effective" };
  else effective = { date: pair.to.firstSeen, basis: "seen" };

  const regressed = Boolean(
    pair.fromSource === "recorded" &&
    pair.to.asOf &&
    pair.from.asOf &&
    pair.to.asOf < pair.from.asOf,
  );
  const change = { diff, kind, effective, regressed };
  const when = effective ? guideChangeWhen(effective.date, now) : null;
  const banner =
    when && kind !== "none"
      ? {
          ...when,
          effective: effective.date,
          basis: effective.basis,
          summary: summarise(diff, kind),
          size: changeSize(diff, kind),
          ...(regressed
            ? {
                dateNote: `Microsoft replaced the guide with a version dated ${prettyDate(pair.to.asOf)}, earlier than the one it replaced.`,
              }
            : announced && when.kind === "upcoming"
              ? { dateNote: announcedSentence(announced, pair.to) }
              : {}),
        }
      : null;
  return { ...result, diff, kind, change, banner };
}
