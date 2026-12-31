// An exam that has just left beta. The people who took it during the beta are still waiting for their result, so for a
// few days the exam page says when to expect it, or that the results are out (BetaResultsNote.astro). Its Markdown
// copy, the MCP server and the landing page's "Recent status changes" list say so too. The exam's NEW badge has to carry
// `leftBeta: true` (src/data_files/exam-status.mjs), and `betaResultsOut` once Microsoft has released the results;
// everything else, the end included, happens by itself at the next build.
import { formatLongDate } from "../../scripts/lib/beta-note.mjs";
import { examStatuses } from "../data_files/exam-status.mjs";

/**
 * How long the results take after the exam has gone live (maintainer, 2026-12-29). Microsoft's page says "about 10
 * days", and that a beta taker should contact support when two weeks have passed:
 * https://learn.microsoft.com/credentials/support/about-beta-exams
 */
export const BETA_RESULT_BUSINESS_DAYS = 10;

const DAY_MS = 86_400_000;
const PROFILE =
  "https://learn.microsoft.com/users/me/credentials?tab=credentials-tab&WT.mc_id=studentamb_165290";
const MISSING_RESULT = "/certs/guide/examproblems/#your-result-is-missing";

/** Monday to Friday, except the two holidays that are on the same day everywhere: the note says "about". */
const isBusinessDay = (day) =>
  ![0, 6].includes(day.getUTCDay()) &&
  !["01-01", "12-25"].includes(day.toISOString().slice(5, 10));

/** The last day the results are expected, from the day the exam went live ("2026-12-28" -> January 12, 2027). */
export function lastResultDay(since) {
  let day = new Date(`${since}T00:00:00Z`);
  for (let left = BETA_RESULT_BUSINESS_DAYS; left > 0;) {
    day = new Date(day.getTime() + DAY_MS);
    if (isBusinessDay(day)) left--;
  }
  return day;
}

/** The UTC midnight of a YYYY-MM-DD string, null without one. */
function utcDay(iso) {
  const day = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(day.getTime()) ? null : day;
}

/**
 * `{ since, due, takes, out }` for as long as there is something to tell the people who took the beta, else null: the
 * day the exam went live, the last day a result is expected, the time between them in words, and the day Microsoft
 * released the results (`betaResultsOut` on the badge), which is null while they are still to come. `betaResultWeeks`
 * is for an exam whose results Microsoft announced for a later time than usual (GH-700: about eight weeks).
 *
 * @param {string | undefined} code "AZ-401"
 * @param {Date} [today]
 * @param {Record<string, Record<string, { text: string, since?: string, leftBeta?: boolean, betaResultWeeks?: number, betaResultsOut?: string }>>} [statuses]
 */
export function betaResultsDue(
  code,
  today = new Date(),
  statuses = examStatuses,
) {
  const badge = Object.values(statuses).find((exams) => exams[code])?.[code];
  if (badge?.text !== "NEW" || badge.leftBeta !== true) return null;
  const since = utcDay(badge.since);
  if (!since) return null;
  const weeks = badge.betaResultWeeks;
  let due = weeks
    ? new Date(since.getTime() + weeks * 7 * DAY_MS)
    : lastResultDay(badge.since);
  const out = utcDay(badge.betaResultsOut);
  if (out) {
    // Released: the last ones follow within 10 business days, and nobody has to wait longer than announced.
    const last = lastResultDay(badge.betaResultsOut);
    if (last < due || out > due) due = last;
  }
  const takes = weeks
    ? `about ${weeks} weeks`
    : `up to ${BETA_RESULT_BUSINESS_DAYS} business days`;
  return today.getTime() < due.getTime() + DAY_MS
    ? { since, due, takes, out }
    : null;
}

/**
 * The words of the note in pieces, so that the page and its copies say the same; null for every other exam.
 *
 * @param {Parameters<typeof betaResultsDue>} args
 * @returns {{ text: string, href?: string, strong?: boolean }[] | null}
 */
export function betaResultsNote(...args) {
  const results = betaResultsDue(...args);
  if (!results) return null;
  const { since, due, takes, out } = results;
  return [
    {
      text: out
        ? `Microsoft released the ${args[0]} beta results on ${formatLongDate(out)}.`
        : `${args[0]} left beta on ${formatLongDate(since)}.`,
      strong: true,
    },
    {
      text: out
        ? " If you took it as a beta exam, look for your result in your "
        : ` If you took it as a beta exam, your result will take ${takes} to be released, so expect it by about ${formatLongDate(due)} in your `,
    },
    { text: "Learn profile", href: PROFILE },
    {
      text: `. If it is not there by ${out ? `about ${formatLongDate(due)}` : "then"}, see `,
    },
    { text: "what to do about a missing result", href: MISSING_RESULT },
    { text: "." },
  ];
}

/**
 * The note as Markdown. `site` ("https://msfthub.com") goes in front of the hub's own address.
 *
 * @param {ReturnType<typeof betaResultsNote>} note
 * @param {string} [site]
 */
export function betaResultsMarkdown(note, site = "") {
  if (!note) return "";
  const text = note
    .map(({ text, href, strong }) => {
      if (href) return `[${text}](${href.startsWith("/") ? site : ""}${href})`;
      return strong ? `**${text}**` : text;
    })
    .join("");
  return `> **NOTE:**\n>\n> ${text}`;
}
