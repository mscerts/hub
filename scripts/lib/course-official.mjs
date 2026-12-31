/**
 * The modules of the exam's own course on Learn. Microsoft made them for this exam, so a course of the hub shows each
 * of them or says why it does not (docs/course-gates.md > "Microsoft's own modules"): a module that no search proposed
 * for a skill would otherwise be missing without anybody having noticed. Pure: no I/O.
 */

import { eachPick } from "./course-format.mjs";
import { handsOnReason } from "./course-handson.mjs";

/** The paths of the official modules, as the course file recorded them (inputs.scope). */
export const officialModules = (course) =>
  (course?.inputs?.scope?.modules ?? []).map(([path]) => path);

/**
 * The official modules that the course neither shows nor leaves out on purpose (`leftOut` of the exam's decision list).
 * A guided or challenge project is no question: it is hands-on and belongs on the lab page (course-handson.mjs).
 */
export function undecidedModules(course, store) {
  const settled = new Set((store?.leftOut ?? []).map((m) => m.target));
  for (const { pick } of eachPick(course))
    if (pick?.target?.kind === "module") settled.add(pick.target.path);
  return officialModules(course).filter(
    (path) => !settled.has(path) && !handsOnReason({ kind: "module", path }),
  );
}

/** The decision list without the `leftOut` entries of modules that a skill has after all (`paths`, a Set). */
export function takenIn(store, paths) {
  if (!store.leftOut?.some((m) => paths.has(m.target))) return store;
  const { leftOut, ...rest } = store;
  const left = leftOut.filter((m) => !paths.has(m.target));
  return left.length ? { ...rest, leftOut: left } : rest;
}

/** What the builder and the publishing step say about them; an empty list of lines when there are none. */
export const undecidedLines = (code, paths) =>
  paths.length
    ? [
        `${code}: ${paths.length} module(s) of Microsoft's own course are under no skill, and the decision list does not say why. Add each one to the skill it fits, or leave it out with a reason (docs/course-gates.md > "Microsoft's own modules": node scripts/course-add.mjs ${code}):`,
        ...paths.map((path) => `  - ${path}`),
      ]
    : [];
