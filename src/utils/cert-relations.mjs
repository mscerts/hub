// What comes after each certification, from src/data_files/cert-relations.json: one hand-written
// relationship per pair of certifications, each with a level (1 "Next step" to 5 "Stretch or too early",
// defined in the file's `levels`), an optional interest and its own text. The Certification Roadmap's
// `nextSteps` (by exam code) and the Certification Poster's suggested next steps are both built from it
// here, so an edit of the file shows on both pages and in the mega diagram (tools/mega-diagram).
// Nothing here reads a file: callers pass the parsed file and the poster's certifications.

import { certPosterOverlay } from "../data_files/cert-poster-overlay.mjs";
import { posterColumn, posterRow } from "./cert-poster.mjs";

/**
 * The interest of a relationship read one way: "A / B" is A from `from` to `to` and B on the way back of a
 * two-way relationship; an interest without a slash reads the same both ways.
 * @param {string | undefined} interest
 * @param {boolean} forward
 * @returns {string | undefined}
 */
export function interestFor(interest, forward) {
  if (!interest) return undefined;
  const [there, back] = interest.split(" / ");
  return (forward ? there : (back ?? there)).trim() || undefined;
}

/** The levels a step can have, most recommended first. */
export const RELATION_LEVELS = [1, 2, 3, 4, 5];

/** The certifications a step can lead to: live, with exactly one exam that is not retiring or retired. */
function stepExam(cert) {
  if (!cert || cert.retired) return undefined;
  const open = (cert.exams ?? []).filter(
    (exam) =>
      !exam.archived && exam.status !== "RETIRING" && exam.status !== "RETIRED",
  );
  return open.length === 1 ? open[0].code : undefined;
}

/**
 * What to take before a step, as the mega diagram works it out: an explicit `after` on the relationship
 * (only for the way it is written; `[]` switches the advice off), else the Expert rule (a step into an Expert
 * from a certification that neither is one of its prerequisites nor needs one of them: take a prerequisite
 * first, firmly), else the gateway of the target's area (the file's `areas`: a step from Fundamentals or from
 * outside that area into it, other than to the gateway or one of its exceptions: take the gateway first,
 * softly). Returns the exams to take first, whether one of them is enough, how firm it is and the sentence.
 * @returns {{ exams: string[], any: boolean, firm: boolean, text: string } | undefined}
 */
function stepAdvice(file, rel, forward, from, to, bySlug, slugOfExam) {
  const codeOf = (slug) =>
    stepExam(bySlug.get(slug)) ?? bySlug.get(slug)?.exams?.[0]?.code;
  const columns = (cert) =>
    certPosterOverlay.posterBridges?.[cert.slug] ?? [
      posterColumn(cert, certPosterOverlay),
    ];
  const prereqs = (cert) =>
    (cert?.prerequisites ?? []).flatMap((item) => item.certifications ?? []);
  let after = forward && Array.isArray(rel.after) ? rel.after : null;
  let firm = forward && rel.caution === "firm";
  let any = false;
  let advice = forward ? rel.advice : undefined;
  if (after === null && posterRow(to, certPosterOverlay) === "expert") {
    const pre = prereqs(to);
    if (
      pre.length &&
      !pre.includes(from.slug) &&
      !prereqs(from).some((slug) => pre.includes(slug))
    ) {
      after = pre.map(codeOf).filter(Boolean);
      any = true;
      firm = true;
      advice = [file.rules?.expert?.text, file.rules?.expert?.exception]
        .filter(Boolean)
        .join(" ");
    }
  }
  if (after === null) {
    const area = Object.entries(file.areas ?? {}).find(([column]) =>
      columns(to).includes(column),
    );
    const gateway = area && slugOfExam.get(area[1].gateway);
    const fromOutside =
      posterRow(from, certPosterOverlay) === "fundamentals" ||
      !columns(from).includes(area?.[0]);
    if (
      gateway &&
      to.slug !== gateway &&
      from.slug !== gateway &&
      !(area[1].exceptions ?? []).some(
        (code) => slugOfExam.get(code) === to.slug,
      ) &&
      posterRow(to, certPosterOverlay) !== "fundamentals" &&
      fromOutside &&
      !prereqs(to).includes(from.slug)
    ) {
      after = [area[1].gateway];
      firm = false;
    }
  }
  if (!after?.length) return undefined;
  const exams = after
    .map((item) => (bySlug.has(item) ? codeOf(item) : item))
    .filter(Boolean);
  if (!exams.length) return undefined;
  const names = exams.join(any ? " or " : " and ");
  const text = firm
    ? `Take ${names} first.${advice ? ` ${advice}` : ""}`
    : `Possible directly, but recommended to take ${names} first.`;
  return { exams, any, firm, text };
}

/**
 * Every step out of each certification, both directions of a two-way relationship included (the way back
 * at its `reverseLevel` when it has one), without steps into a retired, retiring or combined certification.
 * Every level is kept, as the mega diagram shows it (the pages fold levels 3 to 5 behind "More options").
 * Each list is ordered by level, then by `rank` (which counts both ways of a two-way
 * relationship, as in the mega diagram), then as written in the file. A step carries `first` when something
 * should be taken before it (stepAdvice).
 * @param {{ relations?: { from: string, to: string, level: number, reverseLevel?: number, mutual?: boolean, interest?: string, text: string, rank?: number, unreviewed?: boolean }[] }} file
 * @param {{ slug: string, retired?: boolean, exams: { code: string, archived?: boolean, status?: string | null }[] }[]} certifications
 * @returns {Map<string, { slug: string, level: number, interest?: string, text: string, rank?: number, unreviewed?: boolean, first?: { exams: string[], any: boolean, firm: boolean, text: string } }[]>}
 */
export function relationSteps(file, certifications) {
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  const slugOfExam = new Map();
  for (const cert of [...certifications]
    .filter((cert) => !cert.retired)
    .sort((a, b) => a.exams.length - b.exams.length))
    for (const exam of cert.exams)
      if (!slugOfExam.has(exam.code)) slugOfExam.set(exam.code, cert.slug);
  const out = new Map();
  let order = 0;
  const add = (from, to, level, rel, forward) => {
    const source = bySlug.get(from);
    if (!source || source.retired || !RELATION_LEVELS.includes(level)) return;
    if (!stepExam(bySlug.get(to))) return;
    const first = stepAdvice(
      file,
      rel,
      forward,
      source,
      bySlug.get(to),
      bySlug,
      slugOfExam,
    );
    const interest = interestFor(rel.interest, forward);
    if (!out.has(from)) out.set(from, []);
    out.get(from).push({
      slug: to,
      level,
      ...(interest ? { interest } : {}),
      text: rel.text,
      ...(rel.rank != null ? { rank: rel.rank } : {}),
      ...(rel.unreviewed ? { unreviewed: true } : {}),
      ...(first ? { first } : {}),
      order: order++,
    });
  };
  for (const rel of file.relations ?? []) {
    add(rel.from, rel.to, rel.level, rel, true);
    if (rel.mutual)
      add(rel.to, rel.from, rel.reverseLevel ?? rel.level, rel, false);
  }
  for (const [slug, steps] of out) {
    steps.sort(
      (a, b) =>
        a.level - b.level ||
        (a.rank ?? 999) - (b.rank ?? 999) ||
        a.order - b.order,
    );
    out.set(
      slug,
      steps.map(({ order: _order, ...step }) => step),
    );
  }
  return out;
}

/** The sentence that introduces the exams of a level, ending with a colon. */
export function levelLead(levels, level, count) {
  const lead = levels?.[level]?.lead;
  if (lead) return count > 1 && lead.plural ? lead.plural : (lead.one ?? lead);
  return "Next steps:";
}

/**
 * The Certification Roadmap's `nextSteps` (by exam code) built from the relationships: each exam stands
 * for its most specific live certification (the one with the fewest exams), and the exams of that
 * certification's steps are grouped by level, the most recommended level first. A stage keeps the level,
 * the level's name as its label, a lead sentence as its summary (and as `leads` the sentence for one exam and
 * the one for several, because a page may show fewer or more of them: stageLead in cert-roadmap-nav.mjs) and
 * the text of each step (`steps`, with `first` when something should be taken before it).
 * @param {{ levels?: Record<string, { name: string, lead?: { one: string, plural?: string } }>, relations?: object[] }} file
 * @param {{ slug: string, retired?: boolean, exams: { code: string }[] }[]} certifications
 * @param {Record<string, { label: string, step: string }>} [buttons] a button to a question of the roadmap, by exam code
 */
export function examNextSteps(file, certifications, buttons = {}) {
  const steps = relationSteps(file, certifications);
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  const live = certifications
    .filter((cert) => !cert.retired)
    .sort((a, b) => a.exams.length - b.exams.length);
  const certOf = new Map();
  for (const cert of live)
    for (const exam of cert.exams)
      if (!certOf.has(exam.code)) certOf.set(exam.code, cert.slug);
  /** @type {Record<string, any>} */
  const result = {};
  for (const [code, slug] of [...certOf].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const stages = [];
    for (const level of RELATION_LEVELS) {
      const own = (steps.get(slug) ?? [])
        .filter((step) => step.level === level)
        .map((step) => ({ ...step, exam: stepExam(bySlug.get(step.slug)) }))
        .filter((step) => step.exam && step.exam !== code);
      if (!own.length) continue;
      const leads = [1, 2].map((count) => levelLead(file.levels, level, count));
      stages.push({
        label: file.levels?.[level]?.name ?? `Level ${level}`,
        level,
        summary: levelLead(file.levels, level, own.length),
        ...(leads[0] === leads[1] ? {} : { leads }),
        exams: own.map((step) => step.exam),
        steps: own.map((step) => ({
          exam: step.exam,
          text: step.text,
          ...(step.interest ? { interest: step.interest } : {}),
          ...(step.first ? { first: step.first } : {}),
        })),
      });
    }
    if (!stages.length) continue;
    const [first, ...after] = stages;
    result[code] = {
      ...first,
      ...(after.length ? { after } : {}),
      ...(buttons[code] ? { to: buttons[code] } : {}),
    };
  }
  return result;
}
