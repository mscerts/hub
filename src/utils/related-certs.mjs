// What the "Related certifications" dropdown of an exam page shows (src/components/RelatedCerts.astro) and what the
// page's Markdown copy says in its place (src/utils/markdown/serializeMdx.ts), worked out from the requirements recorded
// in src/data_files/related-certs.ts. Plain data in, plain data out, so that tests/scripts/related-certs.test.mjs can
// check every exam page without a build.
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";

/**
 * @typedef {{ expert: string, prerequisites: readonly string[], kind: string }} Requirement
 * @typedef {{ id: string, collection: string, data: { title: string, examName?: string } }} Entry
 */

const STATUS_LABELS = {
  BETA: " (beta)",
  RETIRING: " (retiring)",
  RETIRED: " (retired)",
};

/**
 * The page of an exam among the entries of the docs and the archive: `<area>/<code>` in one of the exam areas. The same
 * code also names a study guide course (`courses/<code>`), so the end of the id alone does not tell them apart.
 *
 * @template {{ id: string }} T
 * @param {readonly T[]} entries
 * @param {string} code
 */
export function examPage(entries, code) {
  const ids = EXAM_AREAS.map((area) => `${area}/${code.toLowerCase()}`);
  return entries.find((entry) => ids.includes(entry.id));
}

/**
 * What stands above the certifications: what the requirements are for and, on the page of an Expert exam, whether one
 * of several is enough.
 *
 * @param {Requirement | undefined} requirement
 */
function introOf(requirement) {
  const scope =
    "These requirements apply to earning the Expert certification, not to taking its exam.";
  if (!requirement) return scope;
  if (requirement.prerequisites.length === 1)
    return `${scope} You must earn the following certification.`;
  return `${scope} You must ${
    requirement.kind === "exam"
      ? "pass at least one of the following exams"
      : "earn at least one of the following certifications"
  }.`;
}

/**
 * The requirement of the Expert certification that `code` leads to (undefined for every other exam), the sentences
 * above the list, and one item for each certification that counts: the prerequisites of that Expert certification, then
 * the Expert certifications that `code` is a prerequisite of.
 *
 * Nobody can earn an Expert certification any more once its exam is retired, so nothing qualifies toward it. A retired
 * prerequisite stays and says so, because it still counts for people who hold it.
 *
 * @param {string} code
 * @param {{
 *   requirements: readonly Requirement[],
 *   external: Record<string, { name: string, href: string }>,
 *   entries: readonly Entry[],
 *   statuses: Record<string, Record<string, { text: string }>>,
 * }} data
 */
export function relatedCertifications(
  code,
  { requirements, external, entries, statuses },
) {
  const statusOf = (exam) =>
    examPage(entries, exam)?.collection === "archive"
      ? "RETIRED"
      : (Object.values(statuses).find((area) => area[exam])?.[exam].text ?? "");

  const related = requirements.flatMap((item) => {
    if (item.expert === code)
      return item.prerequisites.map((exam) => ({
        code: exam,
        relation: "Prerequisite",
      }));
    return item.prerequisites.includes(code) &&
      statusOf(item.expert) !== "RETIRED"
      ? [{ code: item.expert, relation: "Qualifies toward" }]
      : [];
  });

  const items = related.map((item) => {
    const page = examPage(entries, item.code);
    if (page)
      return {
        ...item,
        name: page.data.examName ?? page.data.title,
        href: `/certs/${page.collection === "archive" ? "archive/" : ""}${page.id}/`,
        status: STATUS_LABELS[statusOf(item.code)] ?? "",
        external: false,
      };
    const recorded = external[item.code];
    if (!recorded)
      throw new Error(`Related certification page missing: ${item.code}`);
    return {
      ...item,
      name: recorded.name,
      href: `${recorded.href}?WT.mc_id=studentamb_165290`,
      status: "",
      external: true,
    };
  });

  const requirement = requirements.find((item) => item.expert === code);
  return { requirement, intro: introOf(requirement), items };
}
