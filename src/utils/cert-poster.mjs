// The certification poster: every Microsoft certification that has an exam the
// hub covers, placed in a hub area and a tier, with its exams (hub page,
// status badge, retirement date), its prerequisites and the certifications it
// qualifies toward. Built from data, nothing drawn by hand:
//   - src/data_files/learn-exams.json (New Exam Monitor): certifications with
//     their title, products, exams and Learn's type, levels and roles;
//   - the hub's exam pages (live and archived): which exams have a page, and in
//     which area;
//   - src/data_files/exam-status.mjs: the badges (NEW, BETA, RETIRING, ...);
//   - src/data_files/retiring-exams.json: retirement dates and replacements;
//   - src/data_files/related-certs.ts: the Expert prerequisites, as verified;
//   - src/data_files/cert-poster-overlay.mjs: the few facts Learn's data lacks.
// Pure: the caller passes the data in, so the tests can build a map from
// fixtures and the site from its collections.

import { lastDayOver, prettyDate } from "./cert-poster-plan.mjs";

/**
 * @typedef {object} MapExam
 * @property {string} code
 * @property {string} name
 * @property {string} href the hub page, live or archived
 * @property {boolean} archived
 * @property {string | null} status the badge text (NEW, BETA, RETIRING, RETIRED, ...)
 * @property {string | null} retirementDate YYYY-MM-DD
 * @property {string | null} replacementCode
 *
 * @typedef {object} MapPrerequisite
 * @property {string} code the prerequisite exam
 * @property {string | null} href its hub page
 * @property {boolean} archived
 * @property {string[]} certifications the slugs of the certifications on the poster that have the exam
 *
 * @typedef {object} MapCertification
 * @property {string} slug
 * @property {string} title
 * @property {string} name the title without its program prefix
 * @property {string} area the hub area most of its exams are in
 * @property {string} tier fundamentals, associate, specialty, expert or business
 * @property {string} type
 * @property {string[]} levels
 * @property {string[]} roles
 * @property {string[]} products
 * @property {boolean} beta
 * @property {string} learnUrl
 * @property {string | null} note
 * @property {string | null} focus what it is about where its name alone would mislead, shown in the next-steps diagram
 * @property {MapExam[]} exams
 * @property {MapExam[]} earlierExams exams of the certification that retired while it went on with another exam
 * @property {boolean} retired every exam retired
 * @property {string | null} retirementDate the day Microsoft retired the certification itself (Learn's table)
 * @property {MapPrerequisite[]} prerequisites
 * @property {{ kind: string, source: string | null } | null} requirement
 * @property {string[]} qualifiesToward slugs of the live certifications this one is a prerequisite of
 * @property {string[]} replacedBy slugs of the live certifications whose exams replaced this one's
 * @property {string[]} replaces slugs of the certifications this one's exams replaced
 * @property {string[]} prerequisiteCertifications slugs of the certifications it is earned by
 *   collecting, all of them needed (overlay prerequisiteCertifications)
 * @property {{ designation: string, required: boolean }[]} partner the Microsoft AI Cloud Partner
 *   Program designations it counts toward, from the hub's partner guide (partnerDesignations)
 *
 * @typedef {object} UnplacedExam
 * @property {string} code
 * @property {string} name
 * @property {string} href
 * @property {string} area
 * @property {string | null} status
 */

export const TIERS = Object.freeze([
  { id: "fundamentals", name: "Fundamentals" },
  { id: "associate", name: "Associate" },
  { id: "specialty", name: "Specialty" },
  { id: "expert", name: "Expert" },
  { id: "business", name: "Business" },
]);

// The sidebar's names and order of the exam areas (src/data_files/docs-sidebar.ts).
export const AREAS = Object.freeze([
  { id: "azure", name: "Azure" },
  { id: "github", name: "GitHub" },
  { id: "aibusiness", name: "AI Business" },
  { id: "microsoft365", name: "Microsoft 365" },
  { id: "office", name: "Microsoft Office Specialist" },
  { id: "security", name: "Security & Identity" },
  { id: "power", name: "Power Platform" },
  { id: "dynamics", name: "Dynamics 365" },
]);

const TRACKING = "?WT.mc_id=studentamb_165290";
const TIER_IDS = new Set(TIERS.map((tier) => tier.id));
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The tier of a certification: the overlay first, then the level its title ends with
 * ("... Associate", "Excel Expert (Microsoft 365 Apps)"; Learn renamed DP-420's certification to an
 * Associate but still files it as a specialty), then Learn's type (specialty, business), then its
 * level (beginner is Fundamentals, advanced is Expert, the rest Associate).
 */
export function certTier(cert, overlay = {}) {
  const forced = overlay.tiers?.[cert.slug];
  if (forced) return forced;
  const suffix = String(cert.title ?? "").match(
    /\b(Fundamentals|Associate|Expert|Specialty)\s*(?:\([^)]*\))?\s*$/i,
  )?.[1];
  if (suffix) return suffix.toLowerCase();
  if (cert.type === "specialty") return "specialty";
  if (cert.type === "business") return "business";
  const levels = cert.levels ?? [];
  if (levels.includes("beginner")) return "fundamentals";
  if (levels.includes("advanced")) return "expert";
  return "associate";
}

/**
 * The title without its program prefix ("Microsoft Certified: ", "GitHub Certified: ", ...). A title
 * that would be left with only its level ("Microsoft Office Specialist: Expert (Microsoft 365 Apps)")
 * keeps its prefix.
 */
export function shortTitle(title) {
  const full = String(title ?? "").trim();
  const short = full
    .replace(
      /^(?:Microsoft Certified|GitHub Certified|Microsoft 365 Certified|Microsoft Office Specialist):\s*/i,
      "",
    )
    .trim();
  return /^(?:Associate|Expert)\b/i.test(short) ? full : short;
}

/** The hub address of an exam page. */
export function examHref(code, page) {
  const id = `${page.area}/${code.toLowerCase()}`;
  return page.archived ? `/certs/archive/${id}/` : `/certs/${id}/`;
}

/** The badge of every exam code, from the shape of examStatuses (area -> code -> badge). */
function statusByCode(statuses) {
  const out = new Map();
  for (const exams of Object.values(statuses ?? {}))
    for (const [code, status] of Object.entries(exams ?? {}))
      out.set(code, status.text);
  return out;
}

// The Microsoft AI Cloud Partner Program designations, in the order of the hub's partner guide
// (src/content/docs/guide/partneremployees.mdx), which lists the certifications each one counts.
export const PARTNER_GUIDE_HREF =
  "/certs/guide/partneremployees/#new-microsoft-partner-designations";

/** A certification's name in the partner guide or on Learn, for comparing the two. */
export function partnerName(text) {
  return text
    .replace(/\*\([^)]*\)\*/g, " ") // the guide's notes: *(retired June 30, 2026; ...)*
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\([^)]*\)/g, " ")
    .replace(/^\s*\d+\+\s*(people|person):\s*/i, "")
    .replace(/^(microsoft|microsoft 365|github) certified:\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The certifications each partner designation counts, read from the hub's partner guide: its
 * "Designation requirements by solution area" tabs, one per designation (the Enterprise and SMB
 * tabs inside one are the same designation), each listing its certifications under a "Required",
 * "Scored", "Intermediate certifications" or "Advanced certifications" line. A listed
 * certification links its exam page, or is only named (a retired one, or one without a page yet).
 * Returns { byCode, byName }: exam code, or the certification's name (partnerName), ->
 * [{ designation, required }], required when it is a required step in any tab of the designation.
 */
export function partnerDesignations(guide) {
  const byCode = new Map();
  const byName = new Map();
  const add = (map, key, designation, required) => {
    const list = map.get(key) ?? [];
    const known = list.find((entry) => entry.designation === designation);
    if (known) known.required ||= required;
    else list.push({ designation, required });
    map.set(key, list);
  };
  const lines = guide.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    /^###\s+Designation requirements/i.test(line),
  );
  if (start < 0) return { byCode, byName };
  const labels = [];
  let mode = null;
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const open = line.match(/<TabItem\s+label="([^"]+)"/);
    if (open) {
      labels.push(open[1]);
      mode = null;
      continue;
    }
    if (/<\/TabItem>/.test(line)) {
      labels.pop();
      mode = null;
      continue;
    }
    const text = line.trim();
    if (/^(\*\*)?Required\b/i.test(text)) mode = "required";
    else if (
      /^(\*\*)?(Scored|Intermediate certifications|Advanced certifications)\b/i.test(
        text,
      )
    )
      mode = "scored";
    if (!mode || !text.startsWith("- ")) continue;
    const designation = [...labels]
      .reverse()
      .find((label) => !/^(Enterprise|SMB)$/i.test(label));
    if (!designation) continue;
    const required = mode === "required";
    const item = text.slice(2);
    for (const match of item.matchAll(
      /\/certs\/(?:archive\/)?[a-z0-9]+\/([a-z]{2,3}-\d{3,4})\//g,
    ))
      add(byCode, match[1].toUpperCase(), designation, required);
    // One certification per line (a line with " OR " names two, each with its link).
    if (!/\sOR\s/.test(item))
      add(byName, partnerName(item), designation, required);
  }
  return { byCode, byName };
}

/**
 * Build the poster.
 *
 * @param {object} input
 * @param {{ certifications: object[], exams: object[] }} input.tracker learn-exams.json
 * @param {Map<string, { area: string, archived: boolean, name?: string }>} input.pages exam code -> hub page
 * @param {object} [input.statuses] visibleExamStatuses(): area -> code -> { text }
 * @param {object[]} [input.retiring] retiring-exams.json `exams`
 * @param {readonly object[]} [input.retirements] retirement-schedule.json `rows`: Microsoft Learn's
 *   retirement tables. A certification Learn lists as recently retired is on the poster (as retired) when
 *   the hub has a page, live or archived, for one of its exams, even after Learn's certification list
 *   dropped it; a retired exam of a certification that goes on is listed with it as an earlier exam.
 *   Learn keeps a row for 12 months, so the poster shows what retired in the last year.
 * @param {readonly object[]} [input.requirements] certificationRequirements
 * @param {object} [input.overlay] certPosterOverlay
 * @param {{ byCode: Map<string, { designation: string, required: boolean }[]>, byName: Map<string, { designation: string, required: boolean }[]> }} [input.partners]
 *   partnerDesignations() of the hub's partner guide
 * @returns {{ certifications: MapCertification[], unplaced: UnplacedExam[], problems: string[] }} `unplaced`: the live
 *   exam pages no certification on the poster lists yet (a new exam announced before Learn lists its
 *   certification), shown apart on the page. An exam Microsoft is only considering (POTENTIAL) is not one of
 *   them: nothing says that it will be on a certification one day. `problems`: data that contradicts itself, for the tests.
 */
export function buildCertPoster({
  tracker,
  pages,
  statuses = {},
  retiring = [],
  retirements = [],
  requirements = [],
  overlay = {},
  partners = { byCode: new Map(), byName: new Map() },
}) {
  const problems = [];
  const status = statusByCode(statuses);
  const retirement = new Map(retiring.map((entry) => [entry.code, entry]));
  const examNames = new Map(
    (tracker.exams ?? []).map((exam) => [exam.code, exam.name]),
  );
  // Learn's retirement tables: the certifications retired in the last year, and the exams.
  const retiredRows = retirements.filter((row) => row.status === "retired");
  const retiredCerts = new Map(
    retiredRows
      .filter(
        (row) =>
          row.source === "credentials" &&
          row.kind === "certification" &&
          row.slug,
      )
      .map((row) => [row.slug, row]),
  );
  const retiredExams = retiredRows.filter(
    (row) => row.source === "exams" && row.kind === "exam" && row.code,
  );
  const examRetired = new Map(retiredExams.map((row) => [row.code, row.date]));
  const tracked = tracker.certifications ?? [];
  const trackedSlugs = new Set(tracked.map((cert) => cert.slug));
  // A retired certification Learn's certification list no longer has: its title and exams come from
  // the retirement tables.
  const fromRetirements = [...retiredCerts.values()]
    .filter((row) => !trackedSlugs.has(row.slug))
    .map((row) => ({
      slug: row.slug,
      title: row.name,
      exams: retiredExams
        .filter((exam) => exam.slug === row.slug)
        .map((exam) => exam.code),
    }));
  const known = new Set([
    ...trackedSlugs,
    ...fromRetirements.map((cert) => cert.slug),
  ]);

  for (const slug of [
    ...Object.keys(overlay.exams ?? {}),
    ...Object.keys(overlay.tiers ?? {}),
    ...Object.keys(overlay.notes ?? {}),
    ...Object.keys(overlay.focus ?? {}),
    ...Object.keys(overlay.posterColumns ?? {}),
    ...Object.keys(overlay.posterRows ?? {}),
    ...Object.keys(overlay.posterBridges ?? {}),
  ])
    if (!known.has(slug))
      problems.push(
        `overlay: "${slug}" is not a certification in learn-exams.json`,
      );
  for (const [slug, tier] of Object.entries(overlay.tiers ?? {}))
    if (!TIER_IDS.has(tier))
      problems.push(`overlay: "${slug}" has an unknown tier "${tier}"`);
  for (const [slug, codes] of Object.entries(overlay.exams ?? {}))
    for (const code of codes)
      if (!pages.has(code))
        problems.push(
          `overlay: "${slug}" names ${code}, which has no hub page`,
        );

  /** @type {MapCertification[]} */
  const certifications = [];
  for (const cert of [...tracked, ...fromRetirements]) {
    const codes = overlay.exams?.[cert.slug] ?? cert.exams ?? [];
    const covered = codes.filter((code) => pages.has(code)).sort(byCode);
    // A certification is on the poster when the hub covers one of its exams.
    if (!covered.length) continue;
    const exams = covered.map((code) => {
      const page = pages.get(code);
      const retires = retirement.get(code);
      return {
        code,
        name: page.name || examNames.get(code) || "",
        href: examHref(code, page),
        archived: page.archived,
        status: status.get(code) ?? (page.archived ? "RETIRED" : null),
        retirementDate:
          retires?.retirementDate ?? examRetired.get(code) ?? null,
        replacementCode:
          retires?.replacementCode ?? overlay.replacements?.[code] ?? null,
      };
    });
    // The area most of its exams are in; the first exam's on a tie.
    const count = new Map();
    for (const code of covered)
      count.set(
        pages.get(code).area,
        (count.get(pages.get(code).area) ?? 0) + 1,
      );
    const area = [...count].reduce((best, entry) =>
      entry[1] > best[1] ? entry : best,
    )[0];
    // Every exam retired: the certification can no longer be earned this way.
    const retired = exams.every((exam) => exam.status === "RETIRED");
    certifications.push({
      slug: cert.slug,
      title: cert.title,
      name: shortTitle(cert.title),
      area,
      tier: certTier(cert, overlay),
      type: cert.type ?? "",
      levels: cert.levels ?? [],
      roles: cert.roles ?? [],
      products: cert.products ?? [],
      beta: cert.beta === true,
      learnUrl: `https://learn.microsoft.com/credentials/certifications/${cert.slug}/${TRACKING}`,
      note: overlay.notes?.[cert.slug] ?? null,
      // What to prepare for, so nothing for a certification nobody can plan any more.
      focus: retired ? null : (overlay.focus?.[cert.slug] ?? null),
      exams,
      earlierExams: [],
      retired,
      retirementDate: retiredCerts.get(cert.slug)?.date ?? null,
      prerequisites: [],
      requirement: null,
      qualifiesToward: [],
      replacedBy: [],
      replaces: [],
      prerequisiteCertifications: [],
      partner: [],
    });
  }

  // A retired exam with a hub page whose certification went on with another exam (AI-900 for
  // Azure AI Fundamentals, AZ-800 and AZ-801 for Windows Server): found by the certification's
  // address in Learn's table, its exact title, or the replacement exam of retiring-exams.json.
  const onMap = new Set(
    certifications.flatMap((cert) => cert.exams.map((exam) => exam.code)),
  );
  for (const row of retiredExams) {
    const page = pages.get(row.code);
    if (!page || onMap.has(row.code)) continue;
    const replacement = retirement.get(row.code)?.replacementCode;
    const owner =
      certifications.find((cert) => row.slug && cert.slug === row.slug) ??
      certifications.find((cert) => cert.title === row.name) ??
      certifications.find(
        (cert) =>
          replacement && cert.exams.some((exam) => exam.code === replacement),
      );
    if (!owner) continue;
    owner.earlierExams.push({
      code: row.code,
      name: page.name || examNames.get(row.code) || "",
      href: examHref(row.code, page),
      archived: page.archived,
      status: "RETIRED",
      retirementDate: row.date,
      replacementCode: replacement ?? null,
    });
    onMap.add(row.code);
  }
  for (const cert of certifications)
    cert.earlierExams.sort((a, b) => byCode(a.code, b.code));

  // Prerequisites are recorded per Expert exam; a certification gets those of its exams. A
  // prerequisite exam may be retired (AZ-204 for AZ-400): it then has only its archived page.
  const certsOf = (code) =>
    certifications.filter((cert) =>
      cert.exams.some((exam) => exam.code === code),
    );
  for (const requirement of requirements) {
    const experts = certsOf(requirement.expert);
    if (!experts.length)
      problems.push(
        `related-certs: no certification on the poster has the exam ${requirement.expert}`,
      );
    for (const code of requirement.prerequisites) {
      const sources = certsOf(code);
      const page = pages.get(code);
      if (!sources.length && !page)
        problems.push(
          `related-certs: ${code} has neither a certification on the poster nor a hub page`,
        );
      for (const expert of experts) {
        // "exam": pass at least one of the exams; "certification": hold one of the certifications.
        expert.requirement = {
          kind: requirement.kind ?? "certification",
          source: requirement.source ?? null,
        };
        if (!expert.prerequisites.some((item) => item.code === code))
          expert.prerequisites.push({
            code,
            href: page ? examHref(code, page) : null,
            archived: page?.archived ?? false,
            certifications: sources.map((source) => source.slug),
          });
        // Nobody can earn a retired Expert certification any more, so nothing counts toward it. The
        // dropdown on the exam pages has the same rule (related-certs.mjs).
        if (expert.retired) continue;
        for (const source of sources)
          if (!source.qualifiesToward.includes(expert.slug))
            source.qualifiesToward.push(expert.slug);
      }
    }
  }

  // A retiring or retired certification and the certifications of the exams that replaced it.
  for (const [code, replacement] of Object.entries(overlay.replacements ?? {}))
    if (!pages.has(code) || !pages.has(replacement))
      problems.push(
        `overlay: the replacement ${code} → ${replacement} names an exam without a hub page`,
      );
  for (const cert of certifications)
    for (const exam of cert.exams) {
      if (!exam.replacementCode) continue;
      for (const other of certifications)
        if (
          other !== cert &&
          !other.retired &&
          other.exams.some((item) => item.code === exam.replacementCode)
        ) {
          if (!cert.replacedBy.includes(other.slug))
            cert.replacedBy.push(other.slug);
          if (!other.replaces.includes(cert.slug))
            other.replaces.push(cert.slug);
        }
    }

  // Certifications earned by collecting others (the combined MOS certifications): all are needed.
  for (const [slug, required] of Object.entries(
    overlay.prerequisiteCertifications ?? {},
  )) {
    const target = certifications.find((cert) => cert.slug === slug);
    if (!target) {
      problems.push(
        `overlay: prerequisiteCertifications "${slug}" is not a certification on the poster`,
      );
      continue;
    }
    for (const other of required) {
      const source = certifications.find((cert) => cert.slug === other);
      if (!source) {
        problems.push(
          `overlay: prerequisiteCertifications "${slug}" names "${other}", which is not a certification on the poster`,
        );
        continue;
      }
      if (!target.prerequisiteCertifications.includes(other))
        target.prerequisiteCertifications.push(other);
      if (!source.qualifiesToward.includes(slug))
        source.qualifiesToward.push(slug);
    }
  }

  // The partner designations a certification counts toward: those of its exams, its earlier
  // exams included (Windows Server Hybrid Administrator still counts with AZ-800 and AZ-801).
  for (const cert of certifications) {
    for (const entry of [
      ...[...cert.exams, ...cert.earlierExams].flatMap(
        (exam) => partners.byCode.get(exam.code) ?? [],
      ),
      ...(partners.byName.get(partnerName(cert.title)) ?? []),
    ]) {
      const known = cert.partner.find(
        (other) => other.designation === entry.designation,
      );
      if (known) known.required ||= entry.required;
      else cert.partner.push({ ...entry });
    }
  }

  // The live exam pages no certification on the poster lists yet.
  const placed = new Set(
    certifications.flatMap((cert) => cert.exams.map((exam) => exam.code)),
  );
  const unplaced = [...pages]
    .filter(
      ([code, page]) =>
        !page.archived && !placed.has(code) && status.get(code) !== "POTENTIAL",
    )
    .map(([code, page]) => ({
      code,
      name: page.name || examNames.get(code) || "",
      href: examHref(code, page),
      area: page.area,
      status: status.get(code) ?? null,
    }))
    .sort((x, y) => byCode(x.code, y.code));

  const areaOrder = new Map(AREAS.map((area, index) => [area.id, index]));
  const tierOrder = new Map(TIERS.map((tier, index) => [tier.id, index]));
  certifications.sort(
    (a, b) =>
      (areaOrder.get(a.area) ?? 99) - (areaOrder.get(b.area) ?? 99) ||
      (tierOrder.get(a.tier) ?? 99) - (tierOrder.get(b.tier) ?? 99) ||
      byCode(a.exams[0].code, b.exams[0].code) ||
      byCode(a.slug, b.slug),
  );
  return { certifications, unplaced, problems };
}

// --- The poster ---------------------------------------------------------------------------------
// The layout of Microsoft's certification poster (aka.ms/TrainCertPoster): solution areas across,
// certification types down, each certification a tile. The hub splits Microsoft's two big solution
// areas into a column per product family, gives GitHub a column of its own (Microsoft spreads it over
// Specialty and Security) and adds the Microsoft Office Specialist certifications, which Microsoft's
// poster leaves out.

export const POSTER_ROWS = Object.freeze([
  {
    id: "fundamentals",
    name: "Fundamentals",
    tagline: "Start with the core concepts",
  },
  { id: "associate", name: "Associate", tagline: "The skills of a job role" },
  {
    id: "expert",
    name: "Expert",
    tagline: "Advanced skills, often after an Associate",
  },
  { id: "specialty", name: "Specialty", tagline: "Go deep on one product" },
  { id: "business", name: "Business", tagline: "Skills for business roles" },
]);

/**
 * @typedef {{ row: string, left: string, right: string, certs: MapCertification[] }} PosterBridge
 *   Tiles of one poster row that sit across the line between the columns `left` and `right`.
 */

// Microsoft's solution areas, shown as a heading over their columns.
export const POSTER_GROUPS = Object.freeze([
  { id: "cloud", name: "Cloud & AI Platforms" },
  { id: "business-solutions", name: "AI Business Solutions" },
]);

// A certification goes to the first column whose `areas` has its hub area and whose `prefixes`, when
// there are any, has the prefix of its first exam (AZ, AI, DP).
export const POSTER_COLUMNS = Object.freeze([
  {
    id: "azure-infrastructure",
    name: "Azure Infrastructure",
    group: "cloud",
    areas: ["azure"],
    prefixes: ["AZ"],
  },
  {
    id: "azure-ai",
    name: "Azure AI",
    group: "cloud",
    areas: ["azure"],
    prefixes: ["AI"],
  },
  {
    id: "azure-data",
    name: "Azure Data",
    group: "cloud",
    areas: ["azure"],
    prefixes: ["DP"],
  },
  {
    id: "microsoft365",
    name: "Microsoft 365",
    group: "business-solutions",
    areas: ["microsoft365"],
  },
  {
    id: "aibusiness",
    name: "AI Business",
    group: "business-solutions",
    areas: ["aibusiness"],
  },
  {
    id: "power",
    name: "Power Platform",
    group: "business-solutions",
    areas: ["power"],
  },
  {
    id: "dynamics",
    name: "Dynamics 365",
    group: "business-solutions",
    areas: ["dynamics"],
  },
  { id: "security", name: "Security", group: null, areas: ["security"] },
  { id: "github", name: "GitHub", group: null, areas: ["github"] },
  {
    id: "office",
    name: "Microsoft Office Specialist",
    group: null,
    areas: ["office"],
  },
]);

// The tallest a stack of tiles should get before a column takes a second stack.
const STACK_HEIGHT = 6;

const ROW_IDS = new Set(POSTER_ROWS.map((row) => row.id));
const COLUMN_IDS = new Set(POSTER_COLUMNS.map((column) => column.id));

/** The poster row of a certification: the overlay, then its tier; the MOS certifications are Business. */
export function posterRow(cert, overlay = {}) {
  const forced = overlay.posterRows?.[cert.slug];
  if (forced) return forced;
  if (cert.tier === "business") return "business";
  // The Microsoft Office Specialist certifications are business skills at every level.
  if (cert.area === "office") return "business";
  if (cert.tier === "fundamentals") return "fundamentals";
  if (cert.tier === "specialty") return "specialty";
  if (cert.tier === "expert") return "expert";
  return "associate";
}

/**
 * The poster row of each exam: the row of the first certification that lists it, live certifications
 * before retired ones. The Certification Roadmap names the tier of an exam card with it, so the
 * roadmap and the poster never disagree (an exam page's How to Prepare card is checked against it
 * in tests/scripts/cert-poster.test.mjs).
 * @returns {Map<string, string>} exam code -> poster row id
 */
export function posterRowsByExam(certifications, overlay = {}) {
  const rows = new Map();
  const ordered = [...certifications].sort(
    (a, b) => Number(Boolean(a.retired)) - Number(Boolean(b.retired)),
  );
  for (const cert of ordered)
    for (const exam of cert.exams)
      if (!rows.has(exam.code)) rows.set(exam.code, posterRow(cert, overlay));
  return rows;
}

// An exam code in running text ("AZ-104").
const EXAM_CODE = /\b[A-Z]{2}-\d{3}\b/g;

/**
 * What comes after each certification, for the poster's suggested next steps: the Certification
 * Roadmap's `nextSteps` (by exam: the next exams, then later stages; built from the relationships in
 * src/data_files/cert-relations.json by readRoadmap) turned into certifications. A stage built from the
 * relationships carries its level (1 to 5): levels 1 and 2 are direct steps, the others are not, and the text
 * of each step goes along as `notes` (by certification).
 * An exam stands for its most specific live certification (the one with the fewest exams), so a
 * Microsoft Office Specialist exam leads to its own certification, not to a combined one, and a combined
 * certification gathers the steps of its exams without its own parts.
 * @param {{ slug: string, retired?: boolean, exams: { code: string }[], prerequisiteCertifications?: string[] }[]} certifications
 * @param {Record<string, { label?: string, level?: number, summary?: string, exams: string[], steps?: { exam: string, text: string, interest?: string }[], after?: { label?: string, level?: number, summary?: string, exams: string[], steps?: { exam: string, text: string, interest?: string }[] }[] }>} [nextSteps]
 * @returns {Record<string, { label: string, level?: number, summary?: string, direct: boolean, slugs: string[], notes?: Record<string, string>, interests?: Record<string, string>, firsts?: Record<string, { exams: string[], any: boolean, firm: boolean, text: string }>, mentioned?: string[] }[]>}
 */
export function certNextSteps(certifications, nextSteps = {}) {
  const live = certifications
    .filter((cert) => !cert.retired)
    .sort((a, b) => a.exams.length - b.exams.length);
  const certOf = new Map();
  for (const cert of live)
    for (const exam of cert.exams)
      if (!certOf.has(exam.code)) certOf.set(exam.code, cert.slug);
  /** @type {Record<string, { label: string, level?: number, summary?: string, direct: boolean, slugs: string[], notes?: Record<string, string>, interests?: Record<string, string>, firsts?: Record<string, { exams: string[], any: boolean, firm: boolean, text: string }>, mentioned?: string[] }[]>} */
  const result = {};
  for (const cert of live) {
    const groups = [];
    for (const exam of cert.exams) {
      const entry = nextSteps[exam.code];
      if (!entry) continue;
      const stages = [
        {
          label: entry.label || "Next steps",
          level: entry.level,
          summary: entry.summary,
          direct: entry.level ? entry.level <= 2 : true,
          exams: entry.exams,
          steps: entry.steps,
        },
        ...(entry.after ?? []).map((stage) => ({
          label: stage.label || "Later",
          level: stage.level,
          summary: stage.summary,
          direct: stage.level ? stage.level <= 2 : false,
          exams: stage.exams,
          steps: stage.steps,
        })),
      ];
      for (const stage of stages) {
        const slugs = [
          ...new Set(
            stage.exams
              .map((code) => certOf.get(code))
              .filter((slug) => slug && slug !== cert.slug),
          ),
        ];
        // The other certifications the explanation names (a prerequisite of a next step, the exam
        // that leads to it): the panel shows them with the stage, so the text names no exam that has
        // no button. The text of each step (notes) is shown on its own, under "Why these", and adds none.
        const own = new Set(cert.exams.map((e) => e.code));
        /** @type {Record<string, string>} */
        const notes = {};
        // what to take before a step (cert-relations.mjs), shown unless the visitor holds or plans it
        /** @type {Record<string, { exams: string[], any: boolean, firm: boolean, text: string }>} */
        const firsts = {};
        // the interest a step is for, when its relationship names one
        /** @type {Record<string, string>} */
        const interests = {};
        for (const step of stage.steps ?? []) {
          const slug = certOf.get(step.exam);
          if (slug && slugs.includes(slug) && !notes[slug]) {
            notes[slug] = step.text;
            if (step.first) firsts[slug] = step.first;
            if (step.interest) interests[slug] = step.interest;
          }
        }
        const mentioned = [
          ...new Set(
            (stage.summary?.match(EXAM_CODE) ?? [])
              .filter((code) => !own.has(code))
              .map((code) => certOf.get(code))
              .filter(
                (slug) => slug && slug !== cert.slug && !slugs.includes(slug),
              ),
          ),
        ];
        if (slugs.length)
          groups.push({
            label: stage.label,
            ...(stage.level ? { level: stage.level } : {}),
            ...(stage.summary ? { summary: stage.summary } : {}),
            direct: stage.direct,
            slugs,
            ...(Object.keys(notes).length ? { notes } : {}),
            ...(Object.keys(interests).length ? { interests } : {}),
            ...(Object.keys(firsts).length ? { firsts } : {}),
            ...(mentioned.length ? { mentioned } : {}),
          });
      }
    }
    // A certification of several exams, such as a combined Microsoft Office Specialist one, gathers the steps of
    // each exam: not its own parts (the certifications of its exams and those it is earned by collecting), and
    // one group per level.
    const merged = [];
    if (cert.exams.length > 1) {
      const parts = new Set([
        ...cert.exams.map((exam) => certOf.get(exam.code)),
        ...(cert.prerequisiteCertifications ?? []),
      ]);
      for (const group of groups) {
        const slugs = group.slugs.filter((slug) => !parts.has(slug));
        if (!slugs.length) continue;
        const same = merged.find(
          (other) => other.label === group.label && other.level === group.level,
        );
        if (!same) {
          merged.push({ ...group, slugs });
          continue;
        }
        for (const slug of slugs)
          if (!same.slugs.includes(slug)) {
            same.slugs.push(slug);
            if (group.notes?.[slug])
              same.notes = { ...same.notes, [slug]: group.notes[slug] };
            if (group.interests?.[slug])
              same.interests = {
                ...same.interests,
                [slug]: group.interests[slug],
              };
            if (group.firsts?.[slug])
              same.firsts = { ...same.firsts, [slug]: group.firsts[slug] };
          }
      }
    } else merged.push(...groups);
    if (merged.length) result[cert.slug] = merged;
  }
  return result;
}

/** The poster column of a certification: the overlay, then its hub area and exam prefix. */
export function posterColumn(cert, overlay = {}) {
  const forced = overlay.posterColumns?.[cert.slug];
  if (forced) return forced;
  const prefix = cert.exams?.[0]?.code.split("-")[0];
  const inArea = POSTER_COLUMNS.filter((column) =>
    column.areas.includes(cert.area),
  );
  return (
    inArea.find(
      (column) => !column.prefixes || column.prefixes.includes(prefix),
    ) ??
    inArea[0] ??
    POSTER_COLUMNS[0]
  ).id;
}

// The family of a certification in its cell: its exam prefix (AZ, DP, MB), or its hub area for
// Microsoft 365, whose MD and MS certifications belong together. The Office Specialist certifications
// are all in one cell: a family for each level of the combined ones (Associate, then Expert), and one
// for those that count toward neither (Excel for accounting).
const familyOf = (cert) => {
  if (cert.area === "microsoft365") return cert.area;
  if (cert.area !== "office") return cert.exams[0].code.split("-")[0];
  const collected =
    cert.qualifiesToward?.length || cert.prerequisiteCertifications?.length;
  return collected ? `office-${cert.tier}` : "office";
};

/**
 * The tiles of one cell in the order of the poster: families of the same exam prefix (AZ, DP, MB)
 * together, each sorted by exam code, an Expert right after its last prerequisite in the family and
 * a certification whose exams all belong to others of its family (the combined MOS ones) last.
 * A certification the overlay's `posterAfter` names is placed right after the certification it
 * names (AI-200 after AZ-104), in that certification's family, when that one is in the same cell.
 */
export function orderCell(certs, overlay = {}) {
  const after = overlay.posterAfter ?? {};
  const slugs = new Set(certs.map((cert) => cert.slug));
  const follower = (cert) =>
    after[cert.slug] && slugs.has(after[cert.slug]) ? after[cert.slug] : null;
  const families = new Map();
  for (const cert of [...certs]
    .filter((cert) => !follower(cert))
    .sort((a, b) => byCode(a.exams[0].code, b.exams[0].code)))
    families.set(familyOf(cert), [
      ...(families.get(familyOf(cert)) ?? []),
      cert,
    ]);
  const followers = certs
    .filter((cert) => follower(cert))
    .sort((a, b) => byCode(a.exams[0].code, b.exams[0].code));
  return [...families.values()].map((family) => {
    const ordered = family.filter((cert) => cert.tier !== "expert");
    for (const expert of family.filter((cert) => cert.tier === "expert")) {
      const codes = new Set(expert.prerequisites.map((item) => item.code));
      let at = -1;
      ordered.forEach((cert, index) => {
        if (cert.exams.some((exam) => codes.has(exam.code))) at = index;
      });
      // After its prerequisite's own Experts, so AZ-305, AZ-400 and AZ-401 stay in code order.
      while (
        at >= 0 &&
        at + 1 < ordered.length &&
        ordered[at + 1].tier === "expert"
      )
        at++;
      ordered.splice(at >= 0 ? at + 1 : ordered.length, 0, expert);
    }
    // A certification whose exams are all those of smaller certifications of the family combines
    // them (the MOS Associate and Expert): it comes last.
    const combines = (cert) =>
      cert.exams.length > 1 &&
      cert.exams.every((exam) =>
        family.some(
          (other) =>
            other.exams.length < cert.exams.length &&
            other.exams.some((item) => item.code === exam.code),
        ),
      );
    const result = [
      ...ordered.filter((cert) => !combines(cert)),
      ...ordered.filter(combines),
    ];
    // A follower goes right after the certification it follows (after that one's own followers).
    for (const cert of followers) {
      const at = result.findIndex((item) => item.slug === follower(cert));
      if (at < 0) continue;
      let to = at + 1;
      while (to < result.length && follower(result[to]) === follower(cert))
        to++;
      result.splice(to, 0, cert);
    }
    return result;
  });
}

/**
 * Split the families of a cell into at most `tracks` stacks. A family starts a new stack when it
 * does not fit the rest of the current one; a family taller than a stack is split, which the height
 * chosen avoids where it can.
 */
export function packTracks(families, tracks) {
  const total = families.reduce((sum, family) => sum + family.length, 0);
  if (!total) return [];
  // Every height from the lowest possible up: a split family costs two rows of height, so a
  // slightly taller poster wins over one that tears a family apart.
  let best = null;
  for (
    let height = Math.ceil(total / tracks);
    height <= total && (!best || height < best.cost);
    height++
  ) {
    const stacks = [[]];
    let splits = 0;
    for (const family of families) {
      let current = stacks.at(-1);
      if (current.length && current.length + family.length > height)
        stacks.push((current = []));
      if (family.length > height) splits++;
      for (const cert of family) {
        if (current.length >= height) stacks.push((current = []));
        current.push(cert);
      }
    }
    const cost = height + 2 * splits;
    if (stacks.length <= tracks && (!best || cost < best.cost))
      best = { stacks, cost };
  }
  return best.stacks;
}

/**
 * The poster: for every column and row the stacks of tiles. Retired certifications are included,
 * so the page can show them on request.
 *
 * @param {MapCertification[]} certifications
 * @param {object} [overlay] certPosterOverlay
 * @returns {{ groups: (typeof POSTER_GROUPS[number] & { span: number })[], columns: (typeof POSTER_COLUMNS[number] & { tracks: number })[], rows: typeof POSTER_ROWS[number][], cells: Record<string, MapCertification[][]>, bridges: PosterBridge[], problems: string[] }}
 *   `columns` only those with a certification, each with the number of stacks side by side it needs.
 *   `cells` keyed "<row>|<column>". `bridges`: the tiles that sit across two neighbouring columns.
 */
export function buildPoster(certifications, overlay = {}) {
  const problems = [];
  for (const [slug, row] of Object.entries(overlay.posterRows ?? {}))
    if (!ROW_IDS.has(row))
      problems.push(`overlay: "${slug}" has an unknown poster row "${row}"`);
  for (const [slug, column] of Object.entries(overlay.posterColumns ?? {}))
    if (!COLUMN_IDS.has(column))
      problems.push(
        `overlay: "${slug}" has an unknown poster column "${column}"`,
      );
  const order = POSTER_COLUMNS.map((column) => column.id);
  /** @type {Map<string, [string, string]>} */
  const bridgeOf = new Map();
  for (const [slug, pair] of Object.entries(overlay.posterBridges ?? {})) {
    const [a, b] = Array.isArray(pair)
      ? pair.map((id) => order.indexOf(id))
      : [];
    if (pair?.length !== 2 || a < 0 || b < 0 || Math.abs(a - b) !== 1)
      problems.push(
        `overlay: "${slug}" must bridge two neighbouring poster columns`,
      );
    else bridgeOf.set(slug, [order[Math.min(a, b)], order[Math.max(a, b)]]);
  }
  const single = certifications.filter((cert) => !bridgeOf.has(cert.slug));
  /** @type {PosterBridge[]} */
  const bridges = [];
  for (const row of POSTER_ROWS)
    for (let index = 0; index + 1 < order.length; index++) {
      const certs = certifications.filter(
        (cert) =>
          posterRow(cert, overlay) === row.id &&
          bridgeOf.get(cert.slug)?.[0] === order[index],
      );
      if (certs.length)
        bridges.push({
          row: row.id,
          left: order[index],
          right: order[index + 1],
          certs: orderCell(certs, overlay).flat(),
        });
    }
  /** @type {Record<string, MapCertification[][]>} */
  const cells = {};
  /** @type {(typeof POSTER_COLUMNS[number] & { tracks: number })[]} */
  const columns = [];
  for (const column of POSTER_COLUMNS) {
    const byRow = POSTER_ROWS.map((row) =>
      single.filter(
        (cert) =>
          posterRow(cert, overlay) === row.id &&
          posterColumn(cert, overlay) === column.id,
      ),
    );
    // As many stacks side by side as the fullest row needs to stay about STACK_HEIGHT tiles high.
    const tracks = Math.max(
      1,
      ...byRow.map((certs) => Math.ceil(certs.length / STACK_HEIGHT)),
    );
    POSTER_ROWS.forEach((row, index) => {
      cells[`${row.id}|${column.id}`] = packTracks(
        orderCell(byRow[index], overlay),
        tracks,
      );
    });
    const bridged = bridges.some(
      (bridge) => bridge.left === column.id || bridge.right === column.id,
    );
    if (bridged || byRow.some((certs) => certs.length))
      columns.push({ ...column, tracks });
  }
  const rows = POSTER_ROWS.filter(
    (row) =>
      bridges.some((bridge) => bridge.row === row.id) ||
      columns.some((column) => cells[`${row.id}|${column.id}`].length),
  );
  const groups = POSTER_GROUPS.map((group) => ({
    ...group,
    span: columns.filter((column) => column.group === group.id).length,
  })).filter((group) => group.span > 0);
  return { groups, columns, rows, cells, bridges, problems };
}

/**
 * The poster as a list, column by column and row by row: what the page shows on a phone in place of the poster. A
 * certification across the line between two columns is listed under both.
 * @param {ReturnType<typeof buildPoster>} poster
 */
export function posterList(poster) {
  return poster.columns
    .map((column) => ({
      column,
      rows: poster.rows
        .map((row) => ({
          row,
          certs: [
            ...(poster.cells[`${row.id}|${column.id}`] ?? []).flat(),
            ...poster.bridges
              .filter(
                (bridge) =>
                  bridge.row === row.id &&
                  (bridge.left === column.id || bridge.right === column.id),
              )
              .flatMap((bridge) => bridge.certs),
          ],
        }))
        .filter((entry) => entry.certs.length > 0),
    }))
    .filter((entry) => entry.rows.length > 0);
}

/**
 * The poster as one nested list for the Markdown copy of the page: the page's list, with the exams of each
 * certification and what it needs, and the exams that are on no certification yet. The page shows a retired
 * certification only on request, so it is left out; a retiring one says when.
 * @param {{ certifications: MapCertification[], unplaced?: UnplacedExam[] }} map buildCertPoster
 * @param {object} [overlay] certPosterOverlay
 * @param {string} [today] YYYY-MM-DD
 * @returns {import("./cert-roadmap.mjs").OutlineItem[]}
 */
export function posterOutline(
  { certifications, unplaced = [] },
  overlay = {},
  today,
) {
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  const examLine = (exam) => {
    const note = exam.retirementDate
      ? `${lastDayOver(exam.retirementDate, today) ? "retired" : "retires"} ${prettyDate(exam.retirementDate)}${exam.replacementCode ? `, replaced by ${exam.replacementCode}` : ""}`
      : exam.status?.toLowerCase();
    return {
      text: `${exam.code}${exam.name ? `: ${exam.name}` : ""}${note ? ` (${note})` : ""}`,
      href: exam.href,
    };
  };
  const prerequisite = (cert) => {
    const all = cert.prerequisiteCertifications ?? [];
    const names = all.length
      ? all.map((slug) => bySlug.get(slug)?.name ?? slug)
      : cert.prerequisites.map((item) => {
          const name = bySlug.get(item.certifications[0])?.name;
          const code = `${item.code}${item.archived ? ", retired" : ""}`;
          return name ? `${name} (${code})` : code;
        });
    if (names.length === 0) return [];
    const which =
      names.length === 1
        ? "this certification"
        : `${all.length ? "all" : "at least one"} of these certifications`;
    return [
      { text: `Prerequisite: ${which}, still active: ${names.join(", ")}` },
    ];
  };
  const live = certifications.filter((cert) => !cert.retired);
  return [
    ...posterList(buildPoster(live, overlay)).map(({ column, rows }) => ({
      text: column.name,
      children: rows.map(({ row, certs }) => ({
        text: row.name,
        children: certs.map((cert) => ({
          text: cert.name,
          children: [...cert.exams.map(examLine), ...prerequisite(cert)],
        })),
      })),
    })),
    ...(unplaced.length > 0
      ? [
          {
            text: "Exams not on a certification yet",
            children: unplaced.map(examLine),
          },
        ]
      : []),
  ];
}
