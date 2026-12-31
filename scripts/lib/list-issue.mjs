/**
 * One running issue for the list a check found: created with the first entry, rewritten with a comment when the list
 * changes, closed when it is empty. The text is what the last run wrote, so an unchanged list touches nothing.
 *
 * A person who closes the issue while something is left is asked again after ASK_AGAIN_DAYS, or as soon as the list
 * changes. The checks that write their issue themselves follow the same rule through closedByHand and dueAgain.
 */

import { closeOpenIssues } from "../failure-issue.mjs";
import { ensureLabel, lastClosedIssue, listOpenIssues } from "./gh.mjs";

export const ASK_AGAIN_DAYS = 7;

/**
 * The issue that a person closed less than ASK_AGAIN_DAYS before `today` (YYYY-MM-DD), as lastClosedIssue gives it, or
 * null. One that a check closed itself does not count: nothing was left then, so whatever comes after it is new.
 */
export function closedByHand(gh, { title, label, today }) {
  const issue = lastClosedIssue(gh, { title, label });
  const closedOn = String(issue?.closedAt ?? "").slice(0, 10);
  const age = (Date.parse(today) - Date.parse(closedOn)) / 86_400_000;
  if (!(age >= 0 && age < ASK_AGAIN_DAYS)) return null;
  try {
    const path = `repos/{owner}/{repo}/issues/${issue.number}`;
    return gh(["api", path, "--jq", ".closed_by.type"]) === "User"
      ? issue
      : null;
  } catch {
    return null;
  }
}

/**
 * For a check that remembers which list it reported last: does it have to raise the same list again? Yes when its issue
 * is no longer open and no person closed it within the last ASK_AGAIN_DAYS.
 */
export const dueAgain = (gh, { title, label, today }) =>
  listOpenIssues(gh, { title, label }).length === 0 &&
  !closedByHand(gh, { title, label, today });

/**
 * Puts the issue into the state the list asks for and returns what was done. `body` is the text for the list, "" when
 * it is empty; `changed` and `empty` are the comments of a rewritten and of a closed issue; `look` is the
 * { color, description } of a label that does not exist yet; `today` is the day of the run (YYYY-MM-DD).
 */
export function keepListIssue({
  gh,
  title,
  label,
  look,
  body,
  changed,
  empty,
  today,
}) {
  const [open] = listOpenIssues(gh, { title, label, body: true });
  if (!body) {
    if (!open) return "no issue is open";
    const { failures } = closeOpenIssues({ gh, title, label, comment: empty });
    if (failures.length) throw new Error(failures.join("; "));
    return "closed the issue";
  }
  if (!open) {
    const closed = closedByHand(gh, { title, label, today });
    if (closed?.body.trim() === body.trim())
      return `left #${closed.number} closed for now, the list is the same`;
    ensureLabel(gh, label, look);
    const about = ["--title", title, "--label", label];
    gh(["issue", "create", ...about, "--body-file", "-"], body);
    return "created the issue";
  }
  if (open.body?.trim() === body.trim()) return "the issue says so already";
  gh(["issue", "edit", String(open.number), "--body-file", "-"], body);
  gh(["issue", "comment", String(open.number), "--body-file", "-"], changed);
  return "rewrote the issue";
}
