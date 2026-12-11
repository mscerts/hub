import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AREA_BY_PREFIX } from "../../scripts/lib/areas.mjs";
import {
  examStatuses,
  visibleExamStatuses,
} from "../data_files/exam-status.mjs";
import { certificationRequirements } from "../data_files/related-certs.ts";
import {
  buildNextStepTabs,
  buildPrerequisiteGroups,
  heldWithImplied,
} from "./cert-roadmap-nav.mjs";

// The certification roadmap (`/certs/guide/roadmap/`) is a decision tree kept in `src/data_files/cert-roadmap.json`:
// `steps` are questions whose answers lead to another step or to a result, every result names the exams to
// take, and `nextSteps` says what comes after each exam. Nothing here makes up an exam, an address or a status:
// a code is turned into the address of the hub's own exam page, and `tests/scripts/cert-roadmap.test.mjs` fails
// when a code has no page or the exam is retired or retiring.

/**
 * @typedef {{ label: string, next: string, exclusive?: boolean }} RoadmapAnswer
 * @typedef {{ question: string, help?: string, multi?: boolean, answers: RoadmapAnswer[] }} RoadmapStep
 * @typedef {{ code: string, role: "start" | "optional" }} RoadmapExam
 * @typedef {{ title: string, summary: string, heldExam?: string, exams: RoadmapExam[], next?: { label: string, to: string }, link?: { label: string, href: string } }} RoadmapResult
 * @typedef {{ label: string, summary?: string, exams: string[] }} RoadmapNextStage
 * @typedef {{ label?: string, summary: string, exams: string[], after?: RoadmapNextStage[], to?: { label: string, step: string } }} RoadmapExamNext
 * @typedef {{ text: string, href?: string, children?: OutlineItem[] }} OutlineItem
 * @typedef {{ start: string, steps: Record<string, RoadmapStep>, results: Record<string, RoadmapResult>, nextSteps?: Record<string, RoadmapExamNext> }} Roadmap
 */

/** The id of the result for a visitor who holds the certification of an exam, "AZ-104" -> "r-next-az-104". */
export const heldResultId = (code) => `r-next-${String(code).toLowerCase()}`;

/**
 * The roadmap with the results of the held-certification planner added. They are not written in the data file:
 * what comes after an exam is said once, in `nextSteps`, and the result for a visitor who holds that exam's
 * certification (`r-next-<code>`, `heldExam`) is that entry: its first stage are the exams to start with, its
 * later stages the optional ones, its `to` the button to the next question.
 * @param {Roadmap} roadmap
 * @returns {Roadmap}
 */
export function withHeldResults(roadmap) {
  const results = { ...roadmap.results };
  for (const [code, entry] of Object.entries(roadmap.nextSteps ?? {})) {
    const id = heldResultId(code);
    if (id in results)
      throw new Error(
        `cert-roadmap.json: "${id}" is derived from nextSteps and must not be written as a result`,
      );
    results[id] = {
      title: `After ${code}`,
      // an entry's summary introduces its exams; on a panel of its own it is a sentence
      summary: String(entry.summary ?? "").replace(/:\s*$/, "."),
      heldExam: code,
      exams: [
        ...(entry.exams ?? []).map((exam) => ({ code: exam, role: "start" })),
        ...(entry.after ?? []).flatMap((stage) =>
          (stage.exams ?? []).map((exam) => ({ code: exam, role: "optional" })),
        ),
      ],
      // the question an entry points to (a fundamentals exam: "Narrow down your Azure role") is offered to
      // the holders of its certification too
      ...(entry.to
        ? { next: { label: entry.to.label, to: entry.to.step } }
        : {}),
    };
  }
  return { ...roadmap, results };
}

/**
 * The roadmap of the data file, with the results derived from `nextSteps` (withHeldResults).
 * @returns {Roadmap}
 */
export function readRoadmap(root = process.cwd()) {
  return withHeldResults(
    JSON.parse(
      readFileSync(
        path.resolve(root, "src", "data_files", "cert-roadmap.json"),
        "utf8",
      ),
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
 * The certification map with a result's exams planned on it: the exams to start with (each once, in
 * order), without the exams the visitor already holds. The held exams go along as `held=`, so the map
 * marks those certifications as earned and does not ask for them as a missing prerequisite of a
 * planned one (it points out the other missing prerequisites itself, so they are not added here).
 * Undefined when there is no exam to plan.
 * @param {RoadmapExam[]} exams
 * @param {Iterable<string>} [held]
 */
export function certificationMapHref(exams, held = []) {
  const heldCodes = [...new Set([...held].map((code) => code.toUpperCase()))];
  const codes = [
    ...new Set(
      exams
        .filter((exam) => exam.role === "start")
        .map((exam) => exam.code.toUpperCase())
        .filter((code) => !heldCodes.includes(code)),
    ),
  ];
  if (!codes.length) return undefined;
  const heldPart = heldCodes.length
    ? `&held=${heldCodes.sort().join(",")}`
    : "";
  return `${CERTIFICATION_MAP_HREF}?exams=${codes.join(",")}${heldPart}`;
}

/** The id an HTML element of a step or result carries; `prefix` keeps the ids of two roadmaps on one page apart. */
export const panelId = (id, prefix = "roadmap") => `${prefix}-${id}`;

/**
 * The exams of a result as the stages its panel and the Markdown copy show, without the optional exams in
 * `hidden` (the ones a panel shows elsewhere: in a next-steps tab or as a prerequisite). A result of the
 * held-certification planner keeps the stages of its exam's entry of `nextSteps`, with their labels and
 * summaries; any other result has the exams to start with and, if it names any, the optional ones.
 * @param {RoadmapResult} result
 * @param {Record<string, RoadmapExamNext>} [nextSteps]
 * @param {{ has(code: string): boolean }} [hidden]
 * @returns {{ role: "start" | "optional", label?: string, summary?: string, exams: string[] }[]}
 */
export function resultStages(result, nextSteps = {}, hidden = new Set()) {
  const entry = result.heldExam ? nextSteps[result.heldExam] : undefined;
  if (entry)
    return [
      {
        role: "start",
        label:
          entry.label ?? (entry.exams.length > 1 ? "Next exams" : "Next exam"),
        exams: [...entry.exams],
      },
      ...(entry.after ?? []).flatMap((stage) => {
        const exams = stage.exams.filter((code) => !hidden.has(code));
        return exams.length > 0
          ? [
              {
                role: "optional",
                label: stage.label,
                ...(stage.summary ? { summary: stage.summary } : {}),
                exams,
              },
            ]
          : [];
      }),
    ];
  const start = result.exams
    .filter((exam) => exam.role === "start")
    .map((exam) => exam.code);
  const optional = result.exams
    .filter((exam) => exam.role === "optional" && !hidden.has(exam.code))
    .map((exam) => exam.code);
  const startLabel =
    start.length > 1
      ? "Start with one of these"
      : optional.length > 0
        ? "Start here"
        : undefined;
  return [
    ...(start.length > 0
      ? [
          {
            role: "start",
            ...(startLabel ? { label: startLabel } : {}),
            exams: start,
          },
        ]
      : []),
    ...(optional.length > 0
      ? [
          {
            role: "optional",
            label:
              optional.length === 1
                ? "Optional next step"
                : "Optional next steps",
            exams: optional,
          },
        ]
      : []),
  ];
}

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
      if (!["start", "optional"].includes(exam.role))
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

/** A data file of src/data_files as JSON, or `fallback` when it cannot be read (a test's made-up root). */
function readData(root, name, fallback) {
  try {
    return JSON.parse(
      readFileSync(path.resolve(root, "src", "data_files", name), "utf8"),
    );
  } catch {
    return fallback;
  }
}

/** The source of an exam's hub page, or "" when the exam has no live page. */
function readExamPage(code, root) {
  const area = examAreaOf(code);
  if (!area) return "";
  try {
    return readFileSync(
      path.resolve(root, "src", "content", "docs", area, `${code}.mdx`),
      "utf8",
    );
  } catch {
    return "";
  }
}

/**
 * The certification each exam earns, as Microsoft Learn titles it: exam code -> the title of the first
 * certification of `learn-exams.json` (New Exam Monitor) that lists the exam.
 * @returns {Map<string, string>}
 */
export function certificationTitles(root = process.cwd()) {
  const titles = new Map();
  for (const cert of readData(root, "learn-exams.json", {}).certifications ??
    [])
    for (const code of cert.exams ?? [])
      if (cert.title && !titles.has(code)) titles.set(code, cert.title);
  return titles;
}

/** How a card names the tier of its exam. */
export const EXAM_TIER_NAMES = Object.freeze({
  fundamentals: "Fundamentals",
  business: "Business",
  associate: "Associate",
  expert: "Expert",
  specialty: "Specialty",
  "role-based": "Role-based",
});

/**
 * The tier of each exam: Business or Fundamentals when its page links that How to Prepare guide (the hub's own
 * classification, AGENTS.md > How to Prepare LinkCard), else the level the title of its certification ends
 * with (Associate, Expert, Specialty), else "role-based" (GitHub's role-based certifications name no level).
 * @param {Iterable<string>} codes
 * @returns {Record<string, "fundamentals" | "business" | "associate" | "expert" | "specialty" | "role-based">}
 */
export function examTiers(codes, root = process.cwd()) {
  const titles = certificationTitles(root);
  /** @type {Record<string, "fundamentals" | "business" | "associate" | "expert" | "specialty" | "role-based">} */
  const tiers = {};
  for (const code of codes) {
    const page = readExamPage(code, root);
    const level = /\b(associate|expert|specialty)\s*$/i
      .exec(titles.get(code) ?? "")?.[1]
      .toLowerCase();
    tiers[code] = page.includes("/certs/prepare/business/")
      ? "business"
      : page.includes("/certs/prepare/fundamentals/")
        ? "fundamentals"
        : level === "associate" || level === "expert" || level === "specialty"
          ? level
          : "role-based";
  }
  return tiers;
}

/**
 * The prerequisites of the Expert certifications the roadmap can recommend, from `src/data_files/related-certs.ts`.
 * `hubExams` are the prerequisite exams with a live page that is neither retiring nor at risk: they are shown as
 * cards. `otherNote` names what Microsoft accepts besides them: a retiring exam (until its date) and an exam the
 * hub has no page for. A retired prerequisite is left out: it can no longer be earned. `single` marks a
 * certification with one recorded prerequisite: whoever holds it holds that prerequisite too.
 * @returns {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string, single?: true }>}
 */
export function activePrerequisitesMap(
  root = process.cwd(),
  today = new Date(),
) {
  const day = today.toISOString().slice(0, 10);
  const statusOf = new Map(
    Object.values(examStatuses).flatMap((area) =>
      Object.entries(area).map(([code, status]) => [code, status.text]),
    ),
  );
  const retiresOn = new Map(
    (readData(root, "retiring-exams.json", {}).exams ?? [])
      .filter((entry) => entry.code)
      .map((entry) => [entry.code, entry.retirementDate ?? ""]),
  );
  const titles = certificationTitles(root);
  const hasPage = (code, base) => {
    const area = examAreaOf(code);
    return (
      Boolean(area) &&
      existsSync(
        path.resolve(root, "src", "content", base, area, `${code}.mdx`),
      )
    );
  };
  /** "live": a card; "retiring": accepted until its date; "other": accepted, no card; "gone": retired or not out yet. */
  const stateOf = (code) => {
    const status = statusOf.get(code);
    const date = retiresOn.get(code);
    if (status === "RETIRED" || status === "UPCOMING") return "gone";
    if (date !== undefined && date < day) return "gone";
    if (!hasPage(code, "docs"))
      return hasPage(code, "archive") ? "gone" : "other";
    if (status === "RETIRING" || date !== undefined) return "retiring";
    return status === "AT RISK" ? "other" : "live";
  };
  const named = (code) =>
    titles.has(code) ? `${titles.get(code)} (${code})` : code;
  const listed = (labels) =>
    labels.length > 1
      ? `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`
      : labels[0];
  /** @type {Record<string, { certTitle?: string, kind: "exam" | "certification", hubExams: string[], otherNote?: string, single?: true }>} */
  const out = {};
  for (const req of certificationRequirements) {
    if (stateOf(req.expert) !== "live") continue;
    const hubExams = [];
    const retiring = [];
    const other = [];
    for (const code of req.prerequisites) {
      const state = stateOf(code);
      if (state === "live") hubExams.push(code);
      else if (state === "retiring") retiring.push(named(code));
      else if (state === "other") other.push(named(code));
    }
    if (hubExams.length === 0) continue;
    const notes = [
      ...(retiring.length > 0
        ? [
            `Microsoft also accepts ${listed(retiring)} until ${retiring.length > 1 ? "they retire" : "it retires"}.`,
          ]
        : []),
      ...(other.length > 0 ? [`Microsoft also accepts ${listed(other)}.`] : []),
    ];
    const certTitle = titles.get(req.expert);
    out[req.expert] = {
      ...(certTitle ? { certTitle } : {}),
      kind: req.kind,
      hubExams: hubExams.sort(),
      ...(notes.length > 0 ? { otherNote: notes.join(" ") } : {}),
      ...(req.prerequisites.length === 1 ? { single: true } : {}),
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
  const tiers = examTiers(examCodesOf(roadmap), root);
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
    const held = item.heldExam
      ? [...heldWithImplied([item.heldExam], prereqMap)]
      : [];
    const prereqGroups = buildPrerequisiteGroups(startCodes, prereqMap, held);
    const prereqByExpert = new Map(
      prereqGroups.map((group) => [group.expert, group]),
    );
    const prereqExams = prereqGroups.flatMap((group) => group.exams);
    // as on the panel: the stages of the result keep their exams, a tab adds only what they do not show
    const nextByCode = new Map(
      buildNextStepTabs(
        startCodes,
        new Set([
          ...held,
          ...item.exams.map((exam) => exam.code),
          ...prereqExams,
        ]),
        roadmap.nextSteps ?? {},
        { heldCodes: held, tiers },
      ).map((tab) => [tab.code, tab]),
    );
    const lines = [{ text: `${item.title}: ${item.summary}` }];
    const examNode = (code, role) => {
      const node = examLine(
        code,
        role === "optional" && !item.heldExam ? "Optional: " : "",
      );
      const children = [];
      const prereq = role === "start" ? prereqByExpert.get(code) : undefined;
      if (prereq) {
        const prereqChildren = prereq.exams.map((exam) => examLine(exam));
        if (prereq.otherNote) prereqChildren.push({ text: prereq.otherNote });
        children.push({
          text: `${prereq.label}: ${prereq.summary}`,
          ...(prereqChildren.length > 0 ? { children: prereqChildren } : {}),
        });
      }
      const tab = role === "start" ? nextByCode.get(code) : undefined;
      if (tab) {
        if (writtenNext.has(code)) {
          children.push({
            text: `(next steps after ${code} are listed above)`,
          });
        } else {
          writtenNext.add(code);
          if (tab.exams.length > 0) {
            children.push({
              text: tab.summary
                ? `${tab.label ?? "Next steps"}: ${tab.summary}`
                : (tab.label ?? "Next steps"),
              children: tab.exams.map((exam) => examLine(exam)),
            });
          }
          for (const group of tab.after ?? []) {
            children.push({
              text: group.summary
                ? `${group.label}: ${group.summary}`
                : group.label,
              children: group.exams.map((exam) => examLine(exam)),
            });
          }
        }
      }
      if (children.length > 0) node.children = children;
      return node;
    };
    // A result of the held-certification planner is written stage by stage, as its panel shows it; any other
    // result lists its exams directly.
    for (const stage of resultStages(
      item,
      roadmap.nextSteps ?? {},
      new Set(prereqExams),
    )) {
      const nodes = stage.exams.map((code) => examNode(code, stage.role));
      if (item.heldExam)
        lines.push({
          text: stage.summary
            ? `${stage.label}: ${stage.summary}`
            : (stage.label ?? "Next exams"),
          children: nodes,
        });
      else lines.push(...nodes);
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
  const text = readExamPage(code, root);
  if (!text) return "";
  const name = /^examName:\s*"?(.*?)"?\s*$/m.exec(text)?.[1] ?? "";
  const status = activeRoadmapStatuses(today)[code]?.text;
  const word = ROADMAP_STATUS_WORDS[status ?? ""];
  return name ? `${name}${word ? ` (${word})` : ""}` : "";
}
