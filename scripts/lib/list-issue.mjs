/**
 * One running issue for the list a check found: created with the first entry, rewritten with a comment when the list
 * changes, closed when it is empty. The text is what the last run wrote, so an unchanged list touches nothing.
 */

import { closeOpenIssues } from "../failure-issue.mjs";
import { ensureLabel, listOpenIssues } from "./gh.mjs";

/**
 * Puts the issue into the state the list asks for and returns what was done. `body` is the text for the list, "" when
 * it is empty; `changed` and `empty` are the comments of a rewritten and of a closed issue; `look` is the
 * { color, description } of a label that does not exist yet.
 */
export function keepListIssue({
  gh,
  title,
  label,
  look,
  body,
  changed,
  empty,
}) {
  const [open] = listOpenIssues(gh, { title, label, body: true });
  if (!body) {
    if (!open) return "no issue is open";
    const { failures } = closeOpenIssues({ gh, title, label, comment: empty });
    if (failures.length) throw new Error(failures.join("; "));
    return "closed the issue";
  }
  if (!open) {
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
