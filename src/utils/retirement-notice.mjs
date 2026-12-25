// The sentences of the retirement notice of an exam page. One source for the three places that show them:
// the page itself (src/components/RetirementBanner.astro), its Markdown copy
// (src/utils/markdown/serializeMdx.ts) and the text the MCP server returns (mcp-worker/scripts/bundle.ts).
import { examStatuses } from "../data_files/exam-status.mjs";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** "February 1, 2027" -> that day at UTC midnight in milliseconds, null for anything else. */
export function parseRetireDate(value) {
  const match = String(value ?? "").match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase());
  if (month === -1) return null;
  return Date.UTC(Number(match[3]), month, Number(match[2]));
}

/** Whether the exam carries the BETA badge (src/data_files/exam-status.mjs). */
function isBeta(code, statuses) {
  return Object.values(statuses ?? {}).some(
    (exams) => exams?.[code]?.text === "BETA",
  );
}

/**
 * The notice in parts, in the order they are shown. The parts that do not apply are null.
 *
 * The wording is chosen when the site is built, not in the visitor's browser: a page only flips from "is being
 * retired" to "was retired" on the first deploy after `retireDate`. The cut-off is the one of
 * scripts/retiring-exam-check.mjs: the exam counts as retired once `retireDate` is yesterday (UTC) or earlier. A
 * date that cannot be parsed keeps the "is being retired" wording. Whether the replacement is still in beta comes
 * from its badge, so nobody has to edit this page when the replacement goes live.
 *
 * @param {{ retireDate?: string, certRetires?: boolean, certificationName?: string, replacementCode?: string,
 *   replacementName?: string, replacementArea?: string, replacementHref?: string, replacementCertification?: string,
 *   note?: string }} props the props of <RetirementBanner>
 * @param {{ now?: Date, statuses?: Record<string, Record<string, { text?: string }>> }} [options]
 */
export function retirementNotice(
  {
    retireDate = "an upcoming date",
    certRetires = false,
    certificationName,
    replacementCode,
    replacementName,
    replacementArea,
    replacementHref,
    replacementCertification,
    note,
  },
  { now = new Date(), statuses = examStatuses } = {},
) {
  const time = parseRetireDate(retireDate);
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const retired = time !== null && time < today;

  const subject = certRetires
    ? `Exam and its certification${certificationName ? `, ${certificationName},` : ""}`
    : "The exam";
  const verb = certRetires
    ? retired
      ? "were"
      : "are being"
    : retired
      ? "was"
      : "is being";
  const staying = certRetires
    ? ""
    : ` The certification ${retired ? "remains" : "will remain"}, meaning you can renew it if you already have it.`;

  const href =
    replacementHref ??
    (replacementArea && replacementCode
      ? `/certs/${replacementArea}/${replacementCode.toLowerCase()}/`
      : undefined);

  const beta = Boolean(replacementCode) && isBeta(replacementCode, statuses);
  const leadsTo = replacementCertification
    ? `leads to the new ${replacementCertification} certification`
    : "";
  const status = beta
    ? `The replacement is in beta now${leadsTo ? ` and ${leadsTo}` : ""}.`
    : leadsTo
      ? `The replacement ${leadsTo}.`
      : null;

  // https://learn.microsoft.com/credentials/support/retired-certification-exams: "you will not have an option to
  // do so after the certification retires", and an earned certification stays on the transcript.
  const renewal = !certRetires
    ? null
    : retired
      ? "The certification can no longer be renewed. If you earned it, it stays on your transcript."
      : `If you already hold the certification and can renew it now, do so before ${retireDate}: once it has retired, it can no longer be renewed. It stays on your transcript.`;

  return {
    retired,
    lead: `${subject} ${verb} retired on ${retireDate}.${staying}`,
    replacement:
      href && replacementCode
        ? {
            before: retired ? "It was replaced by " : "It will be replaced by ",
            href,
            label: `${replacementCode}${replacementName ? `: ${replacementName}` : ""}`,
          }
        : null,
    status,
    renewal,
    // Dropped once the exam is retired, unless a custom note is passed.
    closing:
      note ??
      (retired
        ? null
        : "Microsoft Learn always takes a while to update with certification retirements so don't panic if you can't see it there yet."),
  };
}
