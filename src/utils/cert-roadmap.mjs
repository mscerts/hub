import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AREA_BY_PREFIX } from "../../scripts/lib/areas.mjs";
import {
  examStatuses,
  visibleExamStatuses,
} from "../data_files/exam-status.mjs";
import {
  certificationRequirements,
  externalPrerequisites,
} from "../data_files/related-certs.ts";
import {
  buildNextStepTabs,
  buildPrerequisiteGroups,
} from "./cert-roadmap-nav.mjs";

// The certification roadmap (`/certs/guide/roadmap/`) is a decision tree kept in `src/data_files/cert-roadmap.json`:
// `steps` are questions whose answers lead to another step or to a result, and every result names the exams
// to take. Nothing here makes up an exam, an address or a status: a code is turned into the address of the
// hub's own exam page, and `tests/scripts/cert-roadmap.test.mjs` fails when a code has no page or the exam is
// retired or retiring.

/**
 * @typedef {{ label: string, next: string, exclusive?: boolean }} RoadmapAnswer
 * @typedef {{ question: string, help?: string, multi?: boolean, answers: RoadmapAnswer[] }} RoadmapStep
 * @typedef {{ code: string, role: "start" | "then" | "optional" }} RoadmapExam
 * @typedef {{ title: string, summary: string, heldExam?: string, exams: RoadmapExam[], prereqMet?: string[], next?: { label: string, to: string }, link?: { label: string, href: string } }} RoadmapResult
 * @typedef {{ label: string, summary?: string, exams: string[] }} RoadmapNextStage
 * @typedef {{ label?: string, summary: string, exams: string[], after?: RoadmapNextStage[], to?: { label: string, step: string } }} RoadmapExamNext
 * @typedef {{ text: string, href?: string, children?: OutlineItem[] }} OutlineItem
 * @typedef {{ start: string, steps: Record<string, RoadmapStep>, results: Record<string, RoadmapResult>, nextSteps?: Record<string, RoadmapExamNext> }} Roadmap
 */

/**
 * The roadmap of the data file.
 * @returns {Roadmap}
 */
export function readRoadmap(root = process.cwd()) {
  return JSON.parse(
    readFileSync(
      path.resolve(root, "src", "data_files", "cert-roadmap.json"),
      "utf8",
    ),
  );
}

/** The area folder of an exam code, "AZ-104" -> "azure", else undefined. */
export function examAreaOf(code) {
  return AREA_BY_PREFIX[String(code).split("-")[0].toUpperCase()];
}

/** The address of an exam's page on the hub, "AZ-104" -> "/certs/azure/az-104/". */
export function examHref(code) {
  const area = examAreaOf(code);
  if (!area) throw new Error(`No area for exam code ${code}`);
  return `/certs/${area}/${String(code).toLowerCase()}/`;
}

/** The address of the certification map. */
export const CERTIFICATION_MAP_HREF = "/certs/guide/certification-map/";

/**
 * The certification map with a result's exams planned on it: the exams to start with and to take
 * next (each once, in order), without the exam the visitor already holds. The map itself points
 * out a planned certification's missing prerequisite, so the prerequisites are not added here.
 * Undefined when there is no exam to plan.
 * @param {RoadmapExam[]} exams
 * @param {string[]} [held]
 */
export function certificationMapHref(exams, held = []) {
  const skip = new Set(held.map((code) => code.toUpperCase()));
  const codes = [
    ...new Set(
      exams
        .filter((exam) => exam.role === "start" || exam.role === "then")
        .map((exam) => exam.code.toUpperCase())
        .filter((code) => !skip.has(code)),
    ),
  ];
  return codes.length
    ? `${CERTIFICATION_MAP_HREF}?exams=${codes.join(",")}`
    : undefined;
}

/** The id an HTML element of a step or result carries; `prefix` keeps the ids of two roadmaps on one page apart. */
export const panelId = (id, prefix = "roadmap") => `${prefix}-${id}`;

/**
 * The steps and results a roadmap that starts at `start` can reach: through the answers and through the
 * "next" link of a result. A roadmap placed on another page renders only these.
 * @param {Roadmap} roadmap
 * @returns {Set<string>}
 */
export function reachableIds(roadmap, start = roadmap.start) {
  const seen = new Set();
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const step = roadmap.steps[id];
    if (step) for (const answer of step.answers) queue.push(answer.next);
    const result = roadmap.results[id];
    if (result?.next) queue.push(result.next.to);
    if (result && roadmap.nextSteps) {
      for (const exam of result.exams) {
        if (exam.role === "start" && roadmap.nextSteps[exam.code]?.to)
          queue.push(roadmap.nextSteps[exam.code].to.step);
      }
    }
  }
  return seen;
}

/** Every exam code the roadmap names (in results and in per-exam nextSteps), sorted, without repeats. */
export function examCodesOf(roadmap) {
  const codes = new Set();
  for (const result of Object.values(roadmap.results))
    for (const exam of result.exams) codes.add(exam.code);
  for (const [code, entry] of Object.entries(roadmap.nextSteps ?? {})) {
    codes.add(code);
    for (const nextCode of entry.exams ?? []) codes.add(nextCode);
    for (const group of entry.after ?? [])
      for (const afterCode of group.exams ?? []) codes.add(afterCode);
  }
  return [...codes].sort();
}

/**
 * What is wrong with the shape of a roadmap, as a list of sentences (empty when it is sound): answers that lead
 * nowhere, ids used twice, steps or results nothing leads to, a path that loops, a result without exams or link.
 * @param {Roadmap} roadmap
 * @returns {string[]}
 */
export function roadmapProblems(roadmap) {
  const problems = [];
  const { start, steps, results } = roadmap;
  for (const id of Object.keys(steps))
    if (id in results) problems.push(`"${id}" is both a step and a result`);
  if (!(start in steps)) problems.push(`The start "${start}" is not a step`);

  // what the wizard can show from the start: through the answers and the "next" button of a result
  const reached = start in steps ? reachableIds(roadmap) : new Set();
  const visiting = new Set();
  const checked = new Set();
  const visit = (id, trail) => {
    if (id in results) return;
    const step = steps[id];
    if (!step || checked.has(id)) return;
    if (visiting.has(id)) {
      problems.push(`The answers loop: ${[...trail, id].join(" -> ")}`);
      return;
    }
    visiting.add(id);
    for (const answer of step.answers) visit(answer.next, [...trail, id]);
    visiting.delete(id);
    checked.add(id);
  };
  if (start in steps) visit(start, []);
  for (const id of Object.keys(steps)) if (!checked.has(id)) visit(id, []);

  for (const [id, step] of Object.entries(steps)) {
    if (!step.question?.trim()) problems.push(`Step "${id}" has no question`);
    if (step.multi !== undefined && typeof step.multi !== "boolean")
      problems.push(`Step "${id}": multi must be a boolean`);
    if (!Array.isArray(step.answers) || step.answers.length < 2)
      problems.push(`Step "${id}" needs at least two answers`);
    const labels = new Set();
    for (const answer of step.answers ?? []) {
      if (!answer.label?.trim())
        problems.push(`Step "${id}" has an answer without a label`);
      else if (labels.has(answer.label))
        problems.push(`Step "${id}" has the answer "${answer.label}" twice`);
      labels.add(answer.label);
      if (
        answer.exclusive !== undefined &&
        typeof answer.exclusive !== "boolean"
      )
        problems.push(
          `Step "${id}": exclusive on "${answer.label}" must be a boolean`,
        );
      if (answer.exclusive && !step.multi)
        problems.push(
          `Step "${id}": exclusive on "${answer.label}" requires multi: true`,
        );
      if (!(answer.next in steps) && !(answer.next in results))
        problems.push(`Step "${id}": "${answer.next}" does not exist`);
    }
    if (!reached.has(id)) problems.push(`Step "${id}" cannot be reached`);
  }
  for (const [id, result] of Object.entries(results)) {
    if (!result.title?.trim()) problems.push(`Result "${id}" has no title`);
    if (!result.summary?.trim()) problems.push(`Result "${id}" has no summary`);
    if (!reached.has(id)) problems.push(`Result "${id}" cannot be reached`);
    if (!Array.isArray(result.exams)) {
      problems.push(`Result "${id}" has no exams list`);
      continue;
    }
    if (result.exams.length === 0 && !result.link)
      problems.push(`Result "${id}" names no exam and has no link`);
    if (
      result.exams.length > 0 &&
      !result.exams.some((e) => e.role === "start")
    )
      problems.push(`Result "${id}" has no exam to start with`);
    const seen = new Set();
    for (const exam of result.exams) {
      if (!["start", "then", "optional"].includes(exam.role))
        problems.push(
          `Result "${id}": ${exam.code} has the role "${exam.role}"`,
        );
      if (seen.has(exam.code))
        problems.push(`Result "${id}" names ${exam.code} twice`);
      seen.add(exam.code);
      if (!examAreaOf(exam.code))
        problems.push(`Result "${id}": no area for ${exam.code}`);
    }
    if (result.heldExam !== undefined) {
      if (typeof result.heldExam !== "string" || !examAreaOf(result.heldExam))
        problems.push(
          `Result "${id}": heldExam "${result.heldExam}" is not a valid exam code`,
        );
      else if (seen.has(result.heldExam))
        problems.push(
          `Result "${id}": heldExam ${result.heldExam} must not also appear in exams`,
        );
    }
    if (result.prereqMet !== undefined) {
      if (
        !Array.isArray(result.prereqMet) ||
        result.prereqMet.some(
          (code) => typeof code !== "string" || !seen.has(code),
        )
      )
        problems.push(
          `Result "${id}": prereqMet must list exam codes present in exams`,
        );
    }
    if (
      result.link &&
      !/^(https:\/\/\S+|\/certs\/[a-z0-9\-/]+\/(?:#[a-z0-9-]+)?)$/.test(
        result.link.href ?? "",
      )
    )
      problems.push(
        `Result "${id}": the link "${result.link.href}" is not an https address or a lowercase /certs/ path with a trailing slash`,
      );
    if (result.next && !(result.next.to in steps))
      problems.push(`Result "${id}": "${result.next.to}" is not a step`);
  }
  for (const [code, entry] of Object.entries(roadmap.nextSteps ?? {})) {
    if (!examAreaOf(code))
      problems.push(`nextSteps "${code}": no area for ${code}`);
    if (
      entry?.label !== undefined &&
      (typeof entry.label !== "string" || !entry.label.trim())
    )
      problems.push(`nextSteps "${code}" has an empty label`);
    if (!entry?.summary?.trim())
      problems.push(`nextSteps "${code}" has no summary`);
    if (!Array.isArray(entry?.exams) || entry.exams.length === 0) {
      problems.push(`nextSteps "${code}" needs at least one exam`);
      continue;
    }
    const seen = new Set();
    for (const target of entry.exams) {
      if (target === code) problems.push(`nextSteps "${code}" lists itself`);
      if (seen.has(target))
        problems.push(`nextSteps "${code}" lists ${target} twice`);
      seen.add(target);
      if (!examAreaOf(target))
        problems.push(`nextSteps "${code}": no area for ${target}`);
    }
    if (entry.after !== undefined) {
      if (!Array.isArray(entry.after) || entry.after.length === 0) {
        problems.push(`nextSteps "${code}": after must be a non-empty list`);
      } else {
        for (const group of entry.after) {
          if (!group?.label?.trim())
            problems.push(`nextSteps "${code}": after stage has no label`);
          if (!Array.isArray(group?.exams) || group.exams.length === 0) {
            problems.push(
              `nextSteps "${code}": after stage needs at least one exam`,
            );
            continue;
          }
          for (const afterCode of group.exams) {
            if (afterCode === code)
              problems.push(`nextSteps "${code}" after lists itself`);
            if (seen.has(afterCode))
              problems.push(`nextSteps "${code}" lists ${afterCode} twice`);
            seen.add(afterCode);
            if (!examAreaOf(afterCode))
              problems.push(`nextSteps "${code}": no area for ${afterCode}`);
          }
        }
      }
    }
    if (entry.to && (!entry.to.label?.trim() || !(entry.to.step in steps)))
      problems.push(
        `nextSteps "${code}": "${entry.to.step}" is not a valid step`,
      );
  }
  return problems;
}

/**
 * Active Expert certification prerequisites derived from `src/data_files/related-certs.ts`: live non-retiring
 * hub prerequisite codes become `hubExams`, while retiring or uncovered Microsoft Learn prerequisites are
 * summarized in `otherNote`.
 * @returns {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string }>}
 */
export function activePrerequisitesMap(root = process.cwd()) {
  const flagged = new Set(
    Object.values(examStatuses).flatMap((area) =>
      Object.entries(area)
        .filter(([, st]) =>
          ["RETIRED", "RETIRING", "AT RISK", "UPCOMING"].includes(st.text),
        )
        .map(([code]) => code),
    ),
  );
  try {
    const tracker = JSON.parse(
      readFileSync(
        path.resolve(root, "src", "data_files", "retiring-exams.json"),
        "utf8",
      ),
    );
    for (const entry of tracker.exams ?? [])
      if (entry.code) flagged.add(entry.code);
  } catch {
    // ignore missing tracker in synthetic roots
  }
  /** @type {Map<string, string>} */
  const certTitleByExam = new Map();
  try {
    const learn = JSON.parse(
      readFileSync(
        path.resolve(root, "src", "data_files", "learn-exams.json"),
        "utf8",
      ),
    );
    for (const cert of learn.certifications ?? []) {
      for (const examCode of cert.exams ?? []) {
        if (cert.title && !certTitleByExam.has(examCode))
          certTitleByExam.set(examCode, cert.title);
      }
    }
  } catch {
    // ignore missing learn-exams.json in synthetic roots
  }
  const hasLivePage = (code) => {
    const area = examAreaOf(code);
    return (
      Boolean(area) &&
      existsSync(
        path.resolve(root, "src", "content", "docs", area, `${code}.mdx`),
      )
    );
  };
  /** @type {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string }>} */
  const out = {};
  for (const req of certificationRequirements) {
    if (!hasLivePage(req.expert) || flagged.has(req.expert)) continue;
    const hubExams = [];
    const otherLabels = [];
    for (const code of req.prerequisites) {
      if (hasLivePage(code) && !flagged.has(code)) {
        hubExams.push(code);
      } else if (externalPrerequisites[code]) {
        const extName = externalPrerequisites[code].name;
        const fullExt = extName.startsWith("Microsoft")
          ? extName
          : `Microsoft Certified: ${extName}`;
        otherLabels.push(`${fullExt} (${code})`);
      } else if (hasLivePage(code) && flagged.has(code)) {
        const cTitle = certTitleByExam.get(code);
        otherLabels.push(
          cTitle ? `${cTitle} (${code}, retiring)` : `${code} (retiring)`,
        );
      }
    }
    if (hubExams.length === 0) continue;
    const otherList =
      otherLabels.length > 1
        ? `${otherLabels.slice(0, -1).join(", ")} and ${otherLabels.at(-1)}`
        : otherLabels[0];
    const certTitle = certTitleByExam.get(req.expert);
    out[req.expert] = {
      ...(certTitle ? { certTitle } : {}),
      kind: req.kind,
      hubExams: hubExams.sort(),
      ...(otherList
        ? {
            otherNote: `Microsoft also accepts ${otherList} (not recommended as active study pages on this hub).`,
          }
        : {}),
    };
  }
  return out;
}

/**
 * The whole roadmap as one nested list for the Markdown copy of the page: a question, its answers, and under
 * each answer the next question or the exams to take.
 * @param {Roadmap} roadmap
 * @param {(code: string) => string} [describe] the text after an exam code ("Microsoft Azure Administrator")
 * @param {string} [start] the step to start from (default: the start of the roadmap)
 * @param {string} [root]
 * @returns {OutlineItem[]}
 */
export function roadmapOutline(
  roadmap,
  describe = () => "",
  start = roadmap.start,
  root = process.cwd(),
) {
  const prereqMap = activePrerequisitesMap(root);
  const writtenNext = new Set();
  const examLine = (code, prefix = "") => {
    const detail = describe(code);
    return {
      text: `${prefix}${code}${detail ? `: ${detail}` : ""}`,
      href: examHref(code),
    };
  };
  const result = (id) => {
    const item = roadmap.results[id];
    const startCodes = item.exams
      .filter((exam) => exam.role === "start")
      .map((exam) => exam.code);
    const shownCodes = new Set(
      item.exams
        .filter((exam) => exam.role === "start" || exam.role === "then")
        .map((exam) => exam.code),
    );
    if (item.heldExam) shownCodes.add(item.heldExam);
    const prereqByExpert = new Map(
      buildPrerequisiteGroups(
        startCodes,
        prereqMap,
        new Set(item.prereqMet ?? []),
        item.heldExam ? [item.heldExam] : [],
      ).map((group) => [group.expert, group]),
    );
    const nextByCode = new Map(
      buildNextStepTabs(startCodes, shownCodes, roadmap.nextSteps ?? {}).map(
        (tab) => [tab.code, tab],
      ),
    );
    const lines = [{ text: `${item.title}: ${item.summary}` }];
    for (const exam of item.exams) {
      const prefix =
        exam.role === "optional"
          ? "Optional: "
          : exam.role === "then"
            ? "Then: "
            : "";
      const node = examLine(exam.code, prefix);
      const children = [];
      const prereq =
        exam.role === "start" ? prereqByExpert.get(exam.code) : undefined;
      if (prereq) {
        const prereqChildren = prereq.exams.map((code) => examLine(code));
        if (prereq.otherNote) prereqChildren.push({ text: prereq.otherNote });
        children.push({
          text: `${prereq.label}: ${prereq.summary}`,
          ...(prereqChildren.length > 0 ? { children: prereqChildren } : {}),
        });
      }
      const tab = exam.role === "start" ? nextByCode.get(exam.code) : undefined;
      if (tab) {
        if (writtenNext.has(exam.code)) {
          children.push({
            text: `(next steps after ${exam.code} are listed above)`,
          });
        } else {
          writtenNext.add(exam.code);
          if (tab.exams.length > 0) {
            children.push({
              text: `${tab.label ?? "Next steps"}: ${tab.summary}`,
              children: tab.exams.map((code) => examLine(code)),
            });
          }
          for (const group of tab.after ?? []) {
            children.push({
              text: group.summary
                ? `${group.label}: ${group.summary}`
                : group.label,
              children: group.exams.map((code) => examLine(code)),
            });
          }
        }
      }
      if (children.length > 0) node.children = children;
      lines.push(node);
    }
    if (item.link) lines.push({ text: item.link.label, href: item.link.href });
    if (item.next)
      lines.push({
        text: `${item.next.label} Continue with: ${roadmap.steps[item.next.to]?.question ?? item.next.to}`,
      });
    return lines;
  };
  if (!(start in roadmap.steps))
    throw new Error(`The roadmap has no step "${start}" to start from`);
  // A question several answers lead to is written out once, at its shallowest answer-depth from `start`
  // (so `pro-area` sits directly under its top-level answer rather than deeper inside `some-start`).
  const minDepth = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift();
    const nextDepth = (minDepth.get(id) ?? 0) + 1;
    for (const answer of roadmap.steps[id]?.answers ?? []) {
      if (answer.next in roadmap.steps && !minDepth.has(answer.next)) {
        minDepth.set(answer.next, nextDepth);
        queue.push(answer.next);
      }
    }
  }
  const written = new Set();
  const step = (id, depth) => {
    const item = roadmap.steps[id];
    if (written.has(id))
      return { text: `${item.question} (the answers are listed above)` };
    if (depth > (minDepth.get(id) ?? depth))
      return { text: `${item.question} (the answers are listed below)` };
    written.add(id);
    return {
      text: item.question,
      children: [
        ...(item.multi ? [{ text: "Select all that apply." }] : []),
        ...(item.help ? [{ text: `Note: ${item.help}` }] : []),
        ...item.answers.map((answer) => ({
          text: answer.label,
          children:
            answer.next in roadmap.results
              ? result(answer.next)
              : [step(answer.next, depth + 1)],
        })),
      ],
    };
  };
  return [step(start, 0)];
}

/** Status labels appended in text/Markdown outlines and surfaced on roadmap cards. */
export const ROADMAP_STATUS_WORDS = {
  BETA: "beta",
  NEW: "new",
};

/** Flat map of visible exam statuses keyed by exam code (`{ text, variant }`). */
export function activeRoadmapStatuses(today = new Date()) {
  return Object.assign({}, ...Object.values(visibleExamStatuses(today)));
}

/**
 * The name and the badge of an exam as the exam page gives them, "Microsoft Azure Administrator",
 * "Administering Microsoft 365 and AI Services (new)" or "Designing and Implementing Microsoft Agentic DevOps Solutions (beta)",
 * for the Markdown copy and the MCP bundle. Empty when the page cannot be read.
 * @param {string} code
 * @returns {string}
 */
export function describeExam(code, root = process.cwd(), today = new Date()) {
  const area = examAreaOf(code);
  if (!area) return "";
  let text;
  try {
    text = readFileSync(
      path.resolve(root, "src", "content", "docs", area, `${code}.mdx`),
      "utf8",
    );
  } catch {
    return "";
  }
  const name = /^examName:\s*"?(.*?)"?\s*$/m.exec(text)?.[1] ?? "";
  const status = activeRoadmapStatuses(today)[code]?.text;
  const word = ROADMAP_STATUS_WORDS[status ?? ""];
  return name ? `${name}${word ? ` (${word})` : ""}` : "";
}
