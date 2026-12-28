import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AREA_BY_PREFIX } from "../../scripts/lib/areas.mjs";
import {
  examStatuses,
  visibleExamStatuses,
} from "../data_files/exam-status.mjs";
import { certificationRequirements } from "../data_files/related-certs.ts";
import { certPosterOverlay } from "../data_files/cert-poster-overlay.mjs";
import { posterRowsByExam } from "./cert-poster.mjs";
import { loadCertPoster } from "./cert-poster-data.mjs";
import { examNextSteps } from "./cert-relations.mjs";
import {
  buildNextStepTabs,
  buildPrerequisiteGroups,
  heldWithImplied,
  stageLead,
  stepNotes,
} from "./cert-roadmap-nav.mjs";
import { UNSURE_LABEL, withOneCertification } from "./cert-roadmap-one.mjs";

// The certification roadmap (`/certs/guide/roadmap/`) is a decision tree kept in `src/data_files/cert-roadmap.json`:
// `steps` are questions whose answers lead to another step or to a result, every result names the exams to
// take, and `nextSteps` says what comes after each exam. `nextSteps` is not written in that file: readRoadmap builds it
// from the relationships in `src/data_files/cert-relations.json` (src/utils/cert-relations.mjs), the same ones the
// Certification Poster uses, and the data file only keeps the buttons to a question (`nextStepButtons`, by exam code).
// The first question chooses between that learning plan and the short route to one certification, which is derived from
// the plan (src/utils/cert-roadmap-one.mjs).
// Nothing here makes up an exam, an address or a status:
// a code is turned into the address of the hub's own exam page, and `tests/scripts/cert-roadmap.test.mjs` fails
// when a code has no page or the exam is retired or retiring.

/**
 * @typedef {{ label: string, next: string, exclusive?: boolean }} RoadmapAnswer
 * @typedef {{ question: string, help?: string, multi?: boolean, one?: boolean, answers: RoadmapAnswer[] }} RoadmapStep
 * @typedef {{ code: string, role: "start" | "optional", level?: number }} RoadmapExam
 * @typedef {{ title: string, summary: string, single?: boolean, list?: boolean, heldExam?: string, exams: RoadmapExam[], ordered?: boolean, next?: { label: string, to: string }, link?: { label: string, href: string } }} RoadmapResult
 * @typedef {{ exam: string, text: string, interest?: string, first?: { exams: string[], any: boolean, firm: boolean, text: string } }} RoadmapStepNote
 * @typedef {{ label: string, level?: number, summary?: string, leads?: string[], exams: string[], steps?: RoadmapStepNote[] }} RoadmapNextStage
 * @typedef {{ label?: string, level?: number, summary: string, leads?: string[], exams: string[], steps?: RoadmapStepNote[], after?: RoadmapNextStage[], to?: { label: string, step: string } }} RoadmapExamNext
 * @typedef {{ text: string, href?: string, children?: OutlineItem[] }} OutlineItem
 * @typedef {{ start: string, planStart?: string, steps: Record<string, RoadmapStep>, results: Record<string, RoadmapResult>, nextSteps?: Record<string, RoadmapExamNext> }} Roadmap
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
      // an entry's summary introduces its exams; on a panel of its own it is a sentence (an entry built from
      // the relationships introduces only its first level, so the panel says what the stages are)
      summary: entry.level
        ? `What usually comes after ${code}, the most recommended first.`
        : String(entry.summary ?? "").replace(/:\s*$/, "."),
      heldExam: code,
      // each exam keeps the level of its stage, so a combined result can sort several entries by level
      exams: [
        ...(entry.exams ?? []).map((exam) => ({
          code: exam,
          role: "start",
          ...(entry.level ? { level: entry.level } : {}),
        })),
        ...(entry.after ?? []).flatMap((stage) =>
          (stage.exams ?? []).map((exam) => ({
            code: exam,
            role: "optional",
            ...(stage.level ? { level: stage.level } : {}),
          })),
        ),
      ],
      // the question an entry points to (a fundamentals exam: "Narrow down your Azure role") is offered to
      // the holders of its certification too
      ...(entry.to
        ? { next: { label: entry.to.label, to: entry.to.step } }
        : {}),
    };
  }
  // a certification whose path ends (nothing comes after it in the relationships, like GH-500 or AB-100) still
  // has a result for its holders, so the planner can offer it: it says so and links the certification poster
  for (const step of Object.values(roadmap.steps ?? {}))
    for (const answer of step.answers ?? []) {
      const code = /^r-next-(.+)$/.exec(answer.next)?.[1]?.toUpperCase();
      if (!code || answer.next in results) continue;
      results[answer.next] = {
        title: `After ${code}`,
        summary: `Nothing usually comes after ${code} on the hub's map of certifications: it is where this path ends. To broaden, pick another area, or see every certification on the poster.`,
        heldExam: code,
        exams: [],
        link: {
          label: "See every certification on the poster",
          href: CERTIFICATION_POSTER_HREF,
        },
      };
    }
  return { ...roadmap, results };
}

/**
 * The relationships between certifications (src/data_files/cert-relations.json), parsed.
 * @returns {{ levels: Record<string, { name: string, short?: string, meaning?: string, lead?: { one: string, plural?: string } }>, relations: object[] }}
 */
export function readRelations(root = process.cwd()) {
  return JSON.parse(
    readFileSync(
      path.resolve(root, "src", "data_files", "cert-relations.json"),
      "utf8",
    ),
  );
}

/**
 * The roadmap of the data file, with `nextSteps` built from the relationships (examNextSteps, with the
 * file's `nextStepButtons`) and the results derived from them (withHeldResults).
 * @returns {Roadmap}
 */
export function readRoadmap(root = process.cwd()) {
  const { oneCertification, ...plan } = readPlanFile(root);
  return withOneCertification(planOf(plan, root), oneCertification, {
    titles: certificationTitles(root),
    experts: new Set(Object.keys(activePrerequisitesMap(root))),
  });
}

/**
 * The learning plan alone, without the first question and the short route to one certification.
 * @returns {Roadmap}
 */
export function readPlan(root = process.cwd()) {
  const { oneCertification: _short, ...plan } = readPlanFile(root);
  return planOf(plan, root);
}

function readPlanFile(root) {
  return JSON.parse(
    readFileSync(
      path.resolve(root, "src", "data_files", "cert-roadmap.json"),
      "utf8",
    ),
  );
}

function planOf({ nextStepButtons, ...file }, root) {
  const nextSteps = examNextSteps(
    readRelations(root),
    loadCertPoster(root).certifications,
    nextStepButtons ?? {},
  );
  return withHeldResults(
    withTitles({ ...file, nextSteps }, certificationTitles(root)),
  );
}

/**
 * Names each result that has no title of its own after the certification it leads to: the one its last exam
 * to start with earns, as Microsoft Learn titles it. So a certification Learn renames is renamed on the roadmap at the
 * next build. A result nothing names is left without a title, which roadmapProblems reports.
 * @param {Roadmap} roadmap
 * @param {Map<string, string>} titles
 * @returns {Roadmap}
 */
export function withTitles(roadmap, titles) {
  const results = Object.entries(roadmap.results).map(([id, result]) => {
    const last = result.exams.filter((exam) => exam.role === "start").at(-1);
    const title = result.title ?? titles.get(last?.code ?? "") ?? "";
    return [id, { ...result, title }];
  });
  return { ...roadmap, results: Object.fromEntries(results) };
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

/** The address of the certification poster. */
export const CERTIFICATION_POSTER_HREF = "/certs/guide/certification-poster/";

/**
 * The certification poster with a result's exams planned on it: the exams to start with (each once, in
 * order), without the exams the visitor already holds. The held exams go along as `held=`, so the poster
 * marks those certifications as earned and does not ask for them as a missing prerequisite of a
 * planned one (it points out the other missing prerequisites itself, so they are not added here).
 * Undefined when there is no exam to plan.
 * @param {RoadmapExam[]} exams
 * @param {Iterable<string>} [held]
 */
export function certificationPosterHref(exams, held = []) {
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
  return `${CERTIFICATION_POSTER_HREF}?exams=${codes.join(",")}${heldPart}`;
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
        // an entry built from the relationships introduces its first level like the later ones
        ...(entry.level && entry.summary ? { summary: entry.summary } : {}),
        exams: [...entry.exams],
      },
      ...(entry.after ?? []).flatMap((stage) => {
        const exams = stage.exams.filter((code) => !hidden.has(code));
        const summary = stageLead(stage, exams.length);
        return exams.length > 0
          ? [
              {
                role: "optional",
                label: stage.label,
                ...(summary ? { summary } : {}),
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
  // `ordered`: the exams to start with are taken one after another (a gateway exam, then the exam behind it)
  const startLabel =
    start.length > 1
      ? result.ordered
        ? "Take these in order"
        : "Start with one of these"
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
    if (result.ordered !== undefined && result.ordered !== true)
      problems.push(`Result "${id}": ordered must be true or left out`);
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
    // the button of a one-certification result leads to the plan's result, any other to a question
    if (
      result.next &&
      !(result.next.to in (result.single && !result.list ? results : steps))
    )
      problems.push(
        `Result "${id}": "${result.next.to}" is not a ${result.single && !result.list ? "result" : "step"}`,
      );
    if (result.single && !result.list && result.exams.length !== 1)
      problems.push(`Result "${id}" must name exactly one certification`);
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
const examNameOf = (page) =>
  /^examName:\s*"?(.*?)"?\s*$/m.exec(page)?.[1] ?? "";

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
 * The certification each exam earns, as Microsoft Learn names it: of the certifications of `learn-exams.json` (New Exam
 * Monitor) that list the exam, the one with the fewest exams, so that MO-110 has the name of its own certification and
 * not of the combined one it counts toward too.
 * @returns {Map<string, string>}
 */
export function certificationTitles(root = process.cwd()) {
  const titles = new Map();
  const certifications = (
    readData(root, "learn-exams.json", {}).certifications ?? []
  ).map(({ slug, title, exams }) => ({
    title,
    exams: certPosterOverlay.exams?.[slug] ?? exams ?? [],
  }));
  for (const { title, exams } of certifications.sort(
    (a, b) => a.exams.length - b.exams.length,
  ))
    for (const code of exams)
      if (title && !titles.has(code)) titles.set(code, title);
  return titles;
}

/** How a card names the tier of its exam. */
export const EXAM_TIER_NAMES = Object.freeze({
  fundamentals: "Fundamentals",
  business: "Business",
  associate: "Associate",
  expert: "Expert",
  specialty: "Specialty",
});

/**
 * The tier of each exam, as the certification poster shows it: the poster row of the first live certification
 * that lists the exam (posterRowsByExam in src/utils/cert-poster.mjs). One classifier for both pages; the poster's
 * tests check it against the How to Prepare card of every exam page. An exam that is on no certification of
 * the poster (the poster's own tests fail for a live exam page like that) is shown as Associate.
 * @param {Iterable<string>} codes
 * @returns {Record<string, "fundamentals" | "business" | "associate" | "expert" | "specialty">}
 */
export function examTiers(codes, root = process.cwd()) {
  const rows = posterRowsByExam(
    loadCertPoster(root).certifications,
    certPosterOverlay,
  );
  /** @type {Record<string, "fundamentals" | "business" | "associate" | "expert" | "specialty">} */
  const tiers = {};
  for (const code of codes)
    tiers[code] = /** @type {any} */ (rows.get(code) ?? "associate");
  return tiers;
}

/**
 * The prerequisites of the Expert certifications the roadmap can recommend, from `src/data_files/related-certs.ts`.
 * `hubExams` are the prerequisite exams with a live page that is neither retiring nor at risk: they are shown as
 * cards. `otherNote` names what Microsoft accepts besides them: a retiring exam (until its date) and an exam the
 * hub has no page for; it is all there is while the only prerequisite is being retired and its successor is not
 * recorded yet. A retired prerequisite is left out: it can no longer be earned. `single` marks a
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
    if (["RETIRED", "UPCOMING", "POTENTIAL"].includes(status)) return "gone";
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
    if (hubExams.length + retiring.length + other.length === 0) continue;
    const accepts = hubExams.length > 0 ? "also accepts" : "accepts";
    const notes = [
      ...(retiring.length > 0
        ? [
            `Microsoft ${accepts} ${listed(retiring)} until ${retiring.length > 1 ? "they retire" : "it retires"}.`,
          ]
        : []),
      ...(other.length > 0
        ? [
            `Microsoft ${retiring.length > 0 ? "also accepts" : accepts} ${listed(other)}.`,
          ]
        : []),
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
 * @param {string} [after] for a copy that has to stay short: the sentence to write in place of what comes after
 *   an exam, which is two thirds of the list. It stands where someone says which certifications they hold.
 * @returns {OutlineItem[]}
 */
export function roadmapOutline(
  roadmap,
  describe = () => "",
  start = roadmap.start,
  root = process.cwd(),
  after = "",
) {
  const prereqMap = activePrerequisitesMap(root);
  const tiers = examTiers(examCodesOf(roadmap), root);
  const writtenNext = new Set();
  let hasBeta = false;
  const examLine = (code, prefix = "") => {
    const detail = describe(code);
    hasBeta ||= detail.endsWith(`(${ROADMAP_STATUS_WORDS.BETA})`);
    return {
      text: `${prefix}${code}${detail ? `: ${detail}` : ""}`,
      href: examHref(code),
    };
  };
  // an exam that follows another, with the text of their relationship under it
  const nextLine = (from, code) => {
    const line = examLine(code);
    const [note] = stepNotes(roadmap.nextSteps ?? {}, from, [code]);
    return note ? { ...line, children: [{ text: note.text }] } : line;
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
      // a result of the planner: why the exam follows the one the visitor holds
      if (item.heldExam)
        for (const note of stepNotes(roadmap.nextSteps ?? {}, item.heldExam, [
          code,
        ]))
          children.push({ text: note.text });
      const prereq = role === "start" ? prereqByExpert.get(code) : undefined;
      if (prereq) {
        const prereqChildren = prereq.exams.map((exam) => examLine(exam));
        if (prereq.otherNote) prereqChildren.push({ text: prereq.otherNote });
        children.push({
          text: `${prereq.label}: ${prereq.summary}`,
          ...(prereqChildren.length > 0 ? { children: prereqChildren } : {}),
        });
      }
      const tab = role === "start" && !after ? nextByCode.get(code) : undefined;
      if (tab) {
        if (heldResults.has(code)) {
          children.push({
            text: `(next steps after ${code} are listed under "${heldResults.get(code)}")`,
          });
        } else if (writtenNext.has(code)) {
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
              children: tab.exams.map((exam) => nextLine(code, exam)),
            });
          }
          for (const group of tab.after ?? []) {
            children.push({
              text: group.summary
                ? `${group.label}: ${group.summary}`
                : group.label,
              children: group.exams.map((exam) => nextLine(code, exam)),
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
  // What comes after an exam is written once: under the answer of whoever holds it ("After AZ-104"), when this copy
  // has that question, otherwise under the first result that recommends the exam.
  const heldResults = new Map();
  for (const id of minDepth.keys())
    if (!roadmap.steps[id].one)
      for (const { next } of roadmap.steps[id].answers) {
        const { heldExam, title } = roadmap.results[next] ?? {};
        if (heldExam) heldResults.set(heldExam, title);
      }
  const written = new Set();
  // The short route asks the plan's questions again, so it is described rather than written out: what it does
  // and the exam each "I am not sure" leads to.
  const shortRoute = () => ({
    text: "One certification to take next: the questions of the learning plan with one answer each. For someone who holds a certification it is one of the exams that come after it, by default the first. Someone without one who is not sure gets:",
    children: Object.entries(roadmap.steps).flatMap(([id, item]) => {
      if (id.startsWith("one-after-")) return [];
      const unsure =
        item.one &&
        item.answers.find((answer) => answer.label === UNSURE_LABEL);
      if (!unsure) return [];
      const [exam] = roadmap.results[unsure.next].exams;
      return [{ text: item.question, children: [examLine(exam.code)] }];
    }),
  });
  // Whether a question is about the certifications someone holds: every answer ends in what comes after one.
  const asksWhatIsHeld = (id) =>
    roadmap.steps[id].answers.every(({ next }) =>
      next in roadmap.results
        ? Boolean(roadmap.results[next].heldExam)
        : asksWhatIsHeld(next),
    );
  const step = (id, depth) => {
    const item = roadmap.steps[id];
    if (item.one) return shortRoute();
    if (after && asksWhatIsHeld(id))
      return { text: item.question, children: [{ text: after }] };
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
  const outline = [step(start, 0)];
  return hasBeta
    ? [...outline, { text: `Exams marked (beta): ${BETA_EXAM_NOTE}` }]
    : outline;
}

/** Status labels appended in text/Markdown outlines and surfaced on roadmap cards. */
export const ROADMAP_STATUS_WORDS = {
  BETA: "beta",
  NEW: "new",
};

/**
 * What the card of a beta exam says under its name: the countries Microsoft offers no beta exams in, which are
 * the ones the beta tip of the exam pages names. The text copies say it once.
 */
export const BETA_EXAM_NOTE =
  "Not available in China, India, Pakistan or Türkiye while in beta.";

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
  const name = examNameOf(text);
  const status = activeRoadmapStatuses(today)[code]?.text;
  const word = ROADMAP_STATUS_WORDS[status ?? ""];
  return name ? `${name}${word ? ` (${word})` : ""}` : "";
}
