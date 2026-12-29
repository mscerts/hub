// What a study guide history means today: which version is current, which is upcoming or previous,
// what changed between them and what the exam page's banner should say. Pure. Runbook:
// docs/study-guide-changes.md.
import {
  firstDayOf,
  GUIDE_CHANGE_RECENT_DAYS,
  guideChangeWhen,
  isEarlier,
  isMonth,
} from "../guide-change-date.mjs";
import { changeKind, compareVersions } from "./diff.mjs";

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

/** "2026-11-16" -> "November 16, 2026"; a guide that names only the month ("2026-07") -> "July 2026". */
export function prettyDate(iso) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return `${MONTHS[month - 1]}${isMonth(iso) ? "" : ` ${day},`} ${year}`;
}

/** The day before a date (for a month, the last day of the month before). */
export function dayBefore(iso) {
  return new Date(Date.parse(`${firstDayOf(iso)}T00:00:00Z`) - 86400000)
    .toISOString()
    .slice(0, 10);
}

/** "on November 16, 2026", or "in July 2026" for a month. */
export const onDate = (iso) =>
  `${isMonth(iso) ? "in" : "on"} ${prettyDate(iso)}`;

/** The time before a date, in words: "until November 15, 2026", or "before July 2026" for a month. */
export const untilDate = (iso) =>
  isMonth(iso)
    ? `before ${prettyDate(iso)}`
    : `until ${prettyDate(dayBefore(iso))}`;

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

/** The most reworded tasks a banner names. */
const NAMED_TASKS = 5;

/**
 * The reworded tasks of a change that adds and removes none, as `{ old, new }`, while there are few enough to name
 * them. Two tasks count as one that was reworded when about half of their words are the same, so the comparison
 * cannot say whether the exam still asks for the same thing ("device-enforced restrictions" became "app-enforced
 * restrictions"): the reader sees the words. Empty for any other change.
 */
export function rewordedTasks(diff) {
  if (!diff?.stats || diff.stats.added || diff.stats.removed) return [];
  const pairs = (diff.domains ?? [])
    .flatMap((domain) => domain.groups ?? [])
    .flatMap((group) => group.items ?? [])
    .filter((item) => item.kind === "reworded")
    .map((item) => ({ old: item.old, new: item.new }));
  return pairs.length <= NAMED_TASKS ? pairs : [];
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
      ? `Microsoft ${list(did)}; all the others are the same.`
      : "";
  }
  const did = [];
  if (added) did.push(`added ${tasks(added)}`);
  if (removed) did.push(`removed ${tasks(removed)}`);
  if (reworded) did.push(`reworded ${someTasks(reworded)}`);
  if (moved)
    did.push(`moved ${someTasks(moved)} to another place in the guide`);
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
  if (kind === "rewritten") {
    const weights = diff.stats.weightsChanged && weightsSentence(diff);
    return `Microsoft largely rewrote the study guide: ${diff.stats.added + diff.stats.reworded} of its ${diff.stats.totalNow} tasks are new or reworded, so expect noticeably different material.${weights ? ` The share of the exam each area counts for also changed (${weights}).` : ""}`;
  }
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

const compare = (a, b) => compareVersions(a.lines, b.lines);

/** Whether two versions are one: the same date and the same skills, weights and audience profile. */
const sameVersion = (a, b) =>
  a.asOf !== null && a.asOf === b.asOf && changeKind(compare(a, b)) === "none";

/**
 * The first recording of a version of the history: when Microsoft's page showed an older guide for a while and then
 * the same version again, that one is recorded twice, and a course made for either is made for both.
 */
export const firstRecorded = (versions, version) =>
  versions.find((v) => v === version || sameVersion(v, version)) ?? version;

/** How many tasks differ between two versions, plus one for other weights and one for another audience profile. */
function distance(a, b) {
  const diff = compare(a, b);
  const kind = changeKind(diff);
  if (kind === "none") return 0;
  if (kind === "unreadable") return Infinity;
  const { added, removed, reworded, moved, weightsChanged } = diff.stats;
  return (
    added +
    removed +
    reworded +
    (moved ?? 0) +
    (weightsChanged ? 1 : 0) +
    (diff.audience.changed ? 1 : 0)
  );
}

/**
 * How long an older version on Microsoft's page is taken for a mistake before a course is asked to follow it
 * (scripts/course-guide-watch.mjs). The mistakes of autumn 2026 lasted 15 to 48 days.
 */
export const STEP_BACK_DAYS = 60;

/** The newest version before `index` that Microsoft's page did not show by mistake; -1 when there is none. */
export function versionBefore(versions, index, mistakes = detours(versions)) {
  let i = index - 1;
  while (i >= 0 && mistakes.has(i)) i--;
  return i;
}

/**
 * The version that counted when the version at `index` appeared, if that one is a step back: dated earlier, or not
 * dated at all. null when it is no step back.
 */
export function stepBackFrom(versions, index, mistakes = detours(versions)) {
  const { asOf } = versions[index];
  for (let i = index - 1; i >= 0; i--) {
    if (mistakes.has(i) || neverCounted(versions, i, mistakes)) continue;
    const before = versions[i];
    return before.asOf !== null &&
      (asOf === null || isEarlier(asOf, before.asOf))
      ? before
      : null;
  }
  return null;
}

/**
 * The detours: the versions that Microsoft's page showed by mistake, as a set of indexes. In autumn 2026 the pages
 * of AZ-104, DP-600, DP-700, DP-750, DP-800 and MB-310 went back to an older study guide for two to seven weeks. A
 * step back (`stepBackFrom`) was such a mistake when a later version is as new as the one before it, or newer, and
 * at least as close to that one as to the older guide: Microsoft went on from the newer one. What changed is then
 * told from the version before the detour, and the History tab says what the page showed.
 * A step back is a mistake at once when it took the place of an announced version: nobody takes a change back by
 * going behind the version it was to replace, so the announced change stands.
 * Any other step back that nothing newer followed yet is not in the set: as long as the older guide is all that
 * Microsoft's page shows, it is the current version, and it is not announced as a change (`regressed` in
 * `versionState`).
 */
export function detours(versions) {
  const found = new Set();
  versions.forEach((version, index) => {
    const before = stepBackFrom(versions, index, found);
    if (!before) return;
    const behindAnnounced =
      versions[versionBefore(versions, index, found)] !== before &&
      distance(before, version) > 0;
    const later = versions
      .slice(index + 1)
      .find((v) => v.asOf !== null && !isEarlier(v.asOf, before.asOf));
    if (
      behindAnnounced ||
      (later && distance(before, later) <= distance(version, later))
    )
      found.add(index);
  });
  return found;
}

/**
 * Whether the version at `index` never counted for anybody: it was still dated ahead on the day the next version
 * was first seen, so Microsoft replaced it (postponed it, corrected it or took it back) before its day came. A
 * version the page showed by mistake is not the next one: it replaced nothing. Neither is the same version again.
 */
export function neverCounted(versions, index, mistakes = detours(versions)) {
  const { asOf } = versions[index];
  if (!asOf || mistakes.has(index)) return false;
  const next = versions.find(
    (v, i) => i > index && !mistakes.has(i) && !sameVersion(versions[index], v),
  );
  return Boolean(next && asOf > next.firstSeen);
}

/**
 * The days on which Microsoft's page showed an older guide by mistake, after the version at `after` (an index; the
 * whole history without one): `[{ from, to, asOf, again }]`, the day we first saw the older guide, the day the page had
 * the next one (null while the page still shows the older guide), the older guide's date (null when it states none, or
 * when the page showed more than one) and whether the page then had the version of before again, unchanged.
 */
export function detourPeriods(
  versions,
  mistakes = detours(versions),
  after = -1,
) {
  const periods = [];
  for (let i = after + 1; i < versions.length; i++) {
    if (!mistakes.has(i)) continue;
    let end = i;
    while (mistakes.has(end + 1)) end++;
    const next = versions[end + 1];
    periods.push({
      from: versions[i].firstSeen,
      to: next?.firstSeen ?? null,
      asOf: end === i ? versions[i].asOf : null,
      again: Boolean(
        next &&
        sameVersion(versions[versionBefore(versions, i, mistakes)], next),
      ),
    });
    i = end;
  }
  return periods;
}

/** What the page showed by mistake (`detourPeriods`), a sentence or two for each time. Empty without any. */
export const detourSentence = (periods) =>
  periods
    .map(({ from, to, asOf, again }) => {
      const older = `an older version${asOf ? `, dated ${prettyDate(asOf)}` : ""}`;
      return to
        ? `From ${prettyDate(from)} to ${prettyDate(to)} Microsoft's page showed ${older}, and then ${again ? "the newer one again" : "a version that continues the newer one"}. We take that for a mistake on the page and do not count it as a change.`
        : `Since ${prettyDate(from)} Microsoft's page has shown ${older}, which says nothing about the change it announced before. We take that for a mistake on the page, so the announced change stands.`;
    })
    .join(" ");

/**
 * The announced version that Microsoft replaced before its day came, when there is one between `from` and `to`:
 * `{ asOf, change }`. `change` says what became of it: "moved" (`to` has the same skills and another day),
 * "replaced" (`to` was announced for a day of its own, with other skills) or "withdrawn" (`to` counted from the
 * day it appeared: the announced change was off). null when nothing was announced in between.
 */
function announcedBefore(versions, from, to, mistakes) {
  const first = versions.indexOf(from); // -1 for Microsoft's own "prior to" section
  for (let i = versions.indexOf(to) - 1; i > first; i--) {
    if (!neverCounted(versions, i, mistakes)) continue;
    // the page showed something else for a while, and then the announced version again: nothing was moved
    if (sameVersion(versions[i], to)) continue;
    const { asOf } = versions[i];
    const ahead = to.asOf !== null && to.asOf > to.firstSeen;
    if (changeKind(compare(versions[i], to)) === "none")
      return { asOf, change: "moved" };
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
 * - `upcoming`: the newest version that is no mistake, when its date is still ahead;
 * - `current`: the newest version that is not dated in the future (the page wins whatever the dates
 *   say, so an earlier-dated replacement is still the current one while no newer version follows it);
 * - `previous`: the version that counted before `current`, else the version Microsoft's page lists as
 *   "prior to" (`previousSource` says which);
 * - `pair`: the two versions the Changes tab compares: current to upcoming when one is announced,
 *   otherwise previous to current;
 * - `announced`: the version Microsoft had announced between the two and replaced before its day came
 *   (`announcedBefore`), or null;
 * - `mistakes`: the days on which the page showed an older guide by mistake (`detourPeriods`), since the older
 *   version of the pair, or in the whole history when nothing changed;
 * - `change.regressed`: the current version is a step back that nothing newer has followed yet (`stepBackFrom`).
 *   It has no banner: it looks like a mistake on the page, and nobody is told that the exam changed.
 * A version that was replaced before its day (`neverCounted`) or that the page showed by mistake (`detours`) is
 * never the current or the previous one. `mistakes` is passed for the first part of a longer history (`changeLog`),
 * whose later versions tell what was a mistake.
 */
export function versionState(
  history,
  now = new Date(),
  mistakes = detours(history.versions),
) {
  const today = now.toISOString().slice(0, 10);
  const versions = history.versions;
  const future = (v) => v.asOf !== null && v.asOf > today;
  /** The newest version before `end` that counted on some day until today; -1 when there is none. */
  const newestThatCounted = (end) => {
    let i = end - 1;
    while (
      i >= 0 &&
      (future(versions[i]) ||
        mistakes.has(i) ||
        neverCounted(versions, i, mistakes))
    )
      i--;
    return i;
  };
  const newest = versions[versionBefore(versions, versions.length, mistakes)];
  const upcoming = newest && future(newest) ? newest : null;
  const index = newestThatCounted(versions.length);
  const current = index >= 0 ? versions[index] : null;
  let before = newestThatCounted(index);
  // the page showed an older guide for a while and then this version again: they are one, so what came before it?
  let since = index;
  while (
    before >= 0 &&
    versionBefore(versions, since, mistakes) === before &&
    sameVersion(versions[before], current)
  ) {
    since = before;
    before = newestThatCounted(before);
  }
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

  const announced = pair
    ? announcedBefore(versions, pair.from, pair.to, mistakes)
    : null;
  const result = {
    today,
    versions,
    current,
    upcoming,
    previous,
    previousSource,
    pair,
    announced,
    mistakes: detourPeriods(
      versions,
      mistakes,
      pair ? versions.indexOf(pair.from) : -1,
    ),
  };
  if (!pair)
    return { ...result, diff: null, kind: "none", change: null, banner: null };

  const diff = compare(pair.from, pair.to);
  const kind = changeKind(diff);

  // When did the change take effect, and on what footing: the date the guide states, also when Microsoft published
  // it later than that, or the day we saw it, when the guide states none or goes back to an earlier one.
  let effective = null;
  if (pair.to === upcoming)
    effective = { date: pair.to.asOf, basis: "effective" };
  else if (pair.fromSource === "onPage")
    effective = pair.to.asOf
      ? { date: pair.to.asOf, basis: "effective" }
      : null;
  else if (
    pair.to.asOf &&
    (pair.to.asOf > pair.to.firstSeen ||
      !pair.from.asOf ||
      isEarlier(pair.from.asOf, pair.to.asOf))
  )
    effective = { date: pair.to.asOf, basis: "effective" };
  else effective = { date: pair.to.firstSeen, basis: "seen" };

  const regressed =
    pair.to === current &&
    pair.fromSource === "recorded" &&
    stepBackFrom(versions, index, mistakes) !== null;
  const change = { diff, kind, effective, regressed };
  const when = effective ? guideChangeWhen(effective.date, now) : null;
  const named = rewordedTasks(diff);
  const banner =
    when && kind !== "none" && !regressed
      ? {
          ...when,
          effective: effective.date,
          basis: effective.basis,
          summary: summarise(diff, kind),
          size: changeSize(diff, kind),
          ...(named.length ? { reworded: named } : {}),
          ...(announced && when.kind === "upcoming"
            ? { dateNote: announcedSentence(announced, pair.to) }
            : {}),
        }
      : null;
  return { ...result, diff, kind, change, banner };
}

/**
 * Every change of a guide that the News page tells, oldest first, worked out from the recorded versions, so that
 * nothing has to be stored and a version that turns out to be a mistake on Microsoft's page goes away by itself:
 * - `{ kind: "announced", date, seen, summary, dateNote? }`: we saw on the day `seen` that the skills change on a
 *   later day, `date`; the entry stays when that day has come;
 * - `{ kind: "changed", date, summary }`: the skills changed on that day (the `effective` date of the banner);
 * - `{ kind: "withdrawn", date, seen }`: Microsoft announced a change for `date` and took it back before that day;
 *   the skills stayed the same.
 * Each version is judged by the state of the history up to it. A version the page showed by mistake, one that was
 * replaced before its day, a step back that nothing newer followed yet and the same version again say nothing.
 * Neither does a change that was no news any more when the hub first recorded the guide, and that we only know from
 * a version of the Internet Archive.
 */
export function changeLog(history, now = new Date()) {
  const { versions } = history;
  const mistakes = detours(versions);
  return versions.flatMap((version, index) => {
    if (mistakes.has(index) || neverCounted(versions, index, mistakes))
      return [];
    const seen = version.firstSeen;
    const upTo = { ...history, versions: versions.slice(0, index + 1) };
    const entryOn = (day) => {
      const st = versionState(upTo, day, mistakes);
      if (st.pair?.to !== version) return null;
      if (st.kind === "none")
        return st.announced?.change === "withdrawn"
          ? { kind: "withdrawn", date: st.announced.asOf, seen }
          : null;
      const { effective, regressed } = st.change;
      const again = firstRecorded(versions, version) !== version;
      if (!effective || regressed || again) return null;
      const { date } = effective;
      if (
        st.pair.from.archived &&
        daysBetween(firstDayOf(date), seen) > GUIDE_CHANGE_RECENT_DAYS
      )
        return null;
      const summary = summarise(st.diff, st.kind);
      if (st.upcoming !== version) return { kind: "changed", date, summary };
      const dateNote =
        st.announced && announcedSentence(st.announced, version);
      return {
        kind: "announced",
        date,
        seen,
        summary,
        ...(dateNote ? { dateNote } : {}),
      };
    };
    const ahead = version.asOf !== null && version.asOf > seen;
    const announced = ahead ? entryOn(new Date(`${seen}T00:00:00Z`)) : null;
    const today = entryOn(now);
    return [announced, today?.kind === "announced" ? null : today].filter(
      Boolean,
    );
  });
}
