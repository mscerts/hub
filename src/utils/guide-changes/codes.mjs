// The exam code of a docs collection entry and the address of its Study Guide Changes page. Pure, so
// scripts and tests can import it (guide-change.mjs reads the history files with Vite's import.meta.glob).

const EXAM_ID =
  /^(aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/([a-z]{2,3}-\d{2,4})$/;

/** "azure/dp-700" -> "DP-700"; anything that is not an exam page -> null. */
export function examCodeOfEntry(id) {
  const match = String(id).match(EXAM_ID);
  return match ? match[2].toUpperCase() : null;
}

// Exam families that have an exam skills outline (a PDF linked from the exam's Learn page) in place of a study
// guide: the Microsoft Office Specialist exams. The New Exam Monitor reads the outline like a study guide
// (scripts/lib/skills-outline.mjs) and the change page links it.
export const OUTLINE_PREFIXES = new Set(["MO"]);

// Exams whose outline the monitor cannot read: the Excel exams for a job have Certiport's own layout, two columns
// with skill groups that have no weight. Their pages link the outline, but nothing records its versions, so they
// have no Study Guide Changes page and no card for one (docs/study-guide-changes.md, "Skills outlines").
export const UNREAD_OUTLINES = new Set(["MO-220", "MO-230", "MO-240"]);

/** The address of an exam's Study Guide Changes page. */
export const changePath = (code) => `/certs/changelog/${code.toLowerCase()}/`;
