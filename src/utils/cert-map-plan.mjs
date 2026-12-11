// The rules of the Certification Map's own poster (CertificationMap.astro, "Edit my poster"): the plan's
// path and next steps, the exams to take and their order, the share link, the arrows' routes, the
// status of the plan's exams, the voucher offers that fit them and the calendar file of their dates.
// Pure: the page's script builds the model below from the tiles and calls these; the tests call them
// directly (tests/scripts/cert-map-plan.test.mjs).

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
 * @property {string} [column] the poster column it is in (the first of two for a tile across them)
 */

/**
 * @typedef {object} NextGroup a stage of a certification's next steps (certNextSteps in cert-map.mjs)
 * @property {string} label
 * @property {string} [summary]
 * @property {boolean} direct
 * @property {string[]} slugs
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

/** @param {Map<string, PlanCert>} certs */
export const levelOf = (certs, slug) => LEVEL[certs.get(slug)?.tier] ?? 1;

const tierRank = (certs, slug) => TIER_ORDER.indexOf(certs.get(slug)?.tier);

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
 */
export function planPath({ certs, nextSteps, plan, held, shown = () => true }) {
  const sections = [];
  const suggested = new Set();
  const visible = (slug) =>
    certs.has(slug) && !certs.get(slug).retired && shown(slug);
  const inPlan = (slug) => plan.has(slug) || held.has(slug);
  // What the visitor holds first, then the plan from Fundamentals to Expert.
  const seeds = [
    ...[...held].filter(visible),
    ...[...plan]
      .filter(visible)
      .sort((a, b) => tierRank(certs, a) - tierRank(certs, b)),
  ];
  const candidates = [];
  for (const seed of seeds)
    for (const group of nextSteps[seed] ?? [])
      for (const slug of group.slugs) {
        if (slug === seed || !visible(slug)) continue;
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
  const open = (slug) => !inPlan(slug) && certs.has(slug);
  for (const seed of seeds) {
    const stages = (nextSteps[seed] ?? []).filter((group) =>
      group.slugs.some(open),
    );
    if (stages.length) sections.push({ source: seed, stages });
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
    const into = candidates.filter(
      (edge) =>
        edge.to === target &&
        edge.from !== target &&
        levelOf(certs, edge.to) >= levelOf(certs, edge.from),
    );
    if (!into.length) continue;
    const best = Math.max(...into.map(score));
    let kept = into.filter((edge) => score(edge) === best);
    if (!kept[0].direct) {
      const closest = Math.max(
        ...kept.map((edge) => levelOf(certs, edge.from)),
      );
      kept = kept.filter((edge) => levelOf(certs, edge.from) === closest);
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
  const needed =
    !group.slugs.includes(slug) &&
    group.slugs.some((other) =>
      (certs.get(other)?.prerequisites ?? []).includes(slug),
    );
  return { state: "open", note: needed ? "needed first" : "" };
}

/**
 * The exams to take: each planned certification's exams once, in one path for each poster column,
 * from Fundamentals to Expert or in the visitor's order.
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {Set<string>} input.plan
 * @param {string[]} [input.order] the visitor's order of exam codes
 * @param {string[]} [input.columns] the poster's columns, left to right
 * @returns {{ column: string, exams: { code: string, slug: string }[] }[]}
 */
export function planExams({ certs, plan, order = [], columns = [] }) {
  const seen = new Set();
  const exams = [...plan]
    .filter((slug) => certs.has(slug))
    .sort((a, b) => tierRank(certs, a) - tierRank(certs, b))
    .flatMap((slug) =>
      certs
        .get(slug)
        .exams.filter((code) => !seen.has(code) && seen.add(code))
        .map((code) => ({
          code,
          slug,
          column: certs.get(slug).column ?? "",
        })),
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

/** A date as the page writes it: YYYY-MM-DD, a real day. */
export function cleanDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return "";
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) &&
    day.toISOString().slice(0, 10) === value
    ? value
    : "";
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
 */
/**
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
 * earned certification is not planned, and nothing planned or earned is hidden. `areas` (links from
 * before areas were hidden certifications) is returned for the page to turn into hidden ones.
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
  const hide = new Set(
    listOf("hide").filter((slug) => !plan.has(slug) && !held.has(slug)),
  );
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

/** Over this many characters some apps cut a link off, so the page warns before copying it. */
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

export const LONG_LINK = 2000;

// --- Arrows ---------------------------------------------------------------------------------------

/** How far a line keeps from a tile (outside its highlight outline), its stub, and its corners. */
export const ROUTE = { CLEAR: 7, STUB: 14, RADIUS: 6 };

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
 * @returns {[number, number][]}
 */
export function routePoints(
  tileFrom,
  tileTo,
  cell = { left: -Infinity, right: Infinity },
  others = [],
) {
  const { STUB } = ROUTE;
  const from = inflate(tileFrom);
  const to = inflate(tileTo);
  const fy = (from.top + from.bottom) / 2;
  const ty = (to.top + to.bottom) / 2;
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
    const x = to.left - Math.min(STUB, to.left - from.right);
    return [
      [from.right, fy],
      [x, fy],
      [x, ty],
      [to.left, ty],
    ];
  }
  if (to.right <= from.left) {
    const x = to.right + Math.min(STUB, from.left - to.right);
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
  const innerLeft = Math.min(tileFrom.left, tileTo.left);
  let leftEdge = cell.left;
  for (const other of others) {
    if (other.bottom <= spanTop || other.top >= spanBottom) continue;
    if (other.right <= innerLeft) leftEdge = Math.max(leftEdge, other.right);
  }
  const x = Math.max(leftEdge, Math.min(from.left, to.left) - STUB);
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
 * @property {string} [guideChangeDate]
 * @property {string} [guideChangeHref]
 */

const DAY = 86_400_000;
const prettyDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

/**
 * The badges of an exam in the plan, most important first: its status (beta, retiring, at risk,
 * upcoming) and a study guide change. Each is { kind, text, href? }.
 * The beta window is Microsoft's usual 10-12 weeks from the start of the beta
 * (https://learn.microsoft.com/credentials/support/about-beta-exams), the same rule as the beta notes.
 * @param {ExamInfo | undefined} info
 */
export function examBadges(info) {
  if (!info) return [];
  const badges = [];
  if (info.status === "RETIRING")
    badges.push({
      kind: "retiring",
      text: `Retires ${info.retires ? prettyDate(info.retires) : "soon"}${info.replacement ? `, replaced by ${info.replacement}` : ""}`,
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
          ? `Study guide changes${info.guideChangeDate ? ` on ${prettyDate(info.guideChangeDate)}` : " soon"}`
          : `Study guide changed${info.guideChangeDate ? ` on ${prettyDate(info.guideChangeDate)}` : ""}`,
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
    "PRODID:-//msfthub.com//Certification Map//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")
    .concat("\r\n");
}
