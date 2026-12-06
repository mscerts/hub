// The navigation rules of the certification roadmap wizard (src/components/CertRoadmap.astro), kept apart from
// the component so a test can run them: which step an address names, whether a saved trail can be trusted, and the
// shortest trail to a step. Nothing here touches the document, and nothing here imports node modules (the browser
// bundles this file).

const LEGACY_STEP_REDIRECTS = {
  "devops-prereq": "r-devops",
  "r-devops-prereq": "r-devops",
  "arch-azure-prereq": "r-arch-azure",
  "r-arch-azure-prereq": "r-arch-azure",
  "arch-security-prereq": "r-arch-security",
  "r-arch-security-prereq": "r-arch-security",
  "arch-ai-prereq": "r-arch-ai",
  "r-arch-ai-dynamics": "r-arch-ai",
  "r-arch-ai-power": "r-arch-ai",
  "r-arch-ai-azure": "r-arch-ai",
  "sap-prereq": "r-azure-sap",
  "r-azure-sap-prereq": "r-azure-sap",
  "r-renew": "certified-goal",
};

function resolvePanelId(raw, known) {
  if (typeof raw !== "string" || !raw) return null;
  if (known.has(raw)) return raw;
  const redirected =
    raw in LEGACY_STEP_REDIRECTS
      ? LEGACY_STEP_REDIRECTS[
          /** @type {keyof typeof LEGACY_STEP_REDIRECTS} */ (raw)
        ]
      : null;
  return redirected && known.has(redirected) ? redirected : null;
}

/**
 * The step an address (`location.hash`, with or without the `#`) names for a roadmap with this prefix, or null
 * when it names something else. The `-title` id on a panel's heading span (`<prefix>-<step>-title`, used by
 * `aria-labelledby`) is resolved to its panel id too.
 * @param {string} hash
 * @param {string} prefix
 * @param {{ has(id: string): boolean }} known the steps and results of the roadmap
 * @returns {string | null}
 */
export function idFromHash(hash, prefix, known) {
  const text = String(hash ?? "").replace(/^#/, "");
  const lead = `${prefix}-`;
  if (!text.startsWith(lead)) return null;
  const raw = text.slice(lead.length).replace(/-title$/, "");
  return resolvePanelId(raw, known);
}

/**
 * A trail read from the browser's history, or null when it cannot be trusted (not a list, empty, an id the page no
 * longer has after a new deploy, a trail that does not start at `start`).
 * @param {unknown} trail
 * @param {string} start
 * @param {{ has(id: string): boolean }} known
 * @returns {{ id: string, label: string }[] | null}
 */
export function validTrail(trail, start, known) {
  if (!Array.isArray(trail) || trail.length === 0) return null;
  const clean = [];
  for (const item of trail) {
    if (!item) return null;
    const resolved = resolvePanelId(item.id, known);
    if (!resolved) return null;
    const prev = clean[clean.length - 1];
    if (prev && prev.id === resolved) continue;
    clean.push({
      id: resolved,
      label: typeof item.label === "string" ? item.label : "",
    });
  }
  return clean[0].id === start ? clean : null;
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

/**
 * Multiple result ids encoded in a shared address (`#<prefix>-r-one+r-two`), or null when the address does not
 * name two or more known results.
 * @param {string} hash
 * @param {string} prefix
 * @param {{ has(id: string): boolean }} knownResults
 * @returns {string[] | null}
 */
export function resultsFromHash(hash, prefix, knownResults) {
  const text = String(hash ?? "").replace(/^#/, "");
  const lead = `${prefix}-`;
  if (!text.startsWith(lead)) return null;
  const rest = text.slice(lead.length);
  if (!rest.includes("+")) return null;
  const parts = [];
  for (const part of rest.split("+")) {
    const resolved = resolvePanelId(part, knownResults);
    if (!resolved) return null;
    if (!parts.includes(resolved)) parts.push(resolved);
  }
  return parts.length >= 2 ? parts : null;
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

/**
 * Merges two or more result specs into a single deduplicated recommendation view.
 * Exam role precedence is `then > start > optional`: `then` only appears when the visitor explicitly answered that
 * they do not yet hold an expert/specialty prerequisite, while `start` promotes `optional` when an exam is also a
 * primary match for another selected answer.
 * @param {string[]} resultIds
 * @param {Map<string, { title: string, summary: string, exams: { code: string, role: string }[], prereqMet?: string[], link?: { label: string, href: string }, next?: { label: string, to: string } }>} specsById
 * @param {string[]} [visitedSteps]
 */
export function mergeResultSpecs(resultIds, specsById, visitedSteps = []) {
  const items = [];
  /** @type {Map<string, Set<string>>} */
  const rolesByCode = new Map();
  /** @type {Map<string, boolean>} */
  const prereqMetByCode = new Map();
  const links = [];
  const seenHrefs = new Set();
  const jumps = [];
  const seenJumps = new Set(visitedSteps);

  for (const id of resultIds) {
    const spec = specsById.get(id);
    if (!spec) continue;
    const metSet = new Set(spec.prereqMet ?? []);
    const codes = (spec.exams ?? [])
      .filter((exam) => exam.role === "start")
      .map((exam) => exam.code);
    items.push({ id, title: spec.title, summary: spec.summary, codes });
    for (const exam of spec.exams ?? []) {
      if (!rolesByCode.has(exam.code)) rolesByCode.set(exam.code, new Set());
      rolesByCode.get(exam.code)?.add(exam.role);
      if (exam.role === "start") {
        const prev = prereqMetByCode.get(exam.code);
        const curMet = metSet.has(exam.code);
        prereqMetByCode.set(
          exam.code,
          prev === undefined ? curMet : prev && curMet,
        );
      }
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

  const exams = [];
  for (const [code, roles] of rolesByCode.entries()) {
    const role = roles.has("then")
      ? "then"
      : roles.has("start")
        ? "start"
        : "optional";
    exams.push({ code, role });
  }
  const prereqMet = new Set(
    [...prereqMetByCode.entries()]
      .filter(([, met]) => met)
      .map(([code]) => code),
  );
  return { items, exams, prereqMet, links, jumps };
}

/**
 * Validates saved wizard frames from `history.state` against the panels currently on the page.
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
    const resolvedCurrent =
      current === COMBINED_PANEL_ID
        ? COMBINED_PANEL_ID
        : resolvePanelId(current, knownPanels);
    if (!resolvedCurrent) return null;
    if (!Array.isArray(queue) || !Array.isArray(results)) return null;
    const cleanQueue = [];
    const promotedResults = [];
    for (const q of queue) {
      const rq = resolvePanelId(q, knownPanels);
      if (!rq) return null;
      if (knownResults.has(rq)) {
        if (!promotedResults.includes(rq)) promotedResults.push(rq);
      } else if (!cleanQueue.includes(rq)) {
        cleanQueue.push(rq);
      }
    }
    const cleanResults = [...promotedResults];
    for (const r of results) {
      const rr = resolvePanelId(r, knownResults);
      if (rr) {
        if (!cleanResults.includes(rr)) cleanResults.push(rr);
        continue;
      }
      if (
        typeof r === "string" &&
        r in LEGACY_STEP_REDIRECTS &&
        resolvePanelId(r, knownPanels)
      ) {
        continue;
      }
      return null;
    }
    if (
      resolvedCurrent !== COMBINED_PANEL_ID &&
      knownResults.has(resolvedCurrent) &&
      !cleanResults.includes(resolvedCurrent)
    ) {
      cleanResults.push(resolvedCurrent);
    }
    const finalCurrent =
      resolvedCurrent !== COMBINED_PANEL_ID &&
      knownResults.has(resolvedCurrent) &&
      cleanQueue.length === 0 &&
      cleanResults.length >= 2
        ? COMBINED_PANEL_ID
        : resolvedCurrent;
    if (finalCurrent === COMBINED_PANEL_ID && cleanResults.length < 2)
      return null;
    const prev = clean[clean.length - 1];
    if (
      prev &&
      finalCurrent !== COMBINED_PANEL_ID &&
      prev.current === finalCurrent
    ) {
      continue;
    }
    clean.push({
      current: finalCurrent,
      queue: cleanQueue,
      results: cleanResults,
      visitedSteps: Array.isArray(visitedSteps)
        ? visitedSteps.filter(
            (s) => typeof s === "string" && knownPanels.has(s),
          )
        : [start],
      selected: Array.isArray(selected)
        ? selected.filter((n) => Number.isInteger(n) && n >= 0)
        : [],
      label: typeof label === "string" ? label : "",
    });
  }
  return clean.length > 0 && clean[0].current === start ? clean : null;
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
 * Builds prerequisite sections for Expert exams in `coreCodes` whose prerequisite isn't already marked met.
 * If another exam in `coreCodes` already satisfies the prerequisite, returns `satisfiedBy` instead of repeating cards.
 * @param {string[]} coreCodes
 * @param {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string }>} prereqMap
 * @param {{ has(code: string): boolean }} [prereqMetCodes]
 */
export function buildPrerequisiteGroups(
  coreCodes,
  prereqMap,
  prereqMetCodes = new Set(),
) {
  const coreSet = new Set(coreCodes);
  const groups = [];
  for (const code of coreCodes) {
    if (prereqMetCodes.has(code)) continue;
    const req = prereqMap?.[code];
    if (!req || !Array.isArray(req.hubExams) || req.hubExams.length === 0)
      continue;
    const targetName = req.certTitle ?? `the ${code} Expert certification`;
    const satisfiedBy = req.hubExams.filter((p) => coreSet.has(p));
    if (satisfiedBy.length > 0) {
      groups.push({
        expert: code,
        label: `Prerequisite for ${targetName}`,
        summary: `Holding an active certification from ${satisfiedBy.join(" or ")} (in your core exams above) satisfies the prerequisite for ${targetName} — keep it renewed, as an expired certification is not eligible.`,
        exams: [],
      });
      continue;
    }
    const multiple = req.hubExams.length > 1 || Boolean(req.otherNote);
    const label = multiple
      ? `Prerequisite for ${targetName} (hold one active)`
      : `Prerequisite for ${targetName}`;
    const summary = multiple
      ? `To earn ${targetName}, you must hold an active certification associated with at least one of the exams below. Passing an exam alone is not enough if you let its certification expire — the prerequisite certification must be active to qualify:`
      : `To earn ${targetName}, you must hold the active certification associated with the exam below. Passing the exam alone is not enough if you let its certification expire — the prerequisite certification must be active to qualify:`;
    groups.push({
      expert: code,
      label,
      summary,
      exams: req.hubExams,
      ...(req.otherNote ? { otherNote: req.otherNote } : {}),
    });
  }
  return groups;
}

/**
 * Builds the per-core-exam "Next steps" tabs for a single or combined result, omitting any exam already shown in
 * Core (`start`) or `Then take` (`then`) on the same result screen.
 * @param {string[]} coreCodes
 * @param {{ has(code: string): boolean }} alreadyShownCodes
 * @param {Record<string, { label?: string, summary: string, exams: string[], after?: { label: string, summary?: string, exams: string[] }[], to?: { label: string, step: string } }>} nextStepsMap
 * @param {string[]} [visitedSteps]
 */
export function buildNextStepTabs(
  coreCodes,
  alreadyShownCodes,
  nextStepsMap,
  visitedSteps = [],
) {
  const visited = new Set(visitedSteps);
  const tabs = [];
  for (const code of coreCodes) {
    const entry = nextStepsMap?.[code];
    if (!entry) continue;
    const exams = (entry.exams ?? []).filter(
      (target) => !alreadyShownCodes.has(target),
    );
    const after = (entry.after ?? []).flatMap((group) => {
      const groupExams = (group.exams ?? []).filter(
        (target) => !alreadyShownCodes.has(target),
      );
      return groupExams.length > 0
        ? [
            {
              label: group.label,
              ...(group.summary ? { summary: group.summary } : {}),
              exams: groupExams,
            },
          ]
        : [];
    });
    if (exams.length === 0 && after.length === 0) continue;
    const stageLabel =
      exams.length > 0 && (entry.label || after.length > 0)
        ? (entry.label ?? "Role-based exams")
        : undefined;
    tabs.push({
      code,
      ...(stageLabel ? { label: stageLabel } : {}),
      summary: entry.summary,
      exams,
      ...(after.length > 0 ? { after } : {}),
      ...(entry.to && !visited.has(entry.to.step) ? { to: entry.to } : {}),
    });
  }
  return tabs;
}
