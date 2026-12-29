// The expected general availability of a beta exam, as the landing page's
// "Recent status changes" list shows it under a BETA exam. The window is the
// one of the beta notes (scripts/lib/beta-note.mjs): Microsoft usually releases
// a beta exam 10-12 weeks after the beta period begins
// (https://learn.microsoft.com/credentials/support/about-beta-exams).
import { betaTimeline } from "../../scripts/lib/beta-note.mjs";

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Dec 23" */
export const shortDay = (date) =>
  `${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;

/** "Dec 23 – Dec 30, 2026", or "Dec 23, 2026 – Jan 6, 2027" across a year. */
export function shortRange(from, to) {
  const fromYear = from.getUTCFullYear();
  const toYear = to.getUTCFullYear();
  return fromYear === toYear
    ? `${shortDay(from)} – ${shortDay(to)}, ${toYear}`
    : `${shortDay(from)}, ${fromYear} – ${shortDay(to)}, ${toYear}`;
}

/**
 * The line under a BETA exam: `{ text, title }`, or null when the tracker has
 * no real beta start for it. `entry` is the exam's beta-exams.json entry.
 * Before and during the window the line gives it; after its last day it says
 * that it is due to go live, and an exam the Beta Exam Monitor flagged
 * as generally available on Learn says so.
 */
export function betaGoLiveLabel(entry, today = new Date()) {
  if (!entry || typeof entry.betaStart !== "string") return null;
  let timeline;
  try {
    timeline = betaTimeline(entry.betaStart);
  } catch {
    return null;
  }
  const title = `Microsoft usually releases a beta exam 10-12 weeks after the beta period begins (${timeline.startText}): between ${timeline.goLiveFromText} and ${timeline.goLiveToText}. An estimate, it can shift.`;
  if (entry.flaggedGA) {
    return {
      text: "Now live on Learn",
      title: "Microsoft Learn no longer lists this exam as beta.",
    };
  }
  const day = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  if (day > timeline.goLiveTo.getTime()) {
    return {
      text: `Due to go live, the usual window ended ${shortDay(timeline.goLiveTo)}, ${timeline.goLiveTo.getUTCFullYear()}`,
      title,
    };
  }
  return {
    text: `Expected to go live ${shortRange(timeline.goLiveFrom, timeline.goLiveTo)}`,
    title,
  };
}
