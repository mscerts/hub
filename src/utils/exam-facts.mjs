// The facts of the certification an exam leads to: its name, level, exam time and how long it is valid. An exam page
// shows them under its title (DocsShell.astro), its Markdown copy and the MCP server give them in words. The New Exam
// Monitor records them from Microsoft Learn (`certifications` in src/data_files/learn-exams.json), so nobody writes
// them into a page. What Microsoft does not state is left out; an exam time that the certification page lacks comes
// from Microsoft's table of exam times by type.
import { examStatuses } from "../data_files/exam-status.mjs";

const LEARN = "https://learn.microsoft.com/credentials/certifications/";
const TRACKING = "?WT.mc_id=studentamb_165290";
const RENEWAL_GUIDE = "/certs/guide/certificationrenewal/";

const LEVELS = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

const YEARLY = "1 year, free online renewal";
const FOREVER = "Does not expire";

/**
 * How long a certification is valid. Learn's catalog does not say it (its renewal frequency is missing for many new
 * certifications), so this is Microsoft's rule for each type:
 * https://learn.microsoft.com/credentials/support/credential-expiration-policy, and for GitHub's certifications the
 * Microsoft Credentials Roundup of December 2026 (one year, only GitHub Foundations does not expire). Learn lists
 * those as "fundamentals" too, but above the beginner level. Business certifications are not in the policy: they do
 * not expire (maintainer, 2026-12-29), except GitHub's: https://learn.github.com/certification/agenticbusiness gives
 * the certification of GH-700 a validity of 12 months (read on 2026-12-29).
 */
function validityOf({ slug, type, level }) {
  // GitHub's business certification (GH-700), whichever type Learn gives it
  if (slug === "agentic-ai-business-professional") return YEARLY;
  switch (type) {
    case "role-based":
    case "specialty":
      return YEARLY;
    case "fundamentals":
      return level === "beginner" ? FOREVER : YEARLY;
    case "business":
      return FOREVER;
    case "mos":
      return "5 years";
    default:
      return "";
  }
}

/**
 * Microsoft's exam times by type: https://learn.microsoft.com/credentials/support/exam-duration-exam-experience
 * (business certifications and GitHub's are not in that table). An associate or expert exam takes 100 minutes, and 120
 * when it may contain labs.
 */
const MINUTES_BY_TYPE = {
  fundamentals: 45,
  mos: 50,
  "role-based": 100,
  specialty: 100,
};
const WITHOUT_LABS = 100;
const WITH_LABS = 120;

/**
 * "100 minutes (+20 minutes if you get labs)". Microsoft gives no list of the exams with labs: they can come in every
 * role-based exam except the architect ones (maintainer, 2026-12-29).
 */
function examTimeOf(code, certs) {
  const github = code.startsWith("GH-");
  const minutes =
    agreed(certs.map((cert) => cert.minutes)) ||
    (github ? "" : agreed(certs.map(({ type }) => MINUTES_BY_TYPE[type])));
  if (!minutes) return "";
  const labs =
    !github &&
    certs.every(
      ({ type, title }) =>
        ["role-based", "specialty"].includes(type) &&
        !/\barchitect\b/i.test(title),
    );
  if (labs && minutes === WITHOUT_LABS) {
    return `${minutes} minutes (+${WITH_LABS - WITHOUT_LABS} minutes if you get labs)`;
  }
  // The certification page already gives the longer time.
  if (labs && minutes === WITH_LABS) {
    return `${minutes} minutes (extra time for labs included)`;
  }
  return `${minutes} minutes`;
}

/** The one value that all certifications of an exam that state one agree on, else "". */
function agreed(values) {
  const stated = [...new Set(values.filter(Boolean))];
  return stated.length === 1 ? stated[0] : "";
}

/**
 * What is known about the certification of an exam; undefined for an exam without one on Learn (a potential exam).
 * `level`, `examTime` and `validity` are empty when Microsoft does not state them.
 *
 * @param {string | undefined} code "AZ-104"
 * @param {{ slug: string, title: string, type?: string, level?: string, minutes?: number, exams: string[] }[]}
 *   certifications `certifications` of src/data_files/learn-exams.json
 * @param {Record<string, Record<string, { text: string }>>} [statuses] the badges of the exams
 */
export function certificationFacts(
  code,
  certifications,
  statuses = examStatuses,
) {
  const certs = certifications.filter(({ exams }) => exams.includes(code));
  if (!code || certs.length === 0) return undefined;
  // A retired certification can't be renewed: the notice at the top of such a page says what applies.
  const badge = Object.values(statuses).find((exams) => exams[code])?.[code];
  const ending = ["RETIRING", "RETIRED"].includes(badge?.text ?? "");
  return {
    certifications: certs.map(({ slug, title }) => ({
      text: title,
      href: `${LEARN}${slug}/${TRACKING}`,
    })),
    level: agreed(certs.map((cert) => LEVELS[cert.level])),
    examTime: examTimeOf(code, certs),
    validity: ending ? "" : agreed(certs.map(validityOf)),
  };
}

/**
 * @typedef {{ text: string, href?: string }} FactValue
 * @typedef {{ label: string, values: FactValue[] }} ExamFact
 */

/**
 * The same facts with their labels, in the order they are shown.
 *
 * @param {Parameters<typeof certificationFacts>} args
 * @returns {ExamFact[]}
 */
export function examFacts(...args) {
  const facts = certificationFacts(...args);
  if (!facts) return [];
  const { certifications, level, examTime, validity } = facts;
  return [
    {
      label: certifications.length > 1 ? "Certifications" : "Certification",
      values: certifications,
    },
    { label: "Level", values: [{ text: level }] },
    { label: "Exam time", values: [{ text: examTime }] },
    {
      label: "Validity",
      values: [
        {
          text: validity,
          ...(validity === YEARLY ? { href: RENEWAL_GUIDE } : {}),
        },
      ],
    },
  ].filter(({ values }) => values[0].text);
}

/**
 * The facts as a Markdown list. `site` ("https://msfthub.com") goes in front of the hub's own addresses.
 *
 * @param {ExamFact[]} facts
 * @param {string} [site]
 */
export function examFactsMarkdown(facts, site = "") {
  return facts
    .map(
      ({ label, values }) =>
        `* ${label}: ${values
          .map(({ text, href }) =>
            href
              ? `[${text}](${href.startsWith("/") ? site : ""}${href})`
              : text,
          )
          .join(", ")}`,
    )
    .join("\n");
}
