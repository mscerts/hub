import type { DocPage } from "./types.ts";

const SITE = "https://msfthub.com";

/** The current UTC day, YYYY-MM-DD: the site counts its days the same way. */
const utcDay = () => new Date().toISOString().slice(0, 10);

/**
 * What the answer about one exam or course says about a change to its skills. The bundle can be weeks old, so
 * whether the change is still ahead is decided on the day of the question; 30 days after it nothing is said.
 */
export function skillsChange(doc: DocPage, today = utcDay()) {
  const change = doc.skillsChange;
  if (!change || today > change.lastDay) return {};
  return {
    skillsChange: {
      date: change.date,
      text: `${today < change.firstDay ? change.before : change.after} ${change.summary}`,
      ...(change.reworded ? { reworded: change.reworded } : {}),
      ...(change.course ? { course: change.course } : {}),
      url: `${SITE}${change.path}`,
    },
  };
}

/** The short form for a list of exams: only the day of a change that is still ahead. */
export function skillsChangeOn(doc: DocPage, today = utcDay()) {
  const change = doc.skillsChange;
  return change && today < change.firstDay
    ? { skillsChangeOn: change.date }
    : {};
}
