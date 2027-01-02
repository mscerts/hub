// The diagram of a plan on the Certification Poster ("Next steps" as a diagram): which certification
// follows which, where each box goes, and how the lines between them run. Pure, like
// cert-poster-plan.mjs: the page's script builds the boxes and draws what these return, and the tests
// check them over thousands of plans (tests/scripts/cert-poster-diagram.test.mjs).
//
// Five steps, each a function:
// 1. planForest: the certifications held or planned as trees, each with its next steps.
// 2. foldForest: the weaker next steps of each certification fold into one box, "More options".
// 3. diagramPlaces: a column and a row for every box. All trees share the columns and the rows, one box
//    to a cell, so the strips between the columns and between the rows are always free.
// 4. diagramRoutes: the lines, which run only in those strips, each in a lane of its own.
// 5. diagramLines: the lines as points, from the sizes the page measured.
// On a narrow screen diagramOutline and outlineLines take the place of 3 to 5: one box under the other.

import {
  byTierThenExam,
  foldStages,
  levelOf,
  outgrownFundamentals,
  retiringUnlessReplaced,
} from "./cert-poster-plan.mjs";

/** @typedef {import("./cert-poster-plan.mjs").PlanCert} PlanCert */
/** @typedef {import("./cert-poster-plan.mjs").NextGroup} NextGroup */

/**
 * @typedef {object} DiagramStep a next step of the plan
 * @property {string} slug
 * @property {NextGroup} group the stage that lists it, whose text says why it follows
 * @property {string[]} needs prerequisites still to get, shown in front of it
 * @property {"requires" | "up" | "same" | "other"} relation how it stands to the certification it hangs
 *   from: that one is its prerequisite, it is a level higher, at the same level, or neither
 * @property {string[]} also the certifications of other trees that lead to it too
 */

/**
 * @typedef {object} DiagramNode a certification held or planned
 * @property {string} slug
 * @property {DiagramNode[]} next the certifications of the plan that hang from it, the strongest first
 * @property {DiagramStep[]} steps its next steps, the strongest first
 * @property {DiagramStep[]} before next steps recommended before the first of `next` (GH-700 before
 *   GH-300), which sit beside it
 * @property {DiagramMore} [more] its weaker next steps, which are not in `steps` (foldForest)
 */

/**
 * @typedef {object} DiagramMore the weaker next steps of a certification, behind one box
 * @property {string} slug the box's own, unlike any certification's
 * @property {string} of the certification they follow from
 * @property {DiagramStep[]} steps
 * @property {string[]} options the next steps in it, a prerequisite that is one itself included
 * @property {boolean} open whether the visitor opened it: the steps then follow the box
 */

/**
 * The weaker next steps that show: those of an opened "More options" box.
 * @param {DiagramNode} node
 */
const unfolded = ({ more }) => (more?.open ? more.steps : []);

/** @param {PlanCert | undefined} cert */
const columnsOf = (cert) =>
  cert?.columns?.length ? cert.columns : cert?.column ? [cert.column] : [];

/**
 * The strongest stage in which one certification leads to another, and its level (1 the strongest).
 * @param {Record<string, NextGroup[]>} nextSteps
 * @param {string} from
 * @param {string} to
 * @returns {{ group: NextGroup, level: number } | undefined}
 */
function relationOf(nextSteps, from, to) {
  /** @type {{ group: NextGroup, level: number } | undefined} */
  let best;
  for (const group of nextSteps[from] ?? []) {
    if (!group.slugs.includes(to)) continue;
    const level = group.level ?? (group.direct ? 1 : 3);
    if (!best || level < best.level) best = { group, level };
  }
  return best;
}

/**
 * The plan as trees: every certification held or planned once, under the one it follows, and every next
 * step once, under the certification it follows from. A line of the diagram is always a relationship of
 * src/data_files/cert-relations.json or a prerequisite.
 *
 * A certification of the plan hangs from:
 * 1. a prerequisite of it (AZ-305 and AZ-401 from AZ-104);
 * 2. otherwise the certification with the strongest relationship to it, when that is a direct step
 *    (level 1 or 2) or one in the same poster column that is not of a higher tier. Between equals a
 *    direct step goes to the lower tier (DP-600 and DP-700 both from DP-900, side by side) and a weaker
 *    one to the first above Fundamentals (AZ-802 from AZ-104, not from AZ-900).
 * When two lead to each other, what is held comes first, then the lower tier, then the first by code.
 *
 * A next step hangs, in the tree of its own poster column when several lead to it, from:
 * 1. a prerequisite of it (SC-100 from SC-200);
 * 2. otherwise the nearest tier that leads to it, not above its own (AZ-700 from AZ-104), a step whose
 *    prerequisite is still to get going by that prerequisite's tier;
 * 3. otherwise the lowest tier that leads to it.
 * The other trees that lead to it are in `also`: the diagram draws a line from each.
 *
 * @param {object} input
 * @param {Map<string, PlanCert>} input.certs
 * @param {Record<string, NextGroup[]>} input.nextSteps
 * @param {Set<string>} input.plan
 * @param {Set<string>} input.held
 * @param {(slug: string) => boolean} [input.shown] whether a certification of the plan is on the poster
 * @returns {DiagramNode[]} the root of each tree, trees that a line joins next to each other
 */
export function planForest({
  certs,
  nextSteps,
  plan,
  held,
  shown = () => true,
}) {
  /** @param {string} slug */
  const inPlan = (slug) => plan.has(slug) || held.has(slug);
  /** @param {Iterable<string>} slugs */
  const seeds = (slugs) =>
    [...slugs]
      .filter((slug) => certs.has(slug) && !certs.get(slug)?.retired)
      .filter(shown)
      .sort(byTierThenExam(certs));
  // What the visitor holds, then the plan, each from Fundamentals to Expert.
  const order = [...new Set([...seeds(held), ...seeds(plan)])];
  const position = new Map(order.map((slug, index) => [slug, index]));
  /** @param {string} slug */
  const at = (slug) => position.get(slug) ?? order.length;
  /** @param {string} slug */
  const prerequisites = (slug) => certs.get(slug)?.prerequisites ?? [];
  /** @param {string} slug */
  const tier = (slug) => levelOf(certs, slug);

  // --- The certifications of the plan, each under the one it follows
  /**
   * How strongly a certification of the plan can hang from another: 0 for a prerequisite, else the level
   * of their relationship.
   * @param {string} from
   * @param {string} to
   */
  const join = (from, to) => {
    const relation = relationOf(nextSteps, from, to);
    if (prerequisites(to).includes(from))
      return { rank: 0, level: relation?.level ?? 1 };
    if (!relation) return null;
    const sameColumn = columnsOf(certs.get(from)).some((column) =>
      columnsOf(certs.get(to)).includes(column),
    );
    return relation.group.direct || (sameColumn && tier(from) <= tier(to))
      ? { rank: relation.level, level: relation.level }
      : null;
  };
  /**
   * @param {string} a
   * @param {string} b
   */
  const comesFirst = (a, b) => {
    if (prerequisites(b).includes(a)) return true;
    if (prerequisites(a).includes(b)) return false;
    if (held.has(a) !== held.has(b)) return held.has(a);
    if (tier(a) !== tier(b)) return tier(a) < tier(b);
    return at(a) < at(b);
  };
  /** @type {{ from: string, to: string, rank: number, level: number }[]} */
  const joins = [];
  for (const to of order)
    for (const from of order) {
      if (from === to) continue;
      const found = join(from, to);
      if (!found || (join(to, from) && !comesFirst(from, to))) continue;
      joins.push({ from, to, ...found });
    }
  joins.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.level - b.level ||
      (a.rank === 0
        ? at(b.from) - at(a.from)
        : a.rank <= 2
          ? tier(a.from) - tier(b.from)
          : Number(tier(a.from) === 0) - Number(tier(b.from) === 0) ||
            tier(a.from) - tier(b.from)) ||
      at(a.from) - at(b.from) ||
      at(a.to) - at(b.to),
  );
  /** @type {Map<string, { from: string, level: number }>} */
  const parents = new Map();
  /** @param {string} slug */
  const rootOf = (slug) => {
    let root = slug;
    for (let up = parents.get(root); up; up = parents.get(root)) root = up.from;
    return root;
  };
  // The strongest first, and never one that would close a circle.
  for (const { from, to, level } of joins)
    if (!parents.has(to) && rootOf(from) !== to)
      parents.set(to, { from, level });
  /** @type {Map<string, DiagramNode>} */
  const nodes = new Map(
    order.map((slug) => [slug, { slug, next: [], steps: [], before: [] }]),
  );
  for (const [slug, { from }] of [...parents].sort(
    ([a, x], [b, y]) => x.level - y.level || at(a) - at(b),
  )) {
    const node = nodes.get(slug);
    if (node) nodes.get(from)?.next.push(node);
  }
  const roots = order.filter((slug) => !parents.has(slug));

  // --- The next steps, each under the certification it follows from
  /** @param {string} slug */
  const usable = (slug) =>
    certs.has(slug) &&
    !certs.get(slug)?.retired &&
    !inPlan(slug) &&
    !retiringUnlessReplaced(certs, slug, inPlan);
  /** @type {Map<string, { node: string, group: NextGroup, level: number, index: number }[]>} */
  const listers = new Map();
  for (const node of order) {
    if (outgrownFundamentals(certs, nextSteps, held, node)) continue;
    for (const slug of new Set(
      (nextSteps[node] ?? []).flatMap((group) => group.slugs),
    )) {
      const relation = relationOf(nextSteps, node, slug);
      if (!relation || !usable(slug)) continue;
      const list = listers.get(slug) ?? [];
      list.push({
        node,
        ...relation,
        index: relation.group.slugs.indexOf(slug),
      });
      listers.set(slug, list);
    }
  }
  // A certification held or planned that has a single prerequisite stands for it too: holding
  // AI-500 means holding AI-103, which also meets AB-100's prerequisite.
  const implied = new Set(
    order.flatMap((slug) =>
      !certs.get(slug)?.prerequisitesAll && prerequisites(slug).length === 1
        ? prerequisites(slug)
        : [],
    ),
  );
  /** @param {string} slug */
  const met = (slug) => inPlan(slug) || implied.has(slug);
  /**
   * What a step still needs first: nothing when one of its alternatives (or all of them, for a
   * certification earned by collecting) is held or planned.
   * @param {string} slug
   */
  const missingOf = (slug) => {
    const open = prerequisites(slug).filter((p) => !met(p) && usable(p));
    if (certs.get(slug)?.prerequisitesAll) return open;
    return prerequisites(slug).some(met) ? [] : open;
  };
  /**
   * The certification of a tree a step hangs from.
   * @param {string} slug
   * @param {string} root
   */
  const hangFrom = (slug, root) => {
    const from = (listers.get(slug) ?? []).filter(
      (entry) => rootOf(entry.node) === root,
    );
    const required = order
      .filter(
        (node) => prerequisites(slug).includes(node) && rootOf(node) === root,
      )
      .map(
        (node) =>
          from.find((entry) => entry.node === node) ?? {
            ...(listers.get(slug) ?? [])[0],
            node,
          },
      )
      // the strongest, then the last on the path
      .sort((a, b) => a.level - b.level || at(b.node) - at(a.node));
    if (required.length) return required[0];
    const height = Math.min(tier(slug), ...missingOf(slug).map(tier));
    const near = from.filter((entry) => tier(entry.node) <= height);
    return (near.length ? near : from).sort(
      (a, b) =>
        (near.length
          ? tier(b.node) - tier(a.node)
          : tier(a.node) - tier(b.node)) ||
        a.level - b.level ||
        at(a.node) - at(b.node),
    )[0];
  };
  /** @type {Map<string, { node: string, level: number, index: number, step: DiagramStep }>} */
  const steps = new Map();
  for (const [slug, entries] of listers) {
    const trees = roots.filter(
      (root) =>
        entries.some((entry) => rootOf(entry.node) === root) ||
        prerequisites(slug).some((p) => position.has(p) && rootOf(p) === root),
    );
    const places = trees.map((root) => hangFrom(slug, root));
    // Drawn once: in the tree of its own poster column (SC-500 under SC-200), else in the one with the
    // strongest relationship, with a line from each other tree that leads to it (AZ-104).
    const home =
      places.find(({ node }) =>
        columnsOf(certs.get(node)).some((column) =>
          columnsOf(certs.get(slug)).includes(column),
        ),
      ) ?? [...places].sort((a, b) => a.level - b.level)[0];
    steps.set(slug, {
      node: home.node,
      level: home.level,
      index: home.index,
      step: {
        slug,
        group: home.group,
        needs: [],
        relation: prerequisites(slug).includes(home.node)
          ? "requires"
          : tier(slug) > tier(home.node)
            ? "up"
            : tier(slug) === tier(home.node)
              ? "same"
              : "other",
        also: places
          .filter((place) => place !== home)
          .map((place) => place.node),
      },
    });
  }

  // --- A prerequisite still to get, in front of its step (AI-103, then AI-500)
  // One that is a next step itself moves there only when the same certification leads to both and does
  // not rank it higher (SC-100 leads to AZ-305 and, less, to AZ-104, which AZ-305 needs); otherwise it
  // keeps its own place, and as one alternative is enough, the step shows none.
  /** @type {Set<string>} */
  const infront = new Set();
  const ranked = [...steps.values()].sort(
    (a, b) => a.level - b.level || a.index - b.index,
  );
  for (const { node, level, step } of ranked) {
    const missing = missingOf(step.slug);
    if (!missing.length || infront.has(step.slug)) continue;
    const own = missing.filter((p) => steps.has(p));
    const moves = own.filter((p) => {
      const other = steps.get(p);
      return (
        other?.node === node &&
        other.level >= level &&
        !other.step.also.length &&
        !other.step.needs.length &&
        !infront.has(p)
      );
    });
    if (certs.get(step.slug)?.prerequisitesAll)
      step.needs = missing.filter(
        (p) => !infront.has(p) && (!own.includes(p) || moves.includes(p)),
      );
    else if (missing.some((p) => infront.has(p))) step.needs = [];
    else if (own.length) step.needs = moves.length === own.length ? moves : [];
    else {
      // Of many alternatives (AB-100 accepts 13) those of the column the step hangs from, else of its
      // own column; more than a few are left to the box's list of prerequisites.
      const near = [node, step.slug]
        .map((slug) =>
          missing.filter((p) =>
            columnsOf(certs.get(p)).some((column) =>
              columnsOf(certs.get(slug)).includes(column),
            ),
          ),
        )
        .find((list) => list.length);
      const few = missing.length <= 3 ? missing : (near ?? missing);
      step.needs = few.length <= 3 ? few : [];
    }
    for (const p of step.needs) infront.add(p);
  }
  for (const { node, step } of ranked)
    if (!infront.has(step.slug)) nodes.get(node)?.steps.push(step);

  // --- A step recommended before the next certification of the plan (GH-700 before GH-300)
  // Its own first stage leads to that one, which does not lead back and does not need it.
  for (const node of nodes.values()) {
    const [following] = node.next;
    if (!following) continue;
    node.before = node.steps
      .filter(
        ({ slug, needs, also }) =>
          !needs.length &&
          !also.length &&
          relationOf(nextSteps, slug, following.slug)?.level === 1 &&
          !relationOf(nextSteps, following.slug, slug) &&
          !prerequisites(following.slug).includes(slug),
      )
      .slice(0, 1);
    node.steps = node.steps.filter((step) => !node.before.includes(step));
  }

  // --- Trees that a line joins, next to each other
  /** @type {Map<string, Set<string>>} */
  const linked = new Map(roots.map((root) => [root, new Set()]));
  for (const { node, step } of steps.values())
    for (const other of infront.has(step.slug) ? [] : step.also) {
      linked.get(rootOf(node))?.add(rootOf(other));
      linked.get(rootOf(other))?.add(rootOf(node));
    }
  /** @type {string[]} */
  const line = [];
  /** @param {string} root */
  const visit = (root) => {
    if (line.includes(root)) return;
    line.push(root);
    [...(linked.get(root) ?? [])]
      .sort((a, b) => roots.indexOf(a) - roots.indexOf(b))
      .forEach(visit);
  };
  roots.forEach(visit);
  return line.flatMap((root) => nodes.get(root) ?? []);
}

/**
 * The trees as the page draws them: the next steps that the list folds into its "More options" (foldStages)
 * fold here too, into one box under the certification they hang from, until the visitor opens it. A step
 * stays when it brings a prerequisite that the list shows, and so does one recommended before the next
 * certification of the plan.
 * @param {DiagramNode[]} forest
 * @param {object} input
 * @param {{ stages: NextGroup[] }[]} input.sections the sections of the list (planPath)
 * @param {Set<string>} [input.opened] the certifications whose box the visitor opened
 * @returns {DiagramNode[]}
 */
export function foldForest(forest, { sections, opened = new Set() }) {
  /** @param {(stages: NextGroup[]) => NextGroup[]} pick */
  const stepsIn = (pick) =>
    new Set(
      sections
        .flatMap(({ stages }) => pick(stages))
        .flatMap((stage) => stage.slugs),
    );
  const listed = stepsIn((stages) => stages);
  const inView = stepsIn((stages) => foldStages(stages).open);
  /** @param {DiagramNode} node @returns {DiagramNode} */
  const fold = (node) => {
    /** @param {DiagramStep} step */
    const shows = (step) =>
      [step.slug, ...step.needs].some((slug) => inView.has(slug));
    const weaker = node.steps.filter((step) => !shows(step));
    const next = node.next.map(fold);
    if (!weaker.length) return { ...node, next };
    return {
      ...node,
      next,
      steps: node.steps.filter(shows),
      more: {
        slug: `${node.slug}+more`,
        of: node.slug,
        steps: weaker,
        options: weaker.flatMap((step) => [
          ...step.needs.filter((slug) => listed.has(slug)),
          step.slug,
        ]),
        open: opened.has(node.slug),
      },
    };
  };
  return forest.map(fold);
}

/**
 * The next steps that the diagram shows, which are the ones the poster marks while the diagram is open: not
 * those behind a "More options" box the visitor has not opened (listedSteps in cert-poster-plan.mjs is the
 * same for the list).
 * @param {DiagramNode[]} forest the trees as the page draws them (foldForest)
 * @returns {Set<string>}
 */
export function drawnSteps(forest) {
  /** @param {DiagramNode} node @returns {string[]} */
  const visit = (node) => [
    ...[...node.steps, ...node.before, ...unfolded(node)].flatMap((step) => [
      ...step.needs,
      step.slug,
    ]),
    ...node.next.flatMap(visit),
  ];
  return new Set(forest.flatMap(visit));
}

/**
 * What each certification of the plan is a prerequisite of, of the ones a line of the diagram joins it to.
 * @param {DiagramNode[]} forest
 * @param {Map<string, PlanCert>} certs
 * @returns {Map<string, string[]>}
 */
export function dependentsOf(forest, certs) {
  /** @type {Map<string, string[]>} */
  const dependents = new Map();
  /** @param {string} from @param {string} to */
  const join = (from, to) => {
    if (certs.get(to)?.prerequisites?.includes(from))
      dependents.set(from, [...(dependents.get(from) ?? []), to]);
  };
  /** @param {DiagramNode} node */
  const visit = (node) => {
    for (const { slug } of node.next) join(node.slug, slug);
    for (const { slug, also } of [
      ...node.steps,
      ...unfolded(node),
      ...node.before,
    ])
      for (const from of [node.slug, ...also]) join(from, slug);
    node.next.forEach(visit);
  };
  forest.forEach(visit);
  return dependents;
}

/**
 * @typedef {object} DiagramItem a cell of the diagram: a certification of the plan, a next step with its
 *   prerequisites in front of it, or the box of a certification's weaker next steps
 * @property {string} slug
 * @property {DiagramNode} [node]
 * @property {DiagramStep} [step]
 * @property {DiagramMore} [more]
 * @property {string} [parent] the certification it hangs from
 * @property {string} [before] the certification it is recommended before
 * @property {number} tree
 * @property {number} column
 * @property {number} row
 */

/**
 * @typedef {object} DiagramNet the lines out of one certification that belong together: they may share
 *   a stretch, and never touch the lines of another net
 * @property {string} from
 * @property {"down" | "right" | "left" | "beside" | "optional"} kind out of the bottom, out of a side to a
 *   row that is not the next, straight to the box beside it, or a dashed line from a step recommended first
 * @property {{ slug: string, port: number, plan: boolean }[]} to where each line ends: on the top of the
 *   box, in its middle (port 0) or, for a line from another tree, to a side of it
 */

/**
 * A column and a row for every box. A tree's first certification is in row 0, and what hangs from a
 * certification is in the next row, the plan before the suggestions. The first certification of the plan
 * is right under the one it follows, with one or two next steps on its left (unless `left` is off); what
 * hangs from the others follows on the right, as near to them as the row allows. The weaker next steps
 * follow their box, so opening it moves nothing that is before it.
 * @param {DiagramNode[]} forest
 * @param {{ left?: boolean }} [options]
 * @returns {{ items: DiagramItem[], trees: { slug: string, column: number, start: number, end: number }[], columns: number, rows: number, nets: DiagramNet[] }}
 */
export function diagramPlaces(forest, { left = true } = {}) {
  /** @type {Map<string, number>} */
  const treeOf = new Map();
  forest.forEach((root, index) => {
    /** @param {DiagramNode} node */
    const mark = (node) => {
      treeOf.set(node.slug, index);
      node.next.forEach(mark);
    };
    mark(root);
  });
  /** @type {DiagramItem[]} */
  const items = [];
  /** @type {{ slug: string, column: number, start: number, end: number }[]} */
  const trees = [];
  let columns = 0;
  let rows = 0;
  forest.forEach((root, tree) => {
    /** @type {DiagramItem[]} */
    const own = [];
    /**
     * @param {DiagramNode} node
     * @param {number} column
     * @param {number} row
     * @param {string} [parent]
     */
    const put = (node, column, row, parent) => {
      own.push({ slug: node.slug, node, parent, tree, column, row });
      node.before.forEach((step, index) =>
        own.push({
          slug: step.slug,
          step,
          parent: node.slug,
          before: node.next[0]?.slug,
          tree,
          column: column + 1 + index,
          row,
        }),
      );
      return column + 1 + node.before.length;
    };
    put(root, 0, 0);
    let current = [{ node: root, column: 0 }];
    for (let row = 1; current.length; row++) {
      /** @type {typeof current} */
      const following = [];
      let free = -Infinity;
      current.forEach(({ node, column }, index) => {
        // A step that a tree on the left leads to goes first, one that a tree on the right does last,
        // so its line does not pass over the others.
        /** @param {DiagramStep} step */
        const side = (step) =>
          !step.also.length
            ? 1
            : step.also.every((slug) => (treeOf.get(slug) ?? 0) < tree)
              ? 0
              : 2;
        /** @param {DiagramStep[]} list */
        const inOrder = (list) =>
          [0, 1, 2].flatMap((place) =>
            list.filter((step) => side(step) === place),
          );
        const steps = inOrder(node.steps);
        const onLeft =
          left &&
          index === 0 &&
          node.next.length > 0 &&
          steps.length <= 2 &&
          !steps.some((step) => side(step) === 2)
            ? steps
            : [];
        let cell = Math.max(free, column - onLeft.length);
        /** @param {DiagramStep} step */
        const putStep = (step) =>
          own.push({
            slug: step.slug,
            step,
            parent: node.slug,
            tree,
            column: cell++,
            row,
          });
        onLeft.forEach(putStep);
        for (const next of node.next) {
          following.push({ node: next, column: cell });
          cell = put(next, cell, row, node.slug);
        }
        const right = onLeft.length ? [] : steps;
        right.filter((step) => side(step) !== 2).forEach(putStep);
        if (node.more)
          own.push({
            slug: node.more.slug,
            more: node.more,
            parent: node.slug,
            tree,
            column: cell++,
            row,
          });
        inOrder(unfolded(node)).forEach(putStep);
        right.filter((step) => side(step) === 2).forEach(putStep);
        free = Math.max(free, cell);
      });
      current = following;
    }
    const first = Math.min(...own.map((item) => item.column));
    const width = Math.max(...own.map((item) => item.column)) - first + 1;
    for (const item of own) item.column += columns - first;
    own.sort((a, b) => a.row - b.row || a.column - b.column);
    items.push(...own);
    trees.push({
      slug: root.slug,
      column: columns - first,
      start: columns,
      end: columns + width - 1,
    });
    columns += width;
    rows = Math.max(rows, 1 + Math.max(...own.map((item) => item.row)));
  });

  // --- Which lines there are
  const bySlug = new Map(items.map((item) => [item.slug, item]));
  /** @type {Map<string, DiagramNet>} */
  const nets = new Map();
  /**
   * @param {string} from
   * @param {DiagramNet["kind"]} kind
   * @param {DiagramNet["to"][number]} end
   */
  const connect = (from, kind, end) => {
    const key = `${kind} ${from}`;
    const net = nets.get(key) ?? { from, kind, to: [] };
    net.to.push(end);
    nets.set(key, net);
  };
  for (const item of items) {
    if (!item.parent) continue;
    connect(item.parent, item.before ? "beside" : "down", {
      slug: item.slug,
      port: 0,
      plan: Boolean(item.node),
    });
  }
  // The lines that come in beside a box's own: from the left on its left half, from the right on its
  // right half, each at a place of its own.
  /** @type {Map<string, { left: number, right: number }>} */
  const ports = new Map();
  /**
   * @param {string} slug
   * @param {boolean} fromLeft
   */
  const port = (slug, fromLeft) => {
    const used = ports.get(slug) ?? { left: 0, right: 0 };
    ports.set(slug, used);
    return fromLeft ? -++used.left : ++used.right;
  };
  for (const item of items)
    if (item.before)
      connect(item.slug, "optional", {
        slug: item.before,
        port: port(item.before, false),
        plan: false,
      });
  for (const item of items)
    for (const slug of item.step?.also ?? []) {
      const from = bySlug.get(slug);
      if (!from) continue;
      const fromLeft = from.column < item.column;
      connect(
        slug,
        item.row === from.row + 1 ? "down" : fromLeft ? "right" : "left",
        { slug: item.slug, port: port(item.slug, fromLeft), plan: false },
      );
    }
  return { items, trees, columns, rows, nets: [...nets.values()] };
}

/** @typedef {ReturnType<typeof diagramPlaces>} DiagramPlaces */

/** Sizes of the diagram, in pixels. */
export const DIAGRAM = {
  /** between two rows with one line in the strip, and for each lane more */
  GAP: 36,
  LANE: 10,
  /** before the first column, between two columns, between two trees, and between two lines that run
   * down the same strip */
  EDGE: 10,
  STRIP: 21,
  TREES: 61,
  TRACK: 8,
  /** between the ends of two lines on the top of a box, less when many end there */
  PORT: 18,
  /** how far from the middle a line leaves a box that has nothing of its own right under it */
  ASIDE: 9,
  /** how far down its side a line leaves a box: to the box beside it, to the right, to the left */
  BESIDE: 16,
  RIGHT: 26,
  LEFT: 36,
  /** an outline: how far a box is set in, and where the line into it runs */
  INDENT: 20,
  STEM: 9,
  STUB: 20,
};

// Where a line is, left to right, before anything is measured: columns are 100 apart, a box's middle is
// at 50, and the strip on the left of a column is at its start. It keeps the order of the real places,
// which is all the lanes need.
const MIDDLE = 50;
const ACROSS = 100;

/**
 * Bars of one strip, each in a lane, so that two that would meet are at different heights. The order,
 * from the top, is the one in which the lines cross least.
 * @template {{ low: number, high: number, up: number[], down: number[] }} Bar
 * @param {Bar[]} bars `up` and `down`: where a line runs from the bar to the row above and below
 * @returns {{ lanes: Map<Bar, number>, count: number }}
 */
function stackBars(bars) {
  /** @param {number} x @param {Bar} bar */
  const inside = (x, bar) => x > bar.low && x < bar.high;
  /** @param {Bar} upper @param {Bar} lower */
  const crossings = (upper, lower) =>
    upper.down.filter((x) => inside(x, lower)).length +
    lower.up.filter((x) => inside(x, upper)).length;
  /** @type {Bar[]} */
  const stack = [];
  for (const bar of [...bars].sort(
    (a, b) => b.high - b.low - (a.high - a.low) || a.low - b.low,
  )) {
    let best = 0;
    let least = Infinity;
    for (let place = 0; place <= stack.length; place++) {
      const cost = stack.reduce(
        (sum, other, index) =>
          sum + (index < place ? crossings(other, bar) : crossings(bar, other)),
        0,
      );
      if (cost < least) {
        least = cost;
        best = place;
      }
    }
    stack.splice(best, 0, bar);
  }
  // Two bars share a lane only with clear room between them.
  const ROOM = 8;
  /** @type {Map<Bar, number>} */
  const lanes = new Map();
  for (const bar of stack) {
    let lane = 0;
    for (const [other, taken] of lanes)
      if (bar.low - ROOM < other.high && other.low - ROOM < bar.high)
        lane = Math.max(lane, taken + 1);
    lanes.set(bar, lane);
  }
  return { lanes, count: Math.max(0, ...lanes.values()) + 1 };
}

/**
 * The lane of every line: across, in the strips between the rows, and up or down, in the strips between
 * the columns. No box is ever in a strip, so no line can cross one.
 * @param {DiagramPlaces} places
 */
export function diagramRoutes({ items, trees, columns, rows, nets }) {
  const bySlug = new Map(items.map((item) => [item.slug, item]));
  /** @param {string} slug */
  const cell = (slug) => {
    const item = bySlug.get(slug);
    if (!item) throw new Error(`The diagram has no box for ${slug}`);
    return item;
  };
  /** @param {string} slug @param {number} [port] */
  const middle = (slug, port = 0) =>
    cell(slug).column * ACROSS + MIDDLE + port * 5;
  // --- Out of the bottom: in the strip under the certification's row
  /** @typedef {{ net: DiagramNet, low: number, high: number, up: number[], down: number[] }} Bar */
  /** @type {Map<number, Bar[]>} */
  const strips = new Map();
  /** @param {number} strip @param {Bar} bar */
  const addBar = (strip, bar) =>
    strips.set(strip, [...(strips.get(strip) ?? []), bar]);
  /** @type {Map<DiagramNet, number>} */
  const aside = new Map();
  for (const net of nets) {
    if (net.kind !== "down" && net.kind !== "optional") continue;
    const from = cell(net.from);
    // In the middle when its own box is right under it. Otherwise a little to the side it goes to, so
    // it never runs on into the line of the box under it, which hangs from another certification.
    const under = net.to.some(
      ({ slug, port }) => port === 0 && cell(slug).column === from.column,
    );
    const towards = net.to.some(({ slug }) => cell(slug).column > from.column);
    const offset = under ? 0 : towards ? 1 : -1;
    aside.set(net, offset);
    const start = middle(net.from) + offset * 3;
    const ends = net.to.map(({ slug, port }) => middle(slug, port));
    const low = Math.min(start, ...ends);
    const high = Math.max(start, ...ends);
    if (low < high)
      addBar(from.row, { net, low, high, up: [start], down: ends });
  }
  // --- Out of a side: along the strip beside the certification, then across above the box it goes to
  /** @typedef {{ net: DiagramNet, strip: number, top: number, bottom: number }} Track */
  /** @type {Track[]} */
  const tracks = [];
  for (const net of nets) {
    if (net.kind !== "right" && net.kind !== "left") continue;
    const from = cell(net.from);
    const strip = from.column + (net.kind === "right" ? 1 : 0);
    const own = from.row * 2 + 1;
    const levels = net.to.map(({ slug }) => cell(slug).row * 2);
    tracks.push({
      net,
      strip,
      top: Math.min(own, ...levels),
      bottom: Math.max(own, ...levels),
    });
    for (const row of new Set(net.to.map(({ slug }) => cell(slug).row))) {
      const ends = net.to
        .filter(({ slug }) => cell(slug).row === row)
        .map(({ slug, port }) => middle(slug, port));
      const x = strip * ACROSS;
      // The line comes from the certification's row, and goes on when another end lies further.
      const up = own < row * 2 || levels.some((level) => level < row * 2);
      const down = own > row * 2 || levels.some((level) => level > row * 2);
      addBar(row - 1, {
        net,
        low: Math.min(x, ...ends),
        high: Math.max(x, ...ends),
        up: up ? [x] : [],
        down: down ? [x, ...ends] : ends,
      });
    }
  }
  /** @type {Map<DiagramNet, number>} */
  const trackOf = new Map();
  const tracksIn = new Array(columns + 1).fill(0);
  for (const track of tracks.sort((a, b) => a.top - b.top)) {
    const taken = new Set(
      tracks
        .filter(
          (other) =>
            trackOf.has(other.net) &&
            other.strip === track.strip &&
            other.top <= track.bottom &&
            track.top <= other.bottom,
        )
        .map((other) => trackOf.get(other.net)),
    );
    let lane = 0;
    while (taken.has(lane)) lane++;
    trackOf.set(track.net, lane);
    tracksIn[track.strip] = Math.max(tracksIn[track.strip], lane + 1);
  }
  /** @type {Map<DiagramNet, Map<number, number>>} */
  const laneOf = new Map();
  const lanesIn = new Array(Math.max(0, rows - 1)).fill(1);
  for (const [strip, bars] of strips) {
    const { lanes, count } = stackBars(bars);
    lanesIn[strip] = count;
    for (const [bar, lane] of lanes) {
      const own = laneOf.get(bar.net) ?? new Map();
      own.set(strip, lane);
      laneOf.set(bar.net, own);
    }
  }
  const starts = new Set(trees.map((tree) => tree.start));
  return {
    lanes: laneOf,
    tracks: trackOf,
    aside,
    /** the height of the strip under each row but the last */
    gaps: lanesIn.map(
      (/** @type {number} */ count) => DIAGRAM.GAP + (count - 1) * DIAGRAM.LANE,
    ),
    /** the width of the strip on the left of each column, and of the one after the last */
    strips: tracksIn.map((/** @type {number} */ count, index) =>
      Math.max(
        index === 0 || index === columns
          ? DIAGRAM.EDGE
          : starts.has(index)
            ? DIAGRAM.TREES
            : DIAGRAM.STRIP,
        (count + 1) * DIAGRAM.TRACK,
      ),
    ),
  };
}

/** @typedef {ReturnType<typeof diagramRoutes>} DiagramRoutes */

/**
 * @typedef {object} DiagramLine one line of the diagram, from one box to another
 * @property {string} from
 * @property {string} to
 * @property {number} net lines of the same net may share a stretch
 * @property {"plan" | "step" | "optional"} style
 * @property {[number, number][]} points its corners
 */

/**
 * The lines as points, for the sizes the page measured.
 * @param {object} input
 * @param {DiagramPlaces} input.places
 * @param {DiagramRoutes} input.routes
 * @param {number} input.width the width of a box
 * @param {number[]} input.tops where each row starts
 * @param {(slug: string) => number} input.bottom where the box of a certification ends
 * @returns {DiagramLine[]}
 */
export function diagramLines({ places, routes, width, tops, bottom }) {
  const { items, nets } = places;
  const { strips, gaps } = routes;
  const bySlug = new Map(items.map((item) => [item.slug, item]));
  /** @type {number[]} */
  const lefts = [];
  strips.reduce((x, strip) => {
    lefts.push(x + strip);
    return x + strip + width;
  }, 0);
  /** @param {string} slug */
  const cell = (slug) => /** @type {DiagramItem} */ (bySlug.get(slug));
  // However many lines end on one box, they all end on its top.
  const most = Math.max(
    1,
    ...nets.flatMap((net) => net.to.map(({ port }) => Math.abs(port))),
  );
  const apart = Math.min(DIAGRAM.PORT, (width / 2 - 12) / most);
  /** @param {string} slug @param {number} port */
  const end = (slug, port) =>
    lefts[cell(slug).column] + width / 2 + port * apart;
  /** @param {DiagramNet} net @param {number} strip the strip under this row */
  const height = (net, strip) =>
    tops[strip + 1] -
    gaps[strip] +
    DIAGRAM.GAP / 2 +
    (routes.lanes.get(net)?.get(strip) ?? 0) * DIAGRAM.LANE;
  return nets.flatMap((net, index) => {
    const from = cell(net.from);
    const left = lefts[from.column];
    const top = tops[from.row];
    return net.to.map(({ slug, port, plan }) => {
      const to = cell(slug);
      const x = end(slug, port);
      const y = tops[to.row];
      /** @type {[number, number][]} */
      let points;
      if (net.kind === "beside")
        points = [
          [left + width, top + DIAGRAM.BESIDE],
          [lefts[to.column], top + DIAGRAM.BESIDE],
        ];
      else if (net.kind === "right" || net.kind === "left") {
        const right = net.kind === "right";
        const strip = from.column + (right ? 1 : 0);
        const side = right ? left + width : left;
        const out = top + (right ? DIAGRAM.RIGHT : DIAGRAM.LEFT);
        const lane = routes.tracks.get(net) ?? 0;
        // The lanes of a strip share it evenly.
        const count = Math.max(
          1,
          ...[...routes.tracks]
            .filter(
              ([other]) =>
                cell(other.from).column + (other.kind === "right" ? 1 : 0) ===
                strip,
            )
            .map(([, taken]) => taken + 1),
        );
        const across =
          lefts[strip] -
          strips[strip] +
          ((lane + 1) * strips[strip]) / (count + 1);
        const over = height(net, to.row - 1);
        points = [
          [side, out],
          [across, out],
          [across, over],
          [x, over],
          [x, y],
        ];
      } else {
        const start =
          left + width / 2 + (routes.aside.get(net) ?? 0) * DIAGRAM.ASIDE;
        const over = height(net, from.row);
        points =
          start === x
            ? [
                [start, bottom(net.from)],
                [x, y],
              ]
            : [
                [start, bottom(net.from)],
                [start, over],
                [x, over],
                [x, y],
              ];
      }
      return {
        from: net.from,
        to: slug,
        net: index,
        style: net.kind === "optional" ? "optional" : plan ? "plan" : "step",
        // on whole pixels, so the lines stay sharp
        points: points.map(([a, b]) => [Math.round(a), Math.round(b)]),
      };
    });
  });
}

/**
 * The same trees for a narrow screen: one box under the other, each set in under the certification it
 * follows, the plan before the suggestions. Lines from other trees are left to the boxes' text.
 * @param {DiagramNode[]} forest
 * @returns {(Omit<DiagramItem, "column" | "row"> & { depth: number })[]}
 */
export function diagramOutline(forest) {
  /** @type {(Omit<DiagramItem, "column" | "row"> & { depth: number })[]} */
  const items = [];
  forest.forEach((root, tree) => {
    /** @param {DiagramNode} node @param {number} depth @param {string} [parent] */
    const visit = (node, depth, parent) => {
      items.push({ slug: node.slug, node, parent, tree, depth });
      const under = { parent: node.slug, tree, depth: depth + 1 };
      for (const step of node.before)
        items.push({
          slug: step.slug,
          step,
          before: node.next[0]?.slug,
          ...under,
        });
      for (const next of node.next) visit(next, depth + 1, node.slug);
      for (const step of node.steps)
        items.push({ slug: step.slug, step, ...under });
      if (node.more)
        items.push({ slug: node.more.slug, more: node.more, ...under });
      for (const step of unfolded(node))
        items.push({ slug: step.slug, step, ...under });
    };
    visit(root, 0);
  });
  return items;
}

/**
 * The lines of an outline: from a box's bottom, near its left edge, down to each box under it and into
 * that one's side.
 * @param {{ slug: string, parent?: string, node?: DiagramNode }[]} items
 * @param {(slug: string) => { left: number, top: number, bottom: number }} boxOf
 * @returns {DiagramLine[]}
 */
export function outlineLines(items, boxOf) {
  const nets = [...new Set(items.map((item) => item.parent))];
  return items.flatMap(({ slug, parent, node }) => {
    if (!parent) return [];
    const from = boxOf(parent);
    const to = boxOf(slug);
    const x = from.left + DIAGRAM.STEM;
    const y = to.top + DIAGRAM.STUB;
    return [
      {
        from: parent,
        to: slug,
        net: nets.indexOf(parent),
        style: /** @type {"plan" | "step"} */ (node ? "plan" : "step"),
        points: /** @type {[number, number][]} */ ([
          [x, from.bottom],
          [x, y],
          [to.left, y],
        ]),
      },
    ];
  });
}
