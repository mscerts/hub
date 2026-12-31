// The line under an exam's code in the landing page's "Recent status changes" list (QuickLinksCenter.astro): when a
// beta exam is expected to go live, when the people who took it as a beta get their result, the day an exam retires or
// retired, and that a potential exam is not confirmed.
import { betaGoLiveLabel, shortDay } from "./beta-go-live.mjs";

/** "2027-02-01" -> "Retires Feb 1, 2027", from the day after it "Retired Feb 1, 2027"; null without a real date. */
function retirementLabel(value, today) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    return null;
  // The cut-off of the retirement notice (retirement-notice.mjs): on the day itself the exam can still be taken.
  const retired = value < today.toISOString().slice(0, 10);
  return {
    text: `${retired ? "Retired" : "Retires"} ${shortDay(date)}, ${date.getUTCFullYear()}`,
    title: retired
      ? "The day Microsoft retired this exam."
      : "The day Microsoft retires this exam.",
  };
}

/** The line of an exam that has just left beta, null once its beta results are due (beta-results.mjs). */
function betaResultsLabel(results) {
  if (!results) return null;
  if (results.out)
    return {
      text: "Beta results are out",
      title: `Microsoft released the results of the people who took this exam during the beta on ${shortDay(results.out)}, ${results.out.getUTCFullYear()}.`,
    };
  return {
    text: `Beta results by about ${shortDay(results.due)}, ${results.due.getUTCFullYear()}`,
    title:
      "This exam has just left beta. The results of the people who took it during the beta are not out yet.",
  };
}

/**
 * `{ text, title }`, or null for a status that needs no line.
 *
 * @param {string} status The text of the exam's badge (src/data_files/exam-status.mjs), "RETIRING".
 * @param {{ beta?: { betaStart?: string, flaggedGA?: boolean }, betaResults?: { due: Date, out?: Date | null } | null, retirementDate?: string }} data
 *   The exam's entry in beta-exams.json, `betaResultsDue` of beta-results.mjs and its day in retiring-exams.json.
 */
export function statusNote(
  status,
  { beta, betaResults, retirementDate } = {},
  today = new Date(),
) {
  switch (status) {
    case "NEW":
      return betaResultsLabel(betaResults);
    case "BETA":
      return betaGoLiveLabel(beta, today);
    case "RETIRING":
    case "RETIRED":
      return retirementLabel(retirementDate, today);
    case "POTENTIAL":
      return {
        text: "Not confirmed by Microsoft",
        title:
          "Microsoft says it is considering this exam. It may never be released.",
      };
    default:
      return null;
  }
}
