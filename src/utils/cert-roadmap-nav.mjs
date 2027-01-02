// The rules of the certification roadmap wizard (src/components/CertRoadmap.astro), kept apart from the component
// so a test can run them: which step an address names, the shortest trail to a step, how an answer advances the
// wizard, and how several results merge into one recommendation. Nothing here touches the document, and nothing
// here imports node modules (the browser bundles this file).

/**
 * @typedef {"fundamentals" | "business" | "associate" | "expert" | "specialty" | "role-based"} ExamTier
 * @typedef {Record<string, ExamTier>} ExamTiers the tier of every exam of the roadmap (src/utils/cert-roadmap.mjs, examTiers)
 * @typedef {{ label: string, summary?: string, leads?: string[], exams: string[] }} NextStage
 * @typedef {{ label?: string, summary: string, leads?: string[], exams: string[], after?: NextStage[], to?: { label: string, step: string } }} NextEntry
 * @typedef {Record<string, NextEntry>} NextSteps what comes after each exam (the `nextSteps` of the data file)
 * @typedef {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string, single?: boolean }>} Prerequisites what each Expert certification asks for (src/utils/cert-roadmap.mjs, activePrerequisitesMap)
 */

/**
 * The known ids an address (`location.hash`, with or without the `#`) names for a roadmap with this prefix, each
 * once and in its order. A mail or chat app can write the `+` of a combined address as `%2B` or as a space, and a
 * result it names can be gone since it was shared: what is still known is kept.
 * @param {string} hash
 * @param {string} prefix
 * @param {{ has(id: string): boolean }} known
 * @returns {string[]}
 */
function idsInHash(hash, prefix, known) {
  let text = String(hash ?? "").replace(/^#/, "");
  try {
    text = decodeURIComponent(text);
  } catch {
    // Not a well-formed address: read as it is written.
  }
  const lead = `${prefix}-`;
  if (!text.startsWith(lead)) return [];
  const ids = text.slice(lead.length).split(/[+\s]+/);
  return [...new Set(ids)].filter((id) => known.has(id));
}

/**
 * The step or result an address names, or null when it names none or several (`resultsFromHash`). The `-title` id
 * on a panel's heading span (`<prefix>-<step>-title`, used by `aria-labelledby`) is resolved to its panel id too.
 * @param {string} hash
 * @param {string} prefix
 * @param {{ has(id: string): boolean }} known the steps and results of the roadmap
 * @returns {string | null}
 */
export function idFromHash(hash, prefix, known) {
  const ids = idsInHash(
    String(hash ?? "").replace(/-title$/, ""),
    prefix,
    known,
  );
  return ids.length === 1 ? ids[0] : null;
}

/**
 * The shortest trail from `start` to `target` through the answers (`edges`: step id -> [{ to, label }]), each item
 * { id, label } with the label of the answer that led to it. A target that cannot be reached by the answers gets
 * the start and the target; an unknown target gets just the start.
 * @returns {{ id: string, label: string }[]}
 * @param {Map<string, { to: string, label: string }[]>} edges
 * @param {string} start
 * @param {string} target
 * @param {{ has(id: string): boolean }} known
 */
export function trailTo(edges, start, target, known) {
  const first = [{ id: start, label: "" }];
  if (target === start || !known.has(target)) return first;
  const seen = new Set([start]);
  const queue = [first];
  while (queue.length > 0) {
    const trail = queue.shift() ?? first;
    const last = trail[trail.length - 1];
    if (last.id === target) return trail;
    for (const edge of edges.get(last.id) ?? []) {
      if (seen.has(edge.to) || !known.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push([...trail, { id: edge.to, label: edge.label }]);
    }
  }
  return [...first, { id: target, label: "" }];
}

export const COMBINED_PANEL_ID = "__combined__";

/** The id of the one item a combined result has when the visitor holds everything their selection leads to. */
export const COMPLETED_ITEM_ID = "__completed__";

/** The step the completed outcome offers next: the question that lists every area. */
export const COMPLETED_JUMP_STEP = "pro-area";

/**
 * The results of a combined address (`#<prefix>-r-one+r-two`), or null when it does not name two or more known
 * results. (With one left, `idFromHash` opens that one.)
 * @param {string} hash
 * @param {string} prefix
 * @param {{ has(id: string): boolean }} knownResults
 * @returns {string[] | null}
 */
export function resultsFromHash(hash, prefix, knownResults) {
  const ids = idsInHash(hash, prefix, knownResults);
  return ids.length >= 2 ? ids : null;
}

/**
 * Toggles an option index on a multi-select question, enforcing `exclusive` options (such as "I am not sure yet"
 * or "Something else") so checking an exclusive option clears specific ones and vice versa.
 * @param {number[]} selected
 * @param {number} index
 * @param {{ has(index: number): boolean }} exclusiveIndices
 * @returns {number[]}
 */
export function toggleSelection(selected, index, exclusiveIndices) {
  if (selected.includes(index)) return selected.filter((i) => i !== index);
  if (exclusiveIndices.has(index)) return [index];
  return [...selected.filter((i) => !exclusiveIndices.has(i)), index].sort(
    (a, b) => a - b,
  );
}

/**
 * Advances the wizard from `state` given one or more chosen target ids (`answer.next` or `result.next.to`).
 * Follow-up questions from newly chosen answers are queued depth-first ahead of remaining queued steps so all
 * sub-questions for one area finish before moving to the next selected area.
 * @param {{ current: string, queue: string[], results: string[], visitedSteps: string[] }} state
 * @param {string[]} chosenTargets
 * @param {{ has(id: string): boolean }} stepIds
 * @param {{ has(id: string): boolean }} resultIds
 */
export function nextWizardState(state, chosenTargets, stepIds, resultIds) {
  const priorResults = stepIds.has(state.current) ? state.results : [];
  const newSteps = [];
  const newResults = [];
  for (const target of chosenTargets) {
    if (
      stepIds.has(target) &&
      !state.visitedSteps.includes(target) &&
      !state.queue.includes(target) &&
      !newSteps.includes(target)
    ) {
      newSteps.push(target);
    } else if (
      resultIds.has(target) &&
      !priorResults.includes(target) &&
      !newResults.includes(target)
    ) {
      newResults.push(target);
    }
  }
  const mergedQueue = [...newSteps, ...state.queue];
  const mergedResults = [...priorResults, ...newResults];
  if (mergedQueue.length > 0) {
    const [nextCurrent, ...restQueue] = mergedQueue;
    return {
      current: nextCurrent,
      queue: restQueue,
      results: mergedResults,
      visitedSteps: [...state.visitedSteps, nextCurrent],
    };
  }
  if (mergedResults.length === 1) {
    return {
      current: mergedResults[0],
      queue: [],
      results: mergedResults,
      visitedSteps: state.visitedSteps,
    };
  }
  if (mergedResults.length > 1) {
    return {
      current: COMBINED_PANEL_ID,
      queue: [],
      results: mergedResults,
      visitedSteps: state.visitedSteps,
    };
  }
  if (chosenTargets.length === 1 && stepIds.has(chosenTargets[0])) {
    return {
      current: chosenTargets[0],
      queue: [],
      results: [],
      visitedSteps: state.visitedSteps.includes(chosenTargets[0])
        ? state.visitedSteps
        : [...state.visitedSteps, chosenTargets[0]],
    };
  }
  return state;
}

/** Every exam an entry of `nextSteps` leads to, across its stages. */
const targetsOf = (entry) => [
  ...(entry?.exams ?? []),
  ...(entry?.after ?? []).flatMap((stage) => stage.exams ?? []),
];

/**
 * The exams a visitor holds, with the ones that follow from them: an Expert certification with a single
 * prerequisite cannot be earned without it, so its holder is treated as holding that prerequisite too (AZ-305
 * and AZ-104). With several alternative prerequisites nobody can tell which one the holder has.
 * @param {Iterable<string>} heldCodes
 * @param {Prerequisites} [prereqMap]
 * @returns {Set<string>}
 */
export function heldWithImplied(heldCodes, prereqMap = {}) {
  const held = new Set(heldCodes);
  // a Set also visits what is added while it is walked, so a chain of single prerequisites is followed
  for (const code of held) {
    const req = prereqMap?.[code];
    if (req?.single && req.hubExams?.length === 1) held.add(req.hubExams[0]);
  }
  return held;
}

/**
 * Whether a fundamentals exam has nothing left to offer: the visitor holds a role-based exam that the
 * fundamentals exam itself leads to (its own entry of `nextSteps` names it in one of its stages). A Business
 * certification (AB-730, GH-700, an Office exam) is not such a step: its holder may still want the fundamentals.
 * @param {string} code
 * @param {{ has(code: string): boolean }} heldCodes
 * @param {NextSteps} [nextStepsByCode]
 * @param {ExamTiers} [tiers]
 */
export function isRedundantFundamentals(
  code,
  heldCodes,
  nextStepsByCode = {},
  tiers = {},
) {
  if (tiers[code] !== "fundamentals") return false;
  return targetsOf(nextStepsByCode[code]).some(
    (target) =>
      heldCodes.has(target) &&
      tiers[target] !== "fundamentals" &&
      tiers[target] !== "business",
  );
}

/**
 * What an entry of `nextSteps` still offers this visitor, stage by stage, as a sentence:
 * "Then take (Expert): AZ-401. Adjacent & specialist exams: AZ-700, AZ-802." Undefined when nothing is left.
 * @param {NextEntry | undefined} entry
 * @param {(code: string) => boolean} wanted
 */
function remainingStages(entry, wanted) {
  if (!entry) return undefined;
  const stages = [
    { label: entry.label, exams: entry.exams ?? [] },
    ...(entry.after ?? []),
  ]
    .map((stage) => {
      const exams = (stage.exams ?? []).filter(wanted);
      return {
        label: stage.label ?? (exams.length > 1 ? "Next exams" : "Next exam"),
        exams,
      };
    })
    .filter((stage) => stage.exams.length > 0);
  return stages.length > 0
    ? `${stages.map((stage) => `${stage.label}: ${stage.exams.join(", ")}`).join(". ")}.`
    : undefined;
}

/**
 * Merges two or more result specs into a single deduplicated recommendation.
 *
 * An exam is a primary one (`start`) when any selected result starts with it, else optional. For a visitor who
 * holds certifications (results with `heldExam`, derived from `nextSteps`):
 * - an exam they hold is never recommended, nor the single prerequisite of an Expert certification they hold
 *   (heldWithImplied), nor a fundamentals exam they have outgrown (isRedundantFundamentals);
 * - a held fundamentals certificate adds nothing once they hold a role-based exam it leads to;
 * - the text of each held certification lists what is left of its stages, so it never names an exam they hold;
 * - when every primary exam is held, the optional ones take their place (`promoted`);
 * - when nothing is left at all, the outcome says so and offers another area.
 *
 * @param {string[]} resultIds
 * @param {Map<string, { title: string, summary: string, heldExam?: string, exams: { code: string, role: string, level?: number }[], link?: { label: string, href: string }, next?: { label: string, to: string } }>} specsById
 * @param {{ visitedSteps?: string[], nextSteps?: NextSteps, tiers?: ExamTiers, prereqs?: Prerequisites }} [context]
 *   the steps the visitor has been through, and the data the rules read
 * @returns {{ items: { id: string, title: string, summary: string, codes: string[] }[], exams: { code: string, role: string, level?: number }[], heldCodes: Set<string>, promoted: boolean, links: { label: string, href: string }[], jumps: { label: string, to: string }[] }}
 *   `heldCodes` are the exams the visitor holds, the implied ones included
 */
export function mergeResultSpecs(
  resultIds,
  specsById,
  {
    visitedSteps = [],
    nextSteps: nextStepsByCode = {},
    tiers = {},
    prereqs = {},
  } = {},
) {
  /** @type {Set<string>} */
  const selected = new Set();
  for (const id of resultIds) {
    const spec = specsById.get(id);
    if (spec?.heldExam) selected.add(spec.heldExam);
  }
  const heldCodes = heldWithImplied(selected, prereqs);
  const outgrown = (code) =>
    isRedundantFundamentals(code, heldCodes, nextStepsByCode, tiers);
  const wanted = (code) => !heldCodes.has(code) && !outgrown(code);

  const rawItems = [];
  /** @type {Map<string, Set<string>>} */
  const rolesByCode = new Map();
  // the exams a hand-written result (one without levels) recommends: no level of a held entry overrides that
  /** @type {Set<string>} */
  const chosenStart = new Set();
  const links = [];
  const seenHrefs = new Set();
  const jumps = [];
  const seenJumps = new Set(visitedSteps);

  for (const id of resultIds) {
    const spec = specsById.get(id);
    if (!spec) continue;
    const allowedExams =
      spec.heldExam && outgrown(spec.heldExam)
        ? []
        : (spec.exams ?? []).filter((exam) => wanted(exam.code));
    const startCodes = allowedExams
      .filter((exam) => exam.role === "start")
      .map((exam) => exam.code);
    const anyCodes = allowedExams.map((exam) => exam.code);
    // a result all of whose exams the visitor holds has nothing to say: no text, no link, no button; nor has
    // the result for holders of a certification where the path ends (no exams of its own)
    const superseded =
      heldCodes.size > 0 &&
      ((spec.exams?.length ?? 0) > 0 || Boolean(spec.heldExam)) &&
      anyCodes.length === 0;
    rawItems.push({
      id,
      title: spec.title,
      summary:
        (spec.heldExam &&
          anyCodes.length > 0 &&
          remainingStages(nextStepsByCode[spec.heldExam], wanted)) ||
        spec.summary,
      codes: startCodes.length > 0 ? startCodes : anyCodes,
      superseded,
    });
    if (superseded) continue;
    for (const exam of allowedExams) {
      if (!rolesByCode.has(exam.code)) rolesByCode.set(exam.code, new Set());
      rolesByCode.get(exam.code)?.add(exam.role);
      if (exam.role === "start" && !exam.level) chosenStart.add(exam.code);
    }
    if (spec.link && !seenHrefs.has(spec.link.href)) {
      seenHrefs.add(spec.link.href);
      links.push(spec.link);
    }
    if (spec.next && !seenJumps.has(spec.next.to)) {
      seenJumps.add(spec.next.to);
      jumps.push(spec.next);
    }
  }

  // Several held certifications: what each entry recommends most is not equally strong (AZ-104's best is a
  // level 1 step, GH-900's level 2), so when any of them has a level 1 or 2 step, those are the recommended
  // exams and every level 3 to 5 step is optional, whichever stage of its entry it is in.
  const levels = new Map();
  for (const id of resultIds) {
    const spec = specsById.get(id);
    // an outgrown fundamentals certificate adds nothing, not even a level
    if (!spec || (spec.heldExam && outgrown(spec.heldExam))) continue;
    for (const exam of spec.exams ?? [])
      if (exam.level && wanted(exam.code))
        levels.set(exam.code, Math.min(levels.get(exam.code) ?? 9, exam.level));
  }
  const anyDirect = [...rolesByCode.keys()].some(
    (code) => (levels.get(code) ?? 9) <= 2,
  );
  let exams = [...rolesByCode].map(([code, roles]) => ({
    code,
    ...(levels.has(code) ? { level: levels.get(code) } : {}),
    role:
      anyDirect && levels.has(code) && !chosenStart.has(code)
        ? levels.get(code) <= 2
          ? "start"
          : "optional"
        : roles.has("start")
          ? "start"
          : "optional",
  }));
  // Every primary exam is held already: what was optional is what is left to take.
  const promoted =
    exams.length > 0 &&
    heldCodes.size > 0 &&
    !exams.some((exam) => exam.role === "start");
  if (promoted) exams = exams.map((exam) => ({ ...exam, role: "start" }));

  const items = rawItems
    .filter((item) => !item.superseded)
    .map(({ id, title, summary, codes }) => ({ id, title, summary, codes }));
  if (items.length === 0 && rawItems.length > 0) {
    items.push({
      id: COMPLETED_ITEM_ID,
      title: "You already hold every certification in this track",
      summary:
        "Every certification that follows from your selection is already in it. Pick another certification area if you want to branch out into a new domain.",
      codes: [],
    });
    if (!seenJumps.has(COMPLETED_JUMP_STEP)) {
      seenJumps.add(COMPLETED_JUMP_STEP);
      jumps.push({
        label: "Explore another certification area",
        to: COMPLETED_JUMP_STEP,
      });
    }
    if (!seenHrefs.has("/certs/")) {
      seenHrefs.add("/certs/");
      links.push({ label: "Browse all certification exams", href: "/certs/" });
    }
  }

  return { items, exams, heldCodes, promoted, links, jumps };
}

/**
 * The heading of a combined result and the label over its primary exams. A visitor who holds certifications is
 * shown what comes next, not "core exams"; when all of that is held too, the exams that were optional are offered
 * as what they are; when nothing is left, the heading says so.
 * @param {{ items: { id: string }[], heldCodes: { size: number }, promoted: boolean }} merged a result of mergeResultSpecs
 * @param {number} coreCount how many primary exams the result shows
 */
export function combinedLabels(merged, coreCount) {
  const several = coreCount > 1;
  const held = merged.heldCodes.size > 0;
  const completed = merged.items.some((item) => item.id === COMPLETED_ITEM_ID);
  return {
    heading: completed
      ? "No further exams for your certifications"
      : held
        ? "Next steps after your certifications"
        : "Recommended certifications for your selections",
    core: merged.promoted
      ? several
        ? "More exams to consider"
        : "Another exam to consider"
      : held
        ? several
          ? "Recommended next exams"
          : "Recommended next exam"
        : several
          ? "Core exams for your selections"
          : "Start here",
  };
}

/**
 * The wizard frames read from `history.state` or the session, or null when they cannot be trusted: not a list,
 * an id the page no longer has after a new deploy, a combined frame without two results, a first frame that is
 * not the start.
 * @param {unknown} frames
 * @param {string} start
 * @param {{ has(id: string): boolean }} knownPanels
 * @param {{ has(id: string): boolean }} knownResults
 */
export function validFrames(frames, start, knownPanels, knownResults) {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  const clean = [];
  for (const frame of frames) {
    if (!frame || typeof frame !== "object") return null;
    const { current, queue, results, visitedSteps, selected, label } = frame;
    const combined = current === COMBINED_PANEL_ID;
    if (!combined && !knownPanels.has(current)) return null;
    if (!Array.isArray(queue) || !Array.isArray(results)) return null;
    if (queue.some((id) => !knownPanels.has(id) || knownResults.has(id)))
      return null;
    if (results.some((id) => !knownResults.has(id))) return null;
    if (combined && results.length < 2) return null;
    if (knownResults.has(current) && !results.includes(current)) return null;
    clean.push({
      current,
      queue: [...queue],
      results: [...results],
      visitedSteps: Array.isArray(visitedSteps)
        ? visitedSteps.filter(
            (id) => typeof id === "string" && knownPanels.has(id),
          )
        : [start],
      selected: Array.isArray(selected)
        ? selected.filter((n) => Number.isInteger(n) && n >= 0)
        : [],
      label: typeof label === "string" ? label : "",
    });
  }
  return clean[0].current === start ? clean : null;
}

/**
 * Infers all steps visited along the shortest answer paths from `start` to each result in `resultIds`,
 * so shared multi-result URLs (`#roadmap-r-one+r-two`) suppress jump links to steps already behind those results.
 * @param {Map<string, { to: string, label: string }[]>} edges
 * @param {string} start
 * @param {string[]} resultIds
 * @param {{ has(id: string): boolean }} knownSingle
 * @param {{ has(id: string): boolean }} stepIds
 * @returns {string[]}
 */
export function visitedStepsForResults(
  edges,
  start,
  resultIds,
  knownSingle,
  stepIds,
) {
  const visited = [start];
  const seen = new Set([start]);
  for (const id of resultIds) {
    for (const item of trailTo(edges, start, id, knownSingle)) {
      if (stepIds.has(item.id) && !seen.has(item.id)) {
        seen.add(item.id);
        visited.push(item.id);
      }
    }
  }
  return visited;
}

/**
 * The prerequisite sections of the Expert exams in `coreCodes`: one for every Expert whose prerequisite the
 * visitor does not hold. `kind` says what Microsoft asks for: "certification" is an active certification of one
 * of the exams, "exam" a pass in one of them. A prerequisite that is itself among the core exams, or that the
 * section of an earlier Expert shows (AZ-104 for AZ-305 and AZ-401), is named instead of repeated as a card.
 * The holder of an Expert certification with a single prerequisite counts as holding that prerequisite
 * (heldWithImplied).
 * @param {string[]} coreCodes
 * @param {Prerequisites} prereqMap
 * @param {Iterable<string>} [heldCodes]
 */
export function buildPrerequisiteGroups(
  coreCodes,
  prereqMap,
  heldCodes = new Set(),
) {
  const coreSet = new Set(coreCodes);
  const heldSet = heldWithImplied(heldCodes, prereqMap);
  const groups = [];
  const shown = new Set();
  for (const code of coreCodes) {
    const req = prereqMap?.[code];
    if (!req || !Array.isArray(req.hubExams)) continue;
    const targetName = req.certTitle ?? `the ${code} Expert certification`;
    if (req.hubExams.length === 0) {
      // no exam to show: the only prerequisite is being retired, and the note names it
      if (req.otherNote)
        groups.push({
          expert: code,
          label: `Prerequisite for ${targetName}`,
          summary: `To earn ${targetName}, you must hold an active prerequisite certification.`,
          exams: [],
          otherNote: req.otherNote,
        });
      continue;
    }
    if (req.hubExams.some((p) => heldSet.has(p))) continue;
    const byExam = req.kind === "exam";
    const inCore = req.hubExams.filter((p) => coreSet.has(p));
    const satisfiedBy =
      inCore.length > 0 ? inCore : req.hubExams.filter((p) => shown.has(p));
    if (satisfiedBy.length > 0) {
      const where = inCore.length > 0 ? "in your core exams above" : "above";
      groups.push({
        expert: code,
        label: `Prerequisite for ${targetName}`,
        summary: byExam
          ? `Passing ${satisfiedBy.join(" or ")} (${where}) meets the exam prerequisite for ${targetName}.`
          : `Holding an active certification from ${satisfiedBy.join(" or ")} (${where}) satisfies the prerequisite for ${targetName} — keep it renewed, as an expired certification is not eligible.`,
        exams: [],
      });
      continue;
    }
    for (const exam of req.hubExams) shown.add(exam);
    const multiple = req.hubExams.length > 1 || Boolean(req.otherNote);
    const which = multiple
      ? "at least one of the exams below"
      : "the exam below";
    groups.push({
      expert: code,
      label: `Prerequisite for ${targetName}${multiple ? (byExam ? " (pass one)" : " (hold one active)") : ""}`,
      summary: byExam
        ? `To earn ${targetName}, you must also pass ${which}:`
        : multiple
          ? `To earn ${targetName}, you must hold an active certification associated with at least one of the exams below. Passing an exam alone is not enough if you let its certification expire — the prerequisite certification must be active to qualify:`
          : `To earn ${targetName}, you must hold the active certification associated with the exam below. Passing the exam alone is not enough if you let its certification expire — the prerequisite certification must be active to qualify:`,
      exams: req.hubExams,
      ...(req.otherNote ? { otherNote: req.otherNote } : {}),
    });
  }
  return groups;
}

/** The level from which an optional step of a combined result folds into "More options" (3 "Fits your interest"). */
export const FOLD_LEVEL = 3;

/**
 * The optional exams of a combined result, split for showing: those below FOLD_LEVEL (or without a level, as in
 * a hand-written result) stay cards, and the rest fold into a compact "More options" list, ordered by level, each
 * with the interest it is for (from the first held exam whose next steps list it) or else its level's name.
 * @param {{ code: string, level?: number }[]} optional
 * @param {Record<string, { level?: number, label?: string, steps?: { exam: string, interest?: string }[], after?: { level?: number, label?: string, steps?: { exam: string, interest?: string }[] }[] }>} nextStepsMap
 * @param {Iterable<string>} held the exams the visitor holds, in the order they chose them
 * @returns {{ cards: string[], more: { exam: string, level: number, interest?: string, levelName?: string }[] }}
 */
export function foldOptional(optional, nextStepsMap, held = []) {
  const heldList = [...held];
  const levelNames = new Map();
  for (const entry of Object.values(nextStepsMap ?? {}))
    for (const stage of [entry, ...(entry.after ?? [])])
      if (stage.level && stage.label && !levelNames.has(stage.level))
        levelNames.set(stage.level, stage.label);
  const interestOf = (code) => {
    for (const from of heldList) {
      const entry = nextStepsMap?.[from];
      const step = [entry, ...(entry?.after ?? [])]
        .flatMap((stage) => stage?.steps ?? [])
        .find((item) => item.exam === code && item.interest);
      if (step) return step.interest;
    }
    return undefined;
  };
  const cards = [];
  const more = [];
  for (const exam of optional) {
    if (!exam.level || exam.level < FOLD_LEVEL) {
      cards.push(exam.code);
      continue;
    }
    const interest = interestOf(exam.code);
    const levelName = levelNames.get(exam.level);
    more.push({
      exam: exam.code,
      level: exam.level,
      ...(interest ? { interest } : levelName ? { levelName } : {}),
    });
  }
  more.sort((a, b) => a.level - b.level);
  return { cards, more };
}

/**
 * Why each of some exams follows an exam: the text of the relationship (nextSteps built from
 * src/data_files/cert-relations.json), for the exams of `codes` that have one, in their order, with what to
 * take first (`first`) when the step has such advice and the visitor does not hold what it names, and the
 * interest the step is for (`interest`) when the relationship names one.
 * @param {Record<string, { steps?: { exam: string, text: string, interest?: string, first?: { exams: string[], any: boolean, text: string } }[], after?: { steps?: { exam: string, text: string, interest?: string, first?: { exams: string[], any: boolean, text: string } }[] }[] }>} nextStepsMap
 * @param {string} from
 * @param {string[]} codes
 * @param {Iterable<string>} [held] the exams the visitor holds
 * @returns {{ exam: string, text: string, interest?: string, first?: string }[]}
 */
export function stepNotes(nextStepsMap, from, codes, held = []) {
  const entry = nextStepsMap?.[from];
  if (!entry) return [];
  const heldSet = new Set(held);
  const steps = new Map();
  for (const step of [
    ...(entry.steps ?? []),
    ...(entry.after ?? []).flatMap((stage) => stage.steps ?? []),
  ])
    if (!steps.has(step.exam)) steps.set(step.exam, step);
  // what to take first, unless the visitor holds it already (one of them, when one is enough)
  const firstOf = (step) => {
    const first = step.first;
    if (!first) return undefined;
    const met = first.any
      ? first.exams.some((code) => heldSet.has(code))
      : first.exams.every((code) => heldSet.has(code));
    return met ? undefined : first.text;
  };
  return codes
    .filter((code) => steps.has(code))
    .map((code) => {
      const step = steps.get(code);
      const first = firstOf(step);
      return {
        exam: code,
        text: step.text,
        ...(step.interest ? { interest: step.interest } : {}),
        ...(first ? { first } : {}),
      };
    });
}

/**
 * The sentence that introduces a stage of next steps when `count` of its exams are shown. A stage built from the
 * relationships has one for a single exam and one for several (`leads`): a panel leaves out the exams that the
 * visitor holds or already sees, and the certification poster puts the stages of several certifications together.
 * @param {{ summary?: string, leads?: string[] }} stage
 * @param {number} count
 * @returns {string | undefined}
 */
export const stageLead = ({ summary, leads }, count) =>
  leads?.[count > 1 ? 1 : 0] ?? summary;

/**
 * The per-exam "Next steps" tabs under the core exams of a single or combined result: for each core exam its
 * entry of `nextSteps`, without the exams already on the screen and without a fundamentals exam the visitor has
 * outgrown. An Expert exam gets no tab: what its holders take next is for the held-certification planner.
 * The text of a stage is written for everyone, so it is left out when it names an exam this visitor holds
 * (the cards under it are already without that exam).
 * @param {string[]} coreCodes
 * @param {{ has(code: string): boolean }} alreadyShownCodes
 * @param {NextSteps} nextStepsMap
 * @param {{ visitedSteps?: string[], heldCodes?: Iterable<string>, tiers?: ExamTiers }} [options]
 */
export function buildNextStepTabs(
  coreCodes,
  alreadyShownCodes,
  nextStepsMap,
  { visitedSteps = [], heldCodes = [], tiers = {} } = {},
) {
  const visited = new Set(visitedSteps);
  const held = new Set(heldCodes);
  const offered = (target) =>
    !alreadyShownCodes.has(target) &&
    !isRedundantFundamentals(target, held, nextStepsMap, tiers);
  const forVisitor = (text) =>
    text && ![...held].some((code) => text.includes(code)) ? text : undefined;
  const tabs = [];
  for (const code of coreCodes) {
    if (tiers[code] === "expert") continue;
    const entry = nextStepsMap?.[code];
    if (!entry) continue;
    const exams = (entry.exams ?? []).filter(offered);
    const after = (entry.after ?? []).flatMap((group) => {
      const groupExams = (group.exams ?? []).filter(offered);
      const groupSummary = forVisitor(stageLead(group, groupExams.length));
      return groupExams.length > 0
        ? [
            {
              label: group.label,
              ...(groupSummary ? { summary: groupSummary } : {}),
              exams: groupExams,
            },
          ]
        : [];
    });
    if (exams.length === 0 && after.length === 0) continue;
    if (exams.length === 0) {
      // nothing of the first stage is left: the next one takes its place, with its own text
      const [first, ...restAfter] = after;
      tabs.push({
        code,
        label: first.label,
        ...(first.summary ? { summary: first.summary } : {}),
        exams: first.exams,
        ...(restAfter.length > 0 ? { after: restAfter } : {}),
        ...(entry.to && !visited.has(entry.to.step) ? { to: entry.to } : {}),
      });
      continue;
    }
    const stageLabel =
      entry.label || after.length > 0
        ? (entry.label ?? "Role-based exams")
        : undefined;
    const summary = forVisitor(stageLead(entry, exams.length));
    tabs.push({
      code,
      ...(stageLabel ? { label: stageLabel } : {}),
      ...(summary ? { summary } : {}),
      exams,
      ...(after.length > 0 ? { after } : {}),
      ...(entry.to && !visited.has(entry.to.step) ? { to: entry.to } : {}),
    });
  }
  return tabs;
}
