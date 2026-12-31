/**
 * The hub's exam areas: the folders under src/content/docs that hold exam pages
 * and the exam code prefixes that belong to each. Imports nothing.
 */

// The area folders that hold exam pages (<area>/<CODE>.mdx).
export const EXAM_AREAS = Object.freeze([
  "aibusiness",
  "azure",
  "dynamics",
  "github",
  "microsoft365",
  "office",
  "power",
  "security",
]);

// Exam code prefix -> hub area directory. The single source: scripts/new-exam.mjs
// and the New Exam Monitor import it. Keep the area mapping in AGENTS.md
// ("Exam Pages") in step with it.
export const AREA_BY_PREFIX = Object.freeze({
  AZ: "azure",
  AI: "azure",
  DP: "azure",
  AB: "aibusiness",
  MB: "dynamics",
  GH: "github",
  MS: "microsoft365",
  MD: "microsoft365",
  MO: "office",
  PL: "power",
  SC: "security",
});

// Single exams of a mapped family that the hub deliberately does not cover.
// The hub covers the Microsoft Office Specialist exams for Microsoft 365 Apps
// (MO-110, MO-111, MO-210, MO-211, MO-220, MO-230, MO-240, MO-310); these are
// the Office 2019 versions, which Learn still lists. The New Exam Monitor tracks them without
// an alert and the Skills Hub Watch treats them as codes outside the hub areas.
export const UNCOVERED_CODES = Object.freeze(
  new Set([
    "MO-100",
    "MO-101",
    "MO-200",
    "MO-201",
    "MO-300",
    "MO-400",
    "MO-500",
  ]),
);
