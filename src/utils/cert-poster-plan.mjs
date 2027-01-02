// The rules of the Certification Poster's own poster (CertificationPoster.astro, "Edit my poster"): the plan's
// path and next steps, the exams to take and their order, the share link, the arrows' routes, the
// status of the plan's exams, the voucher offers that fit them and the calendar file of their dates.
// Pure: the page's script builds the model below from the tiles and calls these; the tests call them
// directly (tests/scripts/cert-poster-plan.test.mjs).

import { FOLD_LEVEL, stageLead } from "./cert-roadmap-nav.mjs";
import { firstDayOf, isMonth } from "./guide-change-date.mjs";

/**
 * @typedef {object} PlanCert one certification of the poster, as the page knows it
 * @property {string} slug
 * @property {string} [name]
 * @property {string} tier fundamentals | associate | specialty | business | expert
 * @property {string[]} exams exam codes, in the tile's order
 * @property {string[]} prerequisites slugs of the certifications it needs (alternatives, or all of
 *   them when `prerequisitesAll`)
 * @property {boolean} [prerequisitesAll]
 * @property {boolean} [retired]
 * @property {boolean} [retiring] every exam of it is retiring (not retired yet)
 * @property {string[]} [replacedBy] the certifications that replace it when it retires
 * @property {string} [column] the poster column it is in (the first of two for a tile across them)
 * @property {string} [focus] what it is about, where its name alone would mislead (shown for a next step)
 * @property {string[]} [columns] every poster column it is in (two for a tile across the line between them)
 */

/**
 * @typedef {object} NextGroup a stage of a certification's next steps (certNextSteps in cert-poster.mjs)
 * @property {string} label
 * @property {number} [level] 1 "Next step" to 5 "Stretch or too early" (src/data_files/cert-relations.json)
 * @property {string} [summary]
 * @property {string[]} [leads] the summary for one certification and the one for several (stageLead)
 * @property {boolean} direct
 * @property {string[]} slugs
 * @property {Record<string, string>} [notes] why each certification of the stage follows, by slug
 * @property {Record<string, string>} [interests] the interest each certification of the stage is for, by slug
 * @property {Record<string, { exams: string[], any: boolean, firm: boolean, text: string }>} [firsts] what to take
 *   before a certification of the stage, by slug
 * @property {string[]} [mentioned]
 */

/** The tiers from Fundamentals to Expert, the default order of a plan. */
export const TIER_ORDER = [
  "fundamentals",
  "associate",
  "specialty",
  "business",
  "expert",
];

// Levels for the arrows of a path, which only go up or across: an Expert does not lead back to an
// Associate.
const LEVEL = {
  fundamentals: 0,
  associate: 1,
  business: 1,
  specialty: 2,
  expert: 2,
};

/**
 * A retiring certification is not recommended (it is retiring), unless the plan is to get its
 * replacement: then it is worth taking before it goes (AZ-400 with AZ-401 planned).
 * @param {Map<string, PlanCert>} certs
 * @param {string} slug
 * @param {(slug: string) => boolean} inPlan
 */
export const retiringUnlessReplaced = (certs, slug, inPlan) => {
  const cert = certs.get(slug);
  return (
    Boolean(cert?.retiring) &&
    !(cert.replacedBy ?? []).some((other) => inPlan(other))
  );
};

/**
 * A Fundamentals certification the visitor has outgrown, as the roadmap's isRedundantFundamentals has it:
 * they hold it and also hold a role-based certification it leads to (AZ-900 with AZ-104), so its own next
 * steps no longer count; AZ-104's do. A Business certification is not such a step.
 * @param {Map<string, PlanCert>} certs
 * @param {Record<string, NextGroup[]>} nextSteps
 * @param {Set<string>} held
 * @param {string} slug
 */
export const outgrownFundamentals = (certs, nextSteps, held, slug) =>
  held.has(slug) &&
  certs.get(slug)?.tier === "fundamentals" &&
  (nextSteps[slug] ?? []).some((group) =>
    group.slugs.some(
      (step) =>
        held.has(step) &&
        !["fundamentals", "business"].includes(certs.get(step)?.tier),
    ),
  );

/** @param {Map<string, PlanCert>} certs */
export const levelOf = (certs, slug) => LEVEL[certs.get(slug)?.tier] ?? 1;

const tierRank = (certs, slug) => TIER_ORDER.indexOf(certs.get(slug)?.tier);

/**
 * Fundamentals to Expert, and by exam codes within a tier (MO-111 before the certification that MO-111 and
 * MO-211 earn together): an order that does not depend on how a set of certifications was put together (a
 * link, the browser's storage and Undo each rebuild it).
 * @param {Map<string, PlanCert>} certs
 */
export const byTierThenExam = (certs) => {
  const exams = (slug) => certs.get(slug)?.exams.join(" ") || slug;
  return (a, b) =>
    tierRank(certs, a) - tierRank(certs, b) ||
    exams(a).localeCompare(exams(b)) ||
    a.localeCompare(b);
};

/** An exam code as the page and its links write it ("AZ-104"). */
const EXAM_CODE = /^[A-Z]{2,3}-\d{3,4}$/;

/** A list of exam codes from storage or a link, cleaned: upper case, valid codes only. */
export function cleanOrder(value) {
  return Array.isArray(value)
    ? value
        .filter((code) => typeof code === "string")
        .map((code) => code.trim().toUpperCase())
        .filter((code) => EXAM_CODE.test(code))
    : [];
}

/**
 * The certifications a list of exam codes earns: those whose exams are all in the list, or else every
 * certification that has the exam (an exam of a combined certification plans its single one too).
 * @param {string[]} codes
 * @param {Map<string, PlanCert>} certs
 */
export function certsForExams(codes, certs) {
  const wanted = new Set(codes.map((code) => code.trim().toUpperCase()));
  const all = [...certs.values()];
  const full = all.filter(
    (cert) =>
      cert.exams.length > 0 && cert.exams.every((code) => wanted.has(code)),
  );
  const slugs = new Set(full.map((cert) => cert.slug));
  for (const code of wanted)
    if (!full.some((cert) => cert.exams.includes(code)))
      for (const cert of all)
        if (cert.exams.includes(code)) slugs.add(cert.slug);
  return slugs;
}

// How strongly a stage recommends its certifications, 1 the strongest: its level, or without one whether they
// are direct steps.
const strengthOf = (group) => group.level ?? (group.direct ? 1 : FOLD_LEVEL);

/**
 * The stages of several certifications on one path, or of the exams of a combined certification, as one list.
 * Stages of the same name are put together, the strongest first. Each certification is in it once: in the
 * strongest stage that names it (of equals, the last), with the text of that relationship. A stage is introduced
 * by the sentence of the last one that added to it, worded for the number of its certifications.
 * @param {NextGroup[]} groups the stages, those of the earliest certification or exam first
 * @returns {NextGroup[]}
 */
export function mergeStages(groups) {
  /** @type {Map<string, NextGroup>} */
  const strongest = new Map();
  for (const group of groups)
    for (const slug of group.slugs) {
      const known = strongest.get(slug);
      if (!known || strengthOf(group) <= strengthOf(known))
        strongest.set(slug, group);
    }
  /** @type {NextGroup[]} */
  const merged = [];
  for (const group of groups) {
    const slugs = group.slugs.filter((slug) => strongest.get(slug) === group);
    if (!slugs.length) continue;
    let stage = merged.find(({ label }) => label === group.label);
    if (!stage) {
      const { notes, interests, firsts, mentioned, ...rest } = group;
      stage = { ...rest, slugs: [] };
      merged.push(stage);
    }
    stage.slugs.push(...slugs);
    for (const texts of /** @type {const} */ ([
      "notes",
      "interests",
      "firsts",
    ])) {
      const own = Object.entries(group[texts] ?? {}).filter(([slug]) =>
        slugs.includes(slug),
      );
      if (own.length)
        Object.assign((stage[texts] ??= {}), Object.fromEntries(own));
    }
    if (group.mentioned)
      stage.mentioned = [
        ...new Set([...(stage.mentioned ?? []), ...group.mentioned]),
      ];
    const summary = stageLead(
      { summary: group.summary, leads: group.leads },
      stage.slugs.length,
    );
    if (summary) stage.summary = summary;
    stage.direct ||= group.direct;
  }
  return merged.sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
}

/**
 * The path of a plan: the certifications that usually come next (suggested), the arrows from what the
 * visitor holds, through the plan, to them, and the panel's sections (the next steps under each
 * certification they follow from).
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {Record<string, NextGroup[]>} input.nextSteps
 * @param {Set<string>} input.plan
 * @param {Set<string>} input.held
 * @param {(slug: string) => boolean} [input.shown] whether a certification is on the poster now
 * @param {(slug: string) => boolean} [input.marked] whether the poster marks a next step (every one, unless
 *   the panel keeps it behind a closed "More options" box): the others stay in the sections, but they are not
 *   among the suggestions and no arrow leads to them or through them
 */
export function planPath({
  certs,
  nextSteps,
  plan,
  held,
  shown = () => true,
  marked = () => true,
}) {
  const sections = [];
  const suggested = new Set();
  const inPlan = (slug) => plan.has(slug) || held.has(slug);
  const visible = (slug) =>
    certs.has(slug) &&
    !certs.get(slug).retired &&
    shown(slug) &&
    !(!inPlan(slug) && retiringUnlessReplaced(certs, slug, inPlan));
  // What the visitor holds first, then the plan, each from Fundamentals to Expert, so the sections
  // do not depend on the order the sets were put together in (AZ-900 before AZ-104, whatever Undo or
  // a link did).
  const seeds = [
    ...[...held].filter(visible).sort(byTierThenExam(certs)),
    ...[...plan].filter(visible).sort(byTierThenExam(certs)),
  ];
  // An outgrown Fundamentals certification stays on the path but adds no next steps of its own.
  const outgrown = (slug) => outgrownFundamentals(certs, nextSteps, held, slug);
  const candidates = [];
  for (const seed of seeds)
    for (const group of outgrown(seed) ? [] : (nextSteps[seed] ?? []))
      for (const slug of group.slugs) {
        if (slug === seed || !visible(slug)) continue;
        if (!inPlan(slug) && !marked(slug)) continue;
        candidates.push({
          from: seed,
          to: slug,
          next: !inPlan(slug),
          direct: group.direct,
        });
        if (!inPlan(slug)) suggested.add(slug);
      }
  // The panel lists the next steps under each certification they follow from, every stage whole: each
  // certification its explanation names keeps its button (chipState says how it shows), so the text
  // never names more exams than there are buttons. A stage all of whose next steps are planned or
  // earned is done and left out.
  //
  // Certifications on one path stack into one section: a certification that is a direct next step of
  // an earlier one (AZ-104 after AZ-900, AZ-305 after AZ-104) joins its section ("After AZ-900 +
  // AZ-104"), with the stages of all of them as one list (mergeStages).
  const open = (slug) => !inPlan(slug) && certs.has(slug);
  const directOf = (slug) =>
    (nextSteps[slug] ?? [])
      .filter((group) => group.direct)
      .flatMap((group) => group.slugs);
  const stacks = [];
  for (const seed of seeds) {
    const onto = stacks.find((sources) =>
      sources.some((source) => directOf(source).includes(seed)),
    );
    if (onto) onto.push(seed);
    else stacks.push([seed]);
  }
  for (const sources of stacks) {
    const stages = mergeStages(
      sources.flatMap((source) =>
        outgrown(source) ? [] : (nextSteps[source] ?? []),
      ),
    ).filter((group) => group.slugs.some(open));
    if (stages.length) sections.push({ source: sources[0], sources, stages });
  }
  // The path climbs level by level: a suggested certification passes it on through its own next exams,
  // and a prerequisite between two certifications on the path is part of it, so the arrows run
  // Fundamentals, then Associate, then Expert (AZ-900, AZ-104, AZ-305) instead of all starting from the
  // first one. Only upwards, and only to other suggestions: alternatives on one level do not lead to
  // each other, and the plan is reached through its prerequisites.
  const onPath = new Set([...seeds, ...suggested]);
  for (const from of suggested)
    for (const group of nextSteps[from] ?? [])
      if (group.direct)
        for (const to of group.slugs)
          if (suggested.has(to) && levelOf(certs, to) > levelOf(certs, from))
            candidates.push({ from, to, next: true, direct: true });
  for (const to of onPath)
    for (const from of certs.get(to)?.prerequisites ?? [])
      if (from !== to && onPath.has(from))
        candidates.push({
          from,
          to,
          next: suggested.has(from) || suggested.has(to),
          direct: true,
        });
  // Into each certification only its best arrows: up a level before across, a next exam before a later
  // stage, and a later stage from the closest level. Nothing leads into what is held.
  const score = (edge) =>
    (edge.direct ? 2 : 0) +
    (levelOf(certs, edge.to) > levelOf(certs, edge.from) ? 1 : 0);
  const edges = [];
  const seen = new Set();
  for (const target of new Set(candidates.map((edge) => edge.to))) {
    if (held.has(target)) continue;
    let into = candidates.filter(
      (edge) =>
        edge.to === target &&
        edge.from !== target &&
        levelOf(certs, edge.to) >= levelOf(certs, edge.from),
    );
    if (!into.length) continue;
    // Into a certification of the plan that the plan already leads to, only the plan's arrows:
    // a suggestion that would meet the same prerequisite (AB-400 into AB-100 after AB-410) adds
    // nothing but clutter.
    if (
      plan.has(target) &&
      into.some((edge) => inPlan(edge.from)) &&
      into.some((edge) => !inPlan(edge.from))
    )
      into = into.filter((edge) => inPlan(edge.from));
    // The diagram's rule: a certification the plan reaches through a certification of its own at the
    // first level above Fundamentals (AZ-700 through AZ-104, from AZ-900) takes its arrow from that
    // one, not also from the Fundamentals certification that leads to both. A direct next step of the
    // Fundamentals certification keeps its arrow (AI-901 to AI-103, AI-200 and AI-300, which list each
    // other but are peers, not a climb).
    const climb = into.filter(
      (edge) => inPlan(edge.from) && levelOf(certs, edge.from) > 0,
    );
    if (climb.length)
      into = into.filter(
        (edge) =>
          levelOf(certs, edge.from) > 0 ||
          edge.direct ||
          !climb.some((up) =>
            candidates.some(
              (step) =>
                step.from === edge.from && step.to === up.from && step.direct,
            ),
          ),
      );
    // A specialty certification (AZ-140) is an add-on that hangs from the certification above, as in
    // the diagram, not from the sibling beside it (AZ-802): of the certifications of the plan that lead
    // to it, only the one the climb itself goes through.
    const climbedNode = (slug) =>
      candidates.some(
        (step) =>
          step.direct &&
          step.to === slug &&
          levelOf(certs, step.from) < levelOf(certs, slug),
      );
    if (certs.get(target)?.tier === "specialty") {
      const hosts = into.filter(
        (edge) => inPlan(edge.from) && climbedNode(edge.from),
      );
      if (hosts.length)
        into = into.filter(
          (edge) =>
            climbedNode(edge.from) ||
            !hosts.some((host) =>
              candidates.some(
                (step) => step.from === host.from && step.to === edge.from,
              ),
            ),
        );
    }
    const best = Math.max(...into.map(score));
    let kept = into.filter((edge) => score(edge) === best);
    if (!kept[0].direct) {
      const closest = Math.max(
        ...kept.map((edge) => levelOf(certs, edge.from)),
      );
      kept = kept.filter((edge) => levelOf(certs, edge.from) === closest);
      // Of equals (AZ-104 and AZ-802 both list AZ-700), the one the climb itself goes through: a direct
      // next step of what the plan starts from, as in the diagram.
      const climbed = kept.filter((edge) =>
        candidates.some(
          (step) =>
            step.direct &&
            step.to === edge.from &&
            levelOf(certs, step.from) < levelOf(certs, edge.from),
        ),
      );
      if (climbed.length) kept = climbed;
    }
    for (const edge of kept) {
      const key = `${edge.from}>${edge.to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: edge.from, to: edge.to, next: edge.next });
    }
  }
  return { sections, suggested, edges };
}

/**
 * The stages of one "After ..." section of the panel, split for showing: when the section has a stage below
 * FOLD_LEVEL (a next step or a strong follow-on), the stages from FOLD_LEVEL on ("Fits your interest",
 * "Adjacent", "Stretch or too early") fold into a closed "More options" box, counted by certification; a
 * section with nothing below FOLD_LEVEL keeps every stage open, so it never shows only a closed box. The
 * diagram folds the same next steps (foldForest in cert-poster-diagram.mjs).
 * @param {NextGroup[]} stages
 * @returns {{ open: NextGroup[], more: NextGroup[], count: number }}
 */
export function foldStages(stages) {
  const folds = (stage) => (stage.level ?? 0) >= FOLD_LEVEL;
  if (!stages.some((stage) => !folds(stage)))
    return { open: stages, more: [], count: 0 };
  const more = stages.filter(folds);
  const count = new Set(more.flatMap((stage) => stage.slugs)).size;
  return { open: stages.filter((stage) => !folds(stage)), more, count };
}

/** The name of a section of the panel's list, under which the page remembers its opened "More options". */
export const sectionKey = ({ sources }) => sources.join("+");

/**
 * The next steps the panel's list shows, which are the ones the poster marks while the list is open: every
 * certification that has a button in it, except behind a "More options" box the visitor has not opened
 * (drawnSteps in cert-poster-diagram.mjs is the same for the diagram).
 * @param {{ sources: string[], stages: NextGroup[] }[]} sections the sections of the list (planPath)
 * @param {Set<string>} [opened] the sections whose box the visitor opened, by sectionKey
 * @returns {Set<string>}
 */
export function listedSteps(sections, opened = new Set()) {
  return new Set(
    sections
      .flatMap((section) => {
        const { open, more } = foldStages(section.stages);
        return opened.has(sectionKey(section)) ? [...open, ...more] : open;
      })
      .flatMap((stage) => [...stage.slugs, ...(stage.mentioned ?? [])]),
  );
}

/**
 * How a certification of a next-step stage shows in the panel: held, planned, hidden on the poster,
 * a prerequisite the explanation names ("needed first") or open.
 * @param {object} input
 * @param {string} input.slug
 * @param {NextGroup} input.group
 * @param {Map<string, PlanCert>} input.certs
 * @param {Set<string>} input.plan
 * @param {Set<string>} input.held
 * @param {(slug: string) => boolean} input.hidden
 */
export function chipState({ slug, group, certs, plan, held, hidden }) {
  if (held.has(slug)) return { state: "held", note: "you have it" };
  if (plan.has(slug)) return { state: "planned", note: "in your plan" };
  if (hidden(slug)) return { state: "hidden", note: "hidden on your poster" };
  // An Expert needs one of its prerequisites (all of them for a combined certification): an
  // alternative is not needed first once another one is held or planned.
  const met = (cert) =>
    cert.prerequisitesAll
      ? false
      : cert.prerequisites.some((p) => held.has(p) || plan.has(p));
  const needed =
    !group.slugs.includes(slug) &&
    group.slugs.some((other) => {
      const cert = certs.get(other);
      return !!cert && cert.prerequisites.includes(slug) && !met(cert);
    });
  return { state: "open", note: needed ? "needed to earn it" : "" };
}

/**
 * The exams to take: each planned certification's exams once, in one path for each poster column,
 * from Fundamentals to Expert or in the visitor's order. An exam of several planned certifications is
 * listed for the one that needs the fewest exams (MO-211 for Excel Expert, not for the combined one).
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {Set<string>} input.plan
 * @param {string[]} [input.order] the visitor's order of exam codes
 * @param {string[]} [input.columns] the poster's columns, left to right
 * @returns {{ column: string, exams: { code: string, slug: string }[] }[]}
 */
export function planExams({ certs, plan, order = [], columns = [] }) {
  const planned = [...plan]
    .filter((slug) => certs.has(slug))
    .sort(byTierThenExam(certs));
  const needs = (slug) => certs.get(slug).exams.length;
  const owner = new Map();
  for (const slug of planned)
    for (const code of certs.get(slug).exams)
      if (!owner.has(code) || needs(slug) < needs(owner.get(code)))
        owner.set(code, slug);
  const exams = planned.flatMap((slug) =>
    [...new Set(certs.get(slug).exams)]
      .filter((code) => owner.get(code) === slug)
      .map((code) => ({ code, slug, column: certs.get(slug).column ?? "" })),
  );
  const rank = (code) => {
    const index = order.indexOf(code);
    return index === -1 ? Infinity : index;
  };
  exams.sort((a, b) => rank(a.code) - rank(b.code));
  const paths = [...new Set(exams.map((exam) => exam.column))].sort(
    (a, b) =>
      (columns.indexOf(a) + 1 || Infinity) -
      (columns.indexOf(b) + 1 || Infinity),
  );
  return paths.map((column) => ({
    column,
    exams: exams
      .filter((exam) => exam.column === column)
      .map(({ code, slug }) => ({ code, slug })),
  }));
}

/**
 * The suggestion under an exam put before the exam of its certification's prerequisite in its own
 * path ("You should take AZ-104 first"); a prerequisite in another path, already held, or sharing the
 * exam (a certification earned by collecting the same exams) gets none.
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {ReturnType<typeof planExams>} input.paths
 * @param {Set<string>} input.plan
 * @param {Set<string>} input.held
 * @returns {Map<string, string>} exam code to its suggestion
 */
export function orderWarnings({ certs, paths, plan, held }) {
  const position = new Map();
  const columnOf = new Map();
  for (const path of paths)
    path.exams.forEach((exam, index) => {
      position.set(exam.code, index);
      columnOf.set(exam.code, path.column);
    });
  const warnings = new Map();
  for (const path of paths)
    for (const { code, slug } of path.exams) {
      const cert = certs.get(slug);
      const options = cert.prerequisites
        .map((other) => certs.get(other))
        .filter((other) => other && !other.retired)
        .filter((other) => !other.exams.some((c) => cert.exams.includes(c)));
      if (!options.length || options.some((other) => held.has(other.slug)))
        continue;
      const after = (other) => {
        const codes = other.exams.filter((c) => position.has(c));
        return (
          codes.length > 0 &&
          codes.every(
            (c) =>
              columnOf.get(c) === columnOf.get(code) &&
              position.get(c) > position.get(code),
          )
        );
      };
      const inPlan = options.filter((other) => plan.has(other.slug));
      const late = cert.prerequisitesAll
        ? inPlan.filter(after)
        : inPlan.length && inPlan.every(after)
          ? inPlan
          : [];
      if (!late.length) continue;
      const names = late.map((other) => other.exams.join(" and "));
      warnings.set(
        code,
        `You should take ${names.join(cert.prerequisitesAll ? " and " : " or ")} first`,
      );
    }
  return warnings;
}

/** The days a date field takes: a year that is only half typed (0002, 0020) is not a date yet. */
export const FIRST_DATE = "2000-01-01";
export const LAST_DATE = "2099-12-31";

/**
 * A date typed with a two-digit year, which a date field reads as the year 27, meant as 2027.
 * @param {string} value
 */
export const fullYear = (value) => value.replace(/^00(?=\d{2}-)/, "20");

/** A date as the page writes it: YYYY-MM-DD, a real day of this century. */
export function cleanDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return "";
  if (value < FIRST_DATE || value > LAST_DATE) return "";
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) &&
    day.toISOString().slice(0, 10) === value
    ? value
    : "";
}

/**
 * The date to keep for what stands in a date field: a date, "" for none, or null while it is still being typed
 * (the date kept so far then stays). Once the field is left, half a date or an impossible one means none.
 * @param {string} value
 * @param {{ incomplete?: boolean, left?: boolean }} [field]
 */
export function dateToKeep(value, { incomplete = false, left = false } = {}) {
  const date = cleanDate(left ? fullYear(value) : value);
  return date || left || !(value || incomplete) ? date : null;
}

/**
 * The visitor's target dates, cleaned: exam code to YYYY-MM-DD.
 * @returns {Record<string, string>}
 */
export function cleanTargets(value) {
  /** @type {Record<string, string>} */
  const targets = {};
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [code, date] of Object.entries(value)) {
      const clean = cleanDate(date);
      if (EXAM_CODE.test(code) && clean) targets[code] = clean;
    }
  return targets;
}

/**
 * The query of a share link for a plan: plan, hide, earned (certification slugs), order (exam codes)
 * and targets (CODE:YYYY-MM-DD). Only what is set, and the order and dates only with a plan.
 * @param {{ plan: Set<string>, hide: Set<string>, held: Set<string>, order?: string[], targets?: Record<string, string> }} draft
 */
export function planToParams({ plan, hide, held, order = [], targets = {} }) {
  const params = new URLSearchParams();
  if (plan.size) params.set("plan", [...plan].join(","));
  if (hide.size) params.set("hide", [...hide].join(","));
  if (held.size) params.set("earned", [...held].join(","));
  if (plan.size && order.length) params.set("order", order.join(","));
  const dates = Object.entries(targets);
  if (plan.size && dates.length)
    params.set(
      "targets",
      dates.map(([code, date]) => `${code}:${date}`).join(","),
    );
  return params;
}

/** The names a share link or another page can hand to the poster. */
export const PLAN_PARAMS = [
  "plan",
  "hide",
  "earned",
  "exams",
  "held",
  "areas",
  "order",
  "targets",
];

/**
 * A plan from a link: certification slugs (plan, hide, earned) and exam codes (exams for the plan, held
 * for what the visitor has, from the Certification Roadmap), plus the order and target dates. An
 * earned certification is not planned and a planned one is not hidden (an earned one may be). `areas` (links
 * from before areas were hidden certifications) is returned for the page to turn into hidden ones.
 * @param {URLSearchParams} params
 * @param {Map<string, PlanCert>} certs
 */
export function planFromParams(params, certs) {
  const listOf = (name) =>
    (params.get(name) ?? "").split(",").filter((slug) => certs.has(slug));
  const codesOf = (name) => (params.get(name) ?? "").split(",").filter(Boolean);
  const plan = new Set([
    ...listOf("plan"),
    ...certsForExams(codesOf("exams"), certs),
  ]);
  const held = new Set([
    ...listOf("earned"),
    ...certsForExams(codesOf("held"), certs),
  ]);
  for (const slug of held) plan.delete(slug);
  const hide = new Set(listOf("hide").filter((slug) => !plan.has(slug)));
  const targets = cleanTargets(
    Object.fromEntries(
      codesOf("targets").map((pair) => {
        const [code, date] = pair.split(":");
        return [code?.trim().toUpperCase(), date?.trim()];
      }),
    ),
  );
  return {
    plan,
    hide,
    held,
    order: cleanOrder(codesOf("order")),
    targets,
    areas: codesOf("areas"),
  };
}

/**
 * What a link opened, for the notice above the plan.
 * @param {{ plan: Set<string>, hide: Set<string>, held: Set<string> }} draft
 */
export function linkNotice({ plan, held, hide }) {
  const some = (count, words = "") =>
    `${count}${words} certification${count === 1 ? "" : "s"}`;
  if (!plan.size && !held.size && !hide.size)
    return "This link names no certification of this poster, so yours has not changed.";
  const parts = [];
  if (plan.size) parts.push(some(plan.size, " planned"));
  if (held.size)
    parts.push(`${plan.size ? held.size : some(held.size)} you already have`);
  if (!parts.length) parts.push(`${some(hide.size)} taken off it`);
  return `This link opened a poster with ${parts.join(" and ")}.`;
}

/**
 * What the poster says when none of its certifications is there to see: all of them are hidden, the search only
 * finds ones the visitor hid, or it finds none.
 * @param {{ nothingShown: boolean, hiddenMatches: string[], advanced: boolean }} state `hiddenMatches`: the names
 *   of the certifications that match and that the visitor hid
 */
export function emptyNote({ nothingShown, hiddenMatches, advanced }) {
  const back = advanced
    ? 'Select "Edit my poster" to show what is hidden, or "Clear" to start over.'
    : 'Select "Clear" to bring back what is hidden.';
  if (nothingShown)
    return `Every certification is hidden on your poster. ${back}`;
  const [first, ...more] = hiddenMatches;
  if (first)
    return `${first}${more.length ? ` and ${more.length} more match, but are` : " is"} hidden on your poster. ${back}`;
  return advanced
    ? "No certification matches. Clear the search or the job role to see the whole poster again."
    : "No certification matches. Retiring and retired certifications are in advanced mode.";
}

/**
 * What the visitor's last change took away, for the notice with its Undo button; null for a change
 * that only adds (nothing to warn about, though Undo still reverses it).
 * @param {{ plan: Set<string>, hide: Set<string>, held: Set<string>, order: string[] }} before
 * @param {{ plan: Set<string>, hide: Set<string>, held: Set<string>, order: string[] }} after
 * @param {(slug: string) => string} nameOf
 * @returns {string | null}
 */
export function undoMessage(before, after, nameOf) {
  const gone = (from, ...into) =>
    [...from].filter((slug) => !into.some((set) => set.has(slug)));
  const said = (slugs, one, many) =>
    slugs.length === 1 ? one(nameOf(slugs[0])) : many(slugs.length);
  const wasEmpty = !before.plan.size && !before.hide.size && !before.held.size;
  if (!wasEmpty && !after.plan.size && !after.hide.size && !after.held.size)
    return "Cleared your poster";
  const hidden = gone(after.hide, before.hide);
  if (hidden.length)
    return said(
      hidden,
      (name) => `Took ${name} off the poster`,
      (count) => `Took ${count} certifications off the poster`,
    );
  const unplanned = gone(before.plan, after.plan, after.held, after.hide);
  if (unplanned.length)
    return said(
      unplanned,
      (name) => `Removed ${name} from your plan`,
      (count) => `Removed ${count} certifications from your plan`,
    );
  const unheld = gone(before.held, after.held, after.plan);
  if (unheld.length)
    return said(
      unheld,
      (name) => `${name} is no longer marked as earned`,
      (count) => `${count} certifications are no longer marked as earned`,
    );
  if (before.order.length && !after.order.length) return "Reset the order";
  return null;
}

/**
 * How far the visitor is: the certifications they hold out of all they hold or plan, overall and
 * for each poster column.
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {Set<string>} input.plan
 * @param {Set<string>} input.held
 * @returns {{ earned: number, total: number, columns: Record<string, { earned: number, total: number }> }}
 */
export function planProgress({ certs, plan, held }) {
  const columns = {};
  let earned = 0;
  let total = 0;
  for (const slug of new Set([...held, ...plan])) {
    const cert = certs.get(slug);
    if (!cert) continue;
    const column = (columns[cert.column ?? ""] ??= { earned: 0, total: 0 });
    column.total += 1;
    total += 1;
    if (held.has(slug)) {
      column.earned += 1;
      earned += 1;
    }
  }
  return { earned, total, columns };
}

/** Over this many characters some apps cut a link off, so the page warns before copying it. */
export const LONG_LINK = 2000;

// --- Arrows ---------------------------------------------------------------------------------------

/** How far a line keeps from a tile (outside its highlight outline), its stub, and its corners. */
export const ROUTE = { CLEAR: 7, STUB: 14, RADIUS: 6, LANE: 10 };

const inflate = (box) => ({
  left: box.left - ROUTE.CLEAR,
  top: box.top - ROUTE.CLEAR,
  right: box.right + ROUTE.CLEAR,
  bottom: box.bottom + ROUTE.CLEAR,
});

/**
 * An arrow from one tile to another drawn like a circuit: out of a side, along the gutter beside the
 * target, and into the target's side. The arrows of one tile share their trunk, so a certification
 * with several Experts reads as one branching line.
 * @param {{left: number, top: number, right: number, bottom: number}} tileFrom
 * @param {{left: number, top: number, right: number, bottom: number}} tileTo
 * @param {{left: number, right: number}} [cell] the cell of the tiles, which a line does not leave
 * @param {{left: number, top: number, right: number, bottom: number}[]} [others] tiles beside them
 * @param {{skipRight?: boolean, lane?: number, side?: "left" | "right", keepSide?: boolean, avoid?: [number, number][][]}} [options] `skipRight`: an arrow down its column past
 *   a whole stack of other tiles into a lower row runs down the right of the tiles, clear of the
 *   arrows into them; `lane`: 1 runs the arrow a lane further out than 0 (a plan's solid arrows
 *   beside its dashed suggestions, never on top of them, crossing them once); `side`: "right" runs
 *   an arrow within one column down the right of the tiles instead of the left; `avoid`: lines already
 *   drawn for other arrows, which a way round the tiles keeps a lane away from
 * @returns {[number, number][]}
 */
export function routePoints(
  tileFrom,
  tileTo,
  cell = { left: -Infinity, right: Infinity },
  others = [],
  options = {},
) {
  const simple = simpleRoute(tileFrom, tileTo, cell, others, options);
  // The short route when it crosses no tile; otherwise the same route down the other side of the
  // tiles (a plan's arrows go down the right, its suggestions down the left, and where that side is
  // blocked by a tile in the gutter the other side is free); otherwise a way round the tiles (a
  // plan's path between two areas, DP-600 to PL-300, would run through the columns between them).
  const blocks = others.map(inflate);
  const crosses = (points) =>
    points.some((point, index) => {
      if (!index) return false;
      const [ax, ay] = points[index - 1];
      const [bx, by] = point;
      return blocks.some(
        (box) =>
          Math.max(ax, bx) > box.left + 1 &&
          Math.min(ax, bx) < box.right - 1 &&
          Math.max(ay, by) > box.top + 1 &&
          Math.min(ay, by) < box.bottom - 1,
      );
    });
  if (!crosses(simple)) return simple;
  if (options.side && !options.keepSide) {
    const other = simpleRoute(tileFrom, tileTo, cell, others, {
      ...options,
      side: options.side === "right" ? "left" : "right",
      skipRight: options.side === "right" ? false : options.skipRight,
      lane: options.lane,
    });
    if (!crosses(other)) return other;
  }
  return (
    gridRoute(simple, tileFrom, tileTo, blocks, options.avoid ?? []) ?? simple
  );
}

/**
 * A way between the two ends of a route round every tile: through a grid over the poster, a turn
 * costing as much as a stretch of line, so the route keeps to few bends. It leaves and arrives the
 * way the short route does (out of the same side, into the same side).
 * @param {[number, number][]} simple
 * @param {{left: number, top: number, right: number, bottom: number}} tileFrom
 * @param {{left: number, top: number, right: number, bottom: number}} tileTo
 * @param {{left: number, top: number, right: number, bottom: number}[]} blocks
 * @returns {[number, number][] | null}
 */
function gridRoute(simple, tileFrom, tileTo, blocks, avoid = []) {
  const CELL = 6;
  const TURN = 14;
  const all = [...blocks, inflate(tileFrom), inflate(tileTo)];
  const minX = Math.min(...all.map((box) => box.left)) - 40;
  const minY = Math.min(...all.map((box) => box.top)) - 40;
  const maxX = Math.max(...all.map((box) => box.right)) + 40;
  const maxY = Math.max(...all.map((box) => box.bottom)) + 40;
  const cols = Math.ceil((maxX - minX) / CELL) + 1;
  const rows = Math.ceil((maxY - minY) / CELL) + 1;
  const blocked = new Uint8Array(cols * rows);
  for (const box of all)
    for (
      let gy = Math.max(0, Math.floor((box.top - minY) / CELL));
      gy <= Math.min(rows - 1, Math.ceil((box.bottom - minY) / CELL));
      gy++
    )
      for (
        let gx = Math.max(0, Math.floor((box.left - minX) / CELL));
        gx <= Math.min(cols - 1, Math.ceil((box.right - minX) / CELL));
        gx++
      )
        blocked[gy * cols + gx] = 1;
  // Cells along the lines already drawn (of other arrows): a way next to them costs more, so a
  // route keeps a lane of its own instead of running on top of an arrow that goes elsewhere.
  const near = new Uint8Array(cols * rows);
  for (const line of avoid)
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1];
      const [bx, by] = line[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / CELL));
      for (let k = 0; k <= steps; k++) {
        const gx = Math.round((ax + ((bx - ax) * k) / steps - minX) / CELL);
        const gy = Math.round((ay + ((by - ay) * k) / steps - minY) / CELL);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = gx + dx;
            const y = gy + dy;
            if (x >= 0 && y >= 0 && x < cols && y < rows)
              near[y * cols + x] = 1;
          }
      }
    }
  const [sx, sy] = simple[0];
  const [ex, ey] = simple.at(-1);
  const [px] = simple[1];
  const [qx] = simple.at(-2);
  // Out of the start's side and into the end's side, a few cells out.
  const outDir = px >= sx ? 0 : 1;
  const inDir = ex >= qx ? 0 : 1;
  const sgx = Math.round((sx - minX) / CELL) + (outDir === 0 ? 2 : -2);
  const sgy = Math.round((sy - minY) / CELL);
  const egx = Math.round((ex - minX) / CELL) + (inDir === 0 ? -2 : 2);
  const egy = Math.round((ey - minY) / CELL);
  const inside = (gx, gy) => gx >= 0 && gy >= 0 && gx < cols && gy < rows;
  if (!inside(sgx, sgy) || !inside(egx, egy)) return null;
  // The four directions of a state: right, left, down, up.
  const states = cols * rows * 4;
  const cost = new Float64Array(states).fill(Infinity);
  const back = new Int32Array(states).fill(-1);
  // The states still to look at, cheapest first: a binary heap in two plain arrays of numbers (a poster has half
  // a million states, and an array for each entry made a big plan answer a click half a second late).
  const values = [];
  const nodes = [];
  const push = (value, state) => {
    let i = values.length;
    values.push(value);
    nodes.push(state);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (values[parent] <= value) break;
      values[i] = values[parent];
      nodes[i] = nodes[parent];
      i = parent;
    }
    values[i] = value;
    nodes[i] = state;
  };
  // Takes the first entry off: the last one goes down from the top to its place.
  const drop = () => {
    const value = values.pop();
    const state = nodes.pop();
    const length = values.length;
    if (!length) return;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      let least = value;
      if (l < length && values[l] < least) {
        m = l;
        least = values[l];
      }
      if (r < length && values[r] < least) m = r;
      if (m === i) break;
      values[i] = values[m];
      nodes[i] = nodes[m];
      i = m;
    }
    values[i] = value;
    nodes[i] = state;
  };
  const startState = (sgy * cols + sgx) * 4 + outDir;
  cost[startState] = 0;
  push(0, startState);
  let goal = -1;
  while (values.length) {
    const value = values[0];
    const state = nodes[0];
    drop();
    if (value > cost[state]) continue;
    const dir = state & 3;
    const index = state >> 2;
    const gx = index % cols;
    const gy = (index - gx) / cols;
    if (gx === egx && gy === egy && dir === inDir) {
      goal = state;
      break;
    }
    for (let next = 0; next < 4; next++) {
      const nx = next === 0 ? gx + 1 : next === 1 ? gx - 1 : gx;
      const ny = next === 2 ? gy + 1 : next === 3 ? gy - 1 : gy;
      const cell = ny * cols + nx;
      if (!inside(nx, ny) || blocked[cell]) continue;
      const nextState = cell * 4 + next;
      const nextValue =
        value + 1 + (next === dir ? 0 : TURN) + (near[cell] ? 6 : 0);
      if (nextValue < cost[nextState]) {
        cost[nextState] = nextValue;
        back[nextState] = state;
        push(nextValue, nextState);
      }
    }
  }
  if (goal < 0) return null;
  const cells = [];
  for (let state = goal; state >= 0; state = back[state]) {
    const index = state >> 2;
    const gx = index % cols;
    cells.unshift([minX + gx * CELL, minY + ((index - gx) / cols) * CELL]);
  }
  // The first stretch at the start's height and the last at the end's, so the line meets the
  // tiles square.
  const firstY = cells[0][1];
  for (const point of cells) {
    if (point[1] !== firstY) break;
    point[1] = sy;
  }
  const lastY = cells.at(-1)[1];
  for (let i = cells.length - 1; i >= 0 && cells[i][1] === lastY; i--)
    cells[i][1] = ey;
  const points = [[sx, sy], ...cells, [ex, ey]];
  return points.filter((point, index) => {
    if (index === 0 || index === points.length - 1) return true;
    const [ax, ay] = points[index - 1];
    const [bx, by] = points[index + 1];
    return !(
      (ax === point[0] && point[0] === bx) ||
      (ay === point[1] && point[1] === by)
    );
  });
}

/** The short route of an arrow (see routePoints), which may cross other tiles. */
function simpleRoute(
  tileFrom,
  tileTo,
  cell = { left: -Infinity, right: Infinity },
  others = [],
  options = {},
) {
  const { STUB, LANE } = ROUTE;
  const lane = STUB + (options.lane ?? 0) * LANE;
  const from = inflate(tileFrom);
  const to = inflate(tileTo);
  // An arrow comes into a tile high on its side and leaves it low: where a tile has arrows in and
  // out on the same side, or two tiles face each other across a gutter, the arrows meet the tiles
  // apart, the incoming one always above, and never read as one double-headed line.
  const at = (tile, share) => tile.top + (tile.bottom - tile.top) * share;
  const fy = at(tileFrom, 0.7);
  const ty = at(tileTo, 0.3);
  // Side by side (two stacks of one cell): straight across the part of their height they share.
  const top = Math.max(tileFrom.top, tileTo.top);
  const bottom = Math.min(tileFrom.bottom, tileTo.bottom);
  if (bottom - top >= 12 && (to.left >= from.right || to.right <= from.left)) {
    const y = (top + bottom) / 2;
    return to.left >= from.right
      ? [
          [from.right, y],
          [to.left, y],
        ]
      : [
          [from.left, y],
          [to.right, y],
        ];
  }
  if (to.left >= from.right) {
    // To the right: across at the source's height, then down or up the gutter left of the target.
    const x = to.left - Math.min(lane, (to.left - from.right) / 2);
    return [
      [from.right, fy],
      [x, fy],
      [x, ty],
      [to.left, ty],
    ];
  }
  if (
    to.right <= from.left &&
    options.side === "right" &&
    to.top >= from.bottom
  ) {
    // A plan's own arrow down and to the left (AB-410 to AB-100): out of the source's right side and
    // down the gutter where its arrows in run, then across below it into the target's right side,
    // clear of the suggestions on the source's left.
    const x = Math.min(cell.right, from.right + lane);
    return [
      [from.right, fy],
      [x, fy],
      [x, ty],
      [to.right, ty],
    ];
  }
  if (to.right <= from.left) {
    // To the left: down the gutter left of the source, in the outer lane (the inner two carry the
    // arrows into its column, solid and dashed), then across into the target's side: an arrow out of a tile never runs
    // on the line of an arrow into it, so it does not read as going both ways.
    const x = from.left - Math.min(STUB + LANE, (from.left - to.right) / 2);
    return [
      [from.left, fy],
      [x, fy],
      [x, ty],
      [to.right, ty],
    ];
  }
  // Above or below (one column, or a tile across two columns): down the gutter on the left, a stub's
  // length from the tiles so the arrowhead has room, but not past the edge of the cell (a line never
  // runs over the row headings) or into a tile beside them.
  const spanTop = Math.min(tileFrom.top, tileTo.top);
  const spanBottom = Math.max(tileFrom.bottom, tileTo.bottom);
  // Down past a whole stack of the column into a lower row (GH-900 to GH-700 past the Associate
  // tiles): the right of the tiles, where no arrow into them runs.
  if (options.skipRight && tileTo.top >= tileFrom.bottom) {
    const between = others.filter(
      (other) =>
        other.top >= tileFrom.bottom &&
        other.bottom <= tileTo.top &&
        other.right > Math.max(tileFrom.left, tileTo.left) &&
        other.left < Math.min(tileFrom.right, tileTo.right),
    );
    const lowest = Math.max(...between.map((other) => other.bottom));
    if (between.length && tileTo.top - lowest > 24) {
      const innerRight = Math.max(tileFrom.right, tileTo.right);
      let rightEdge = cell.right;
      for (const other of others) {
        if (other.bottom <= spanTop || other.top >= spanBottom) continue;
        if (other.left >= innerRight)
          rightEdge = Math.min(rightEdge, other.left);
      }
      const x = Math.min(rightEdge, Math.max(from.right, to.right) + 2 * STUB);
      return [
        [from.right, fy],
        [x, fy],
        [x, ty],
        [to.right, ty],
      ];
    }
  }
  // Asked to use the right side (a plan's own arrows, with its suggestions on the left): down the
  // gutter right of the tiles, not into a tile beside them.
  if (options.side === "right") {
    const innerRight = Math.max(tileFrom.right, tileTo.right);
    let rightEdge = cell.right;
    for (const other of others) {
      if (other.bottom <= spanTop || other.top >= spanBottom) continue;
      if (other.left >= innerRight) rightEdge = Math.min(rightEdge, other.left);
    }
    const x = Math.min(rightEdge, Math.max(from.right, to.right) + lane);
    return [
      [from.right, fy],
      [x, fy],
      [x, ty],
      [to.right, ty],
    ];
  }
  const innerLeft = Math.min(tileFrom.left, tileTo.left);
  let leftEdge = cell.left;
  for (const other of others) {
    if (other.bottom <= spanTop || other.top >= spanBottom) continue;
    if (other.right <= innerLeft) leftEdge = Math.max(leftEdge, other.right);
  }
  const x = Math.max(leftEdge, Math.min(from.left, to.left) - lane);
  return [
    [from.left, fy],
    [x, fy],
    [x, ty],
    [to.left, ty],
  ];
}

/**
 * An SVG path through the points with each corner rounded; a corner without room is left sharp.
 * @param {[number, number][]} points
 */
export function roundedPath(points, radius = ROUTE.RADIUS) {
  const kept = points.filter(
    (point, index) =>
      index === 0 ||
      Math.hypot(
        point[0] - points[index - 1][0],
        point[1] - points[index - 1][1],
      ) > 0.5,
  );
  let d = `M ${kept[0][0]} ${kept[0][1]}`;
  for (let index = 1; index < kept.length; index++) {
    const [x, y] = kept[index];
    const next = kept[index + 1];
    if (!next) {
      d += ` L ${x} ${y}`;
      break;
    }
    const [px, py] = kept[index - 1];
    const inLength = Math.hypot(x - px, y - py);
    const outLength = Math.hypot(next[0] - x, next[1] - y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    d += ` L ${x - ((x - px) / inLength) * r} ${y - ((y - py) / inLength) * r} Q ${x} ${y} ${x + ((next[0] - x) / outLength) * r} ${y + ((next[1] - y) / outLength) * r}`;
  }
  return d;
}

// --- The plan's exams: status, offers and dates ---------------------------------------------------

/**
 * @typedef {object} ExamInfo what the hub knows about an exam, built when the site is built
 * @property {string} [status] its badge: NEW, BETA, RETIRING, AT RISK, UPCOMING
 * @property {string} [retires] YYYY-MM-DD, for a retiring exam
 * @property {string} [replacement] the code of the exam that replaces it
 * @property {string} [betaStart] YYYY-MM-DD, for a beta exam
 * @property {"upcoming" | "recent"} [guideChange] a study guide change, and its day
 * @property {string} [guideChangeDate] YYYY-MM-DD, or YYYY-MM when the guide names only the month
 * @property {string} [guideChangeHref]
 */

const DAY = 86_400_000;
/** "January 19, 2027", or "March 2027" for a date that is only a month. */
export const prettyDate = (iso) =>
  new Date(`${firstDayOf(iso)}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    ...(isMonth(iso) ? {} : { day: "numeric" }),
    timeZone: "UTC",
  });
const onDate = (iso) => `${isMonth(iso) ? "in" : "on"} ${prettyDate(iso)}`;

/**
 * Whether an exam's last day is over, in UTC: the cut-off of RetirementBanner.astro and of the Retiring Exam
 * Monitor. The RETIRED badge is set by hand some time after that day, and until then a text must not say that
 * the exam is still to retire.
 * @param {string | null | undefined} day YYYY-MM-DD
 * @param {string} [today] YYYY-MM-DD
 */
export const lastDayOver = (
  day,
  today = new Date().toISOString().slice(0, 10),
) => Boolean(day) && String(day) < today;

/**
 * The badges of an exam in the plan, most important first: its status (beta, retiring, at risk,
 * upcoming) and a study guide change. Each is { kind, text, href? }.
 * The beta window is Microsoft's usual 10-12 weeks from the start of the beta
 * (https://learn.microsoft.com/credentials/support/about-beta-exams), the same rule as the beta notes.
 * @param {ExamInfo | undefined} info
 * @param {string} [today] YYYY-MM-DD
 */
export function examBadges(info, today) {
  if (!info) return [];
  const badges = [];
  if (info.status === "RETIRING")
    badges.push({
      kind: "retiring",
      text: `${lastDayOver(info.retires, today) ? "Retired" : "Retires"} ${info.retires ? prettyDate(info.retires) : "soon"}${info.replacement ? `, replaced by ${info.replacement}` : ""}`,
    });
  else if (info.status === "BETA") {
    const start = cleanDate(info.betaStart);
    const at = (weeks) =>
      new Date(Date.parse(`${start}T00:00:00Z`) + weeks * 7 * DAY)
        .toISOString()
        .slice(0, 10);
    badges.push({
      kind: "beta",
      text: start
        ? `In beta, expected to go live between ${prettyDate(at(10))} and ${prettyDate(at(12))}`
        : "In beta",
    });
  } else if (info.status === "AT RISK")
    badges.push({ kind: "retiring", text: "At risk of a change" });
  else if (info.status === "UPCOMING")
    badges.push({ kind: "beta", text: "Not out yet" });
  if (info.guideChange)
    badges.push({
      kind: "change",
      text:
        info.guideChange === "upcoming"
          ? `Study guide changes ${info.guideChangeDate ? onDate(info.guideChangeDate) : "soon"}`
          : `Study guide changed${info.guideChangeDate ? ` ${onDate(info.guideChangeDate)}` : ""}`,
      ...(info.guideChangeHref ? { href: info.guideChangeHref } : {}),
    });
  return badges;
}

/**
 * The hub's voucher offers for the exams of a plan: an offer page that names one of them
 * (`linkedExam`) or links its page, and the Beta Exams page for a beta exam. Each once, with the
 * plan's exams it covers.
 * @param {string[]} codes the plan's exams
 * @param {{ href: string, title: string, label?: string, exams: string[], beta?: boolean }[]} offers
 * @param {Record<string, ExamInfo>} info
 */
export function vouchersForPlan(codes, offers, info = {}) {
  const wanted = new Set(codes);
  const beta = codes.filter((code) => info[code]?.status === "BETA");
  return offers
    .map((offer) => ({
      ...offer,
      covers: offer.beta
        ? beta
        : offer.exams.filter((code) => wanted.has(code)),
    }))
    .filter((offer) => offer.covers.length > 0)
    .map(({ href, title, label, covers }) => ({ href, title, label, covers }));
}

const icsText = (text) =>
  text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
// Lines of an iCalendar file are folded at 75 octets (RFC 5545, 3.1).
const fold = (line) => {
  const parts = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join("\r\n");
};

/**
 * The words of a search, in lower case. An exam code is found however it is typed: "AZ104", "az1" on the way to
 * it, and a code pasted with a typographic dash.
 * @param {string} query
 * @returns {string[]}
 */
export function searchWords(query) {
  return query
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\b([a-z]{2})(\d{1,3})\b/g, "$1-$2")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * How well a certification that matches the search answers it, best first: 0 its exam code or whole name,
 * 1 every word in its name, 2 every word in its name or exam codes, 3 only in what else it is found by (its
 * exam titles, job roles, products or partner designations).
 * @param {string} query
 * @param {{ name: string, exams: string[] } | undefined} cert
 */
export function searchRank(query, cert) {
  const words = searchWords(query);
  if (!words.length || !cert) return 3;
  const text = words.join(" ");
  const name = cert.name.toLowerCase();
  const codes = cert.exams.map((code) => code.toLowerCase());
  if (name === text || codes.includes(text)) return 0;
  if (words.every((word) => name.includes(word))) return 1;
  const own = [name, ...codes].join(" ");
  return words.every((word) => own.includes(word)) ? 2 : 3;
}

/**
 * Why the Download menu has no next steps to include: nothing planned or earned yet, the "Show next
 * steps" switch is off, or nothing follows that is not planned or earned already.
 * @param {{ planned: boolean, shown: boolean }} state
 */
export function emptyNextStepsText({ planned, shown }) {
  if (!planned) return "(none to suggest yet)";
  return shown ? "(nothing left to suggest)" : '("Show next steps" is off)';
}

/**
 * A calendar file (iCalendar, RFC 5545) with an all-day event on the target date of each exam that
 * has one, for any calendar app.
 * @param {{ code: string, name?: string, date: string, href?: string }[]} exams
 * @param {Date} [now] the time stamp of the events
 */
export function planCalendar(exams, now = new Date()) {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const compact = (iso) => iso.replace(/-/g, "");
  const nextDay = (iso) =>
    new Date(Date.parse(`${iso}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  const events = exams
    .filter((exam) => cleanDate(exam.date))
    .flatMap((exam) => [
      "BEGIN:VEVENT",
      `UID:${exam.code.toLowerCase()}-${compact(exam.date)}@msfthub.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(exam.date)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(exam.date))}`,
      `SUMMARY:${icsText(`Exam ${exam.code}${exam.name ? `: ${exam.name}` : ""}`)}`,
      ...(exam.href
        ? [
            `URL:${exam.href}`,
            `DESCRIPTION:${icsText(`Study materials: ${exam.href}`)}`,
          ]
        : []),
      "END:VEVENT",
    ]);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//msfthub.com//Certification Poster//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")
    .concat("\r\n");
}

/**
 * The line that ties a next step to the certification it follows, and says only what the data
 * supports: "builds on" only for a direct next step in the same poster column that is a level up
 * (AI-901 then AI-103, not AI-901 then DP-420 or an adjacent AI-200); "pairs well with" for the
 * same level; a step into another poster column says which two areas it joins. What a step needs
 * first (relation "requires") is written elsewhere, from its prerequisites.
 * @param {object} input
 * @param {"requires" | "up" | "same" | "other"} input.relation how the step stands to `from` (planForest in cert-poster-diagram.mjs)
 * @param {boolean} input.direct the roadmap lists it as a direct next step (not "adjacent")
 * @param {string} input.from slug of the certification the step follows
 * @param {string} input.to slug of the step
 * @param {Map<string, PlanCert>} input.certs
 * @param {(columnId: string) => string} input.columnName the poster's name of a column
 * @returns {string}
 */
export function stepContext({ relation, direct, from, to, certs, columnName }) {
  if (relation === "requires") return "";
  const a = certs.get(from);
  const b = certs.get(to);
  if (!a || !b) return "";
  const codes = a.exams.join(", ");
  const columnsOf = (cert) =>
    cert.columns?.length ? cert.columns : cert.column ? [cert.column] : [];
  const here = columnsOf(a);
  const there = columnsOf(b);
  // Without the poster columns nothing can be said about the areas: only that the roadmap links them.
  if (!here.length || !there.length) return `Related to ${codes}.`;
  if (!here.some((id) => there.includes(id)))
    return `Takes you from ${columnName(here[0])} across to ${columnName(there[0])}.`;
  if (relation === "up")
    return direct
      ? `Builds on ${codes}.`
      : `Related to ${codes}, but not a direct next step.`;
  if (relation === "same")
    return direct
      ? `Pairs well with ${codes}, at the same level.`
      : `Related to ${codes}, at the same level.`;
  return `Often added after ${codes} to broaden your skills.`;
}

/**
 * The rule printed in a step's "Certification prerequisites" dropdown: what is needed, and that it
 * must be active (a certification that has expired no longer counts).
 * @param {number} count how many certifications the step accepts
 * @param {boolean} all true for a certification earned by collecting all of them
 * @returns {string}
 */
export function prerequisiteNote(count, all) {
  if (count <= 1)
    return "This certification must be active for you to earn this certification.";
  return all
    ? "All of these certifications must be active for you to earn this certification."
    : "At least one of these certifications must be active for you to earn this certification.";
}

/**
 * Whether the part of a font with this unicode-range ("U+20-7E, U+A0-FF") has the letters of English. A font comes in
 * a part for each script, and a download of the poster takes only this one along.
 * @param {string} range
 * @returns {boolean}
 */
export function hasEnglishLetters(range) {
  return range.split(",").some((part) => {
    const [from, to = from] = part
      .trim()
      .replace(/^U\+/i, "")
      .split("-")
      .map((code) => parseInt(code, 16));
    return from <= 0x41 && to >= 0x7a;
  });
}

/**
 * The sizes to try for the PNG of a poster of width x height, the sharpest first: twice the size, held
 * under what browsers allow for a canvas, then what phones allow (16.7 million pixels). A browser that
 * cannot make one gives an empty picture, and the next is tried.
 * @param {number} width
 * @param {number} height
 * @returns {number[]}
 */
export function pngScales(width, height) {
  const within = (/** @type {number} */ side, /** @type {number} */ area) =>
    Math.min(
      2,
      side / Math.max(width, height),
      Math.sqrt(area / (width * height)),
    );
  return [...new Set([within(16000, 120e6), within(4096, 16.7e6)])];
}
