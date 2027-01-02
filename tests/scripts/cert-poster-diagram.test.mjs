// The diagram of a plan on the Certification Poster (src/utils/cert-poster-diagram.mjs): what hangs from
// what, where each box goes and how the lines run. The rules are checked over every certification, every
// pair and a few thousand random plans, on the site's own relationships, because a diagram that is right
// for a handful of plans can still lose a box or run two lines together for another.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import {
  DIAGRAM,
  dependentsOf,
  diagramLines,
  diagramOutline,
  diagramPlaces,
  diagramRoutes,
  drawnSteps,
  foldForest,
  outlineLines,
  planForest,
} from "../../src/utils/cert-poster-diagram.mjs";
import {
  foldStages,
  listedSteps,
  outgrownFundamentals,
  planPath,
  sectionKey,
} from "../../src/utils/cert-poster-plan.mjs";
import { certNextSteps, posterColumn } from "../../src/utils/cert-poster.mjs";
import { readRoadmap } from "../../src/utils/cert-roadmap.mjs";
import {
  sampleCertifications,
  sampleNextSteps,
} from "./helpers/cert-sample.mjs";

const root = resolve(import.meta.dirname, "../..");
const { certifications } = loadCertPoster(root);
const nextSteps = certNextSteps(certifications, readRoadmap(root).nextSteps);
/** The certifications as the page's script reads them from the tiles. */
const tilesOf = (list) =>
  new Map(
    list.map((cert) => {
      const columns = certPosterOverlay.posterBridges?.[cert.slug] ?? [
        posterColumn(cert, certPosterOverlay),
      ];
      return [
        cert.slug,
        {
          slug: cert.slug,
          tier: cert.tier,
          exams: cert.exams.map((exam) => exam.code),
          prerequisites: cert.prerequisites.flatMap(
            (item) => item.certifications,
          ),
          prerequisitesAll: cert.prerequisiteCertifications.length > 0,
          retired: Boolean(cert.retired),
          retiring:
            !cert.retired &&
            cert.exams.length > 0 &&
            cert.exams.every((exam) => exam.status === "RETIRING"),
          replacedBy: cert.replacedBy ?? [],
          column: columns[0],
          columns: [...columns],
        },
      ];
    }),
  );
const certs = tilesOf(certifications);
const live = [...certs.values()]
  .filter((cert) => !cert.retired)
  .map((cert) => cert.slug);
const codeOf = (slug) => certs.get(slug)?.exams.join("+") ?? slug;
const nameOf = ({ plan, held }) =>
  `plan ${[...plan].map(codeOf).join(", ") || "nothing"}, held ${[...held].map(codeOf).join(", ") || "nothing"}`;
/** assert.ok for the checks that run a million times: the message is only written when one fails. */
const check = (good, message) => {
  if (!good) assert.fail(message());
};
const planOf = (plan, held = []) => ({
  plan: new Set(plan),
  held: new Set(held),
});

// Every certification alone, every pair (planned, and one of them held), random plans of 3 to 14 (always
// the same ones), and everything at once.
const plans = (() => {
  const all = [];
  for (const [index, a] of live.entries()) {
    all.push(planOf([a]), planOf([], [a]));
    for (const b of live.slice(index + 1))
      all.push(planOf([a, b]), planOf([a], [b]));
  }
  let seed = 20261222;
  const random = () =>
    (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let count = 0; count < 2500; count++) {
    const size = 3 + Math.floor(random() * 12);
    const picked = live
      .map((slug) => [random(), slug])
      .sort(([a], [b]) => a - b)
      .slice(0, size)
      .map(([, slug]) => slug);
    const held = Math.floor(random() * size);
    all.push(planOf(picked.slice(held), picked.slice(0, held)));
  }
  return [...all, planOf(live), planOf([], live)];
})();
const forests = plans.map((input) => ({
  input,
  forest: planForest({ certs, nextSteps, ...input }),
  sections: planPath({ certs, nextSteps, ...input }).sections,
}));

/** Every certification of a forest with the one it hangs from and the tree it is in. */
const nodesOf = (forest) => {
  const nodes = [];
  forest.forEach((tree, index) => {
    const visit = (node, parent) => {
      nodes.push({ node, parent, tree: index });
      for (const next of node.next) visit(next, node.slug);
    };
    visit(tree);
  });
  return nodes;
};
// As the page draws them: the weaker next steps behind their "More options" boxes, all closed, and all of
// them opened or every other one.
const drawn = forests.flatMap(({ input, forest, sections }, index) => {
  const boxes = nodesOf(forest).map(({ node }) => node.slug);
  const opened = new Set(boxes.filter((_, at) => index % 2 || at % 2));
  return [
    { input, forest: foldForest(forest, { sections }) },
    { input, forest: foldForest(forest, { sections, opened }) },
  ];
});
const leadsTo = (from, to) =>
  (nextSteps[from] ?? []).some((group) => group.slugs.includes(to));
const needs = (slug) => certs.get(slug).prerequisites;

test("every certification of a plan is in the diagram once, and so is every next step", () => {
  for (const { input, forest } of forests) {
    const nodes = nodesOf(forest);
    const steps = nodes.flatMap(({ node }) => [...node.steps, ...node.before]);
    const shown = [
      ...nodes.map(({ node }) => node.slug),
      ...steps.flatMap((step) => [step.slug, ...step.needs]),
    ];
    assert.equal(new Set(shown).size, shown.length, nameOf(input));
    assert.deepEqual(
      nodes.map(({ node }) => node.slug).sort(),
      [...input.plan, ...input.held].sort(),
      nameOf(input),
    );
    // The same next steps as the list next to it; a prerequisite in front of a step may be extra.
    const { suggested } = planPath({ certs, nextSteps, ...input });
    for (const slug of suggested)
      assert.ok(shown.includes(slug), `${codeOf(slug)}: ${nameOf(input)}`);
    for (const { slug } of steps)
      assert.ok(suggested.has(slug), `${codeOf(slug)}: ${nameOf(input)}`);
  }
});

test("every line of the diagram is a relationship or a prerequisite", () => {
  for (const { input, forest } of forests) {
    const nodes = nodesOf(forest);
    const treeOf = new Map(nodes.map(({ node, tree }) => [node.slug, tree]));
    const joined = (from, to) => leadsTo(from, to) || needs(to).includes(from);
    for (const { node, parent, tree } of nodes) {
      if (parent)
        assert.ok(
          joined(parent, node.slug),
          `${codeOf(parent)} > ${codeOf(node.slug)}: ${nameOf(input)}`,
        );
      for (const step of [...node.steps, ...node.before]) {
        for (const from of [node.slug, ...step.also])
          assert.ok(
            joined(from, step.slug),
            `${codeOf(from)} > ${codeOf(step.slug)}: ${nameOf(input)}`,
          );
        // One line from each other tree, and none from its own.
        const trees = step.also.map((slug) => treeOf.get(slug));
        assert.ok(!trees.includes(tree), nameOf(input));
        assert.equal(new Set(trees).size, trees.length, nameOf(input));
        for (const slug of step.needs)
          assert.ok(needs(step.slug).includes(slug), nameOf(input));
        // Never asked for once one that counts is held or planned.
        if (step.needs.length && !certs.get(step.slug).prerequisitesAll)
          assert.ok(
            !needs(step.slug).some(
              (slug) => input.plan.has(slug) || input.held.has(slug),
            ),
            nameOf(input),
          );
      }
      for (const step of node.before)
        assert.ok(leadsTo(step.slug, node.next[0].slug), nameOf(input));
    }
  }
});

test("the box of a certification never depends on the order it was planned in", () => {
  for (const { input, forest } of forests.filter((_, index) => !(index % 7)))
    assert.deepEqual(
      planForest({
        certs,
        nextSteps,
        plan: new Set([...input.plan].reverse()),
        held: new Set([...input.held].reverse()),
      }),
      forest,
      nameOf(input),
    );
});

// The examples below read the frozen data of helpers/cert-sample.mjs, so that a changed level in
// cert-relations.json or a retirement does not fail them; the rules around them read the live data.
const tiles = tilesOf(sampleCertifications);
/** The exam codes of an example's certification, and back. */
const named = (slug) => tiles.get(slug).exams.join("+");
const slugOf = (code) => {
  const slug = [...tiles.keys()].find(
    (entry) => named(entry) === code && !tiles.get(entry).retired,
  );
  assert.ok(slug, `${code} is not in the sample`);
  return slug;
};
/** The diagram of a plan written with exam codes. */
const draw = (plan, held = []) =>
  planForest({
    certs: tiles,
    nextSteps: sampleNextSteps,
    ...planOf(plan.map(slugOf), held.map(slugOf)),
  });
/** [code, the codes of the certifications under it] of each tree, all the way down. */
const shape = (forest) =>
  forest.map(({ slug, next }) => [
    named(slug),
    ...(next.length ? [shape(next)] : []),
  ]);
const stepOf = (forest, code) => {
  for (const { node } of nodesOf(forest))
    for (const step of [...node.steps, ...node.before])
      if (named(step.slug) === code)
        return {
          from: named(node.slug),
          relation: step.relation,
          needs: step.needs.map(named),
          also: step.also.map(named),
          level: step.group.level,
        };
  return undefined;
};

test("the certifications of a plan hang from what they follow", () => {
  // From a prerequisite, or in the same poster column from the first level above Fundamentals: not from
  // AZ-900, nor from AZ-305. AZ-104 and AZ-700 lead to each other, which must not pull them apart.
  assert.deepEqual(
    shape(
      draw([
        "AZ-900",
        "AZ-104",
        "AZ-700",
        "AZ-802",
        "AZ-120",
        "AZ-140",
        "AZ-305",
      ]),
    ),
    [
      [
        "AZ-900",
        [
          [
            "AZ-104",
            [["AZ-305"], ["AZ-700"], ["AZ-802"], ["AZ-120"], ["AZ-140"]],
          ],
        ],
      ],
    ],
  );
  assert.deepEqual(
    shape(draw(["AZ-305", "AZ-700", "AZ-802", "AZ-140"], ["AZ-104"])),
    [["AZ-104", [["AZ-305"], ["AZ-700"], ["AZ-802"], ["AZ-140"]]]],
  );
  // Peers side by side, each from the certification below them.
  assert.deepEqual(shape(draw(["DP-600", "DP-700"], ["DP-900"])), [
    ["DP-900", [["DP-600"], ["DP-700"]]],
  ]);
  // Another area is a tree of its own, and a certification nothing follows is still there.
  assert.deepEqual(shape(draw(["AZ-104", "SC-200"], ["AZ-900"])), [
    ["AZ-900", [["AZ-104"]]],
    ["SC-200"],
  ]);
  assert.deepEqual(shape(draw(["AB-730", "AB-100"])), [["AB-730"], ["AB-100"]]);
});

test("each next step hangs from what it really follows", () => {
  const plan = draw(["AZ-104", "AZ-305", "SC-200"], ["AZ-900"]);
  // A prerequisite decides.
  assert.deepEqual(stepOf(plan, "AZ-401"), {
    from: "AZ-104",
    relation: "requires",
    needs: [],
    also: [],
    level: 2,
  });
  assert.equal(stepOf(plan, "SC-100").from, "SC-200");
  assert.equal(stepOf(plan, "SC-100").relation, "requires");
  // Otherwise the nearest tier that leads to it: Associates from Associates.
  assert.equal(stepOf(plan, "AZ-700").from, "AZ-104");
  assert.equal(stepOf(plan, "AZ-700").relation, "same");
  // A step two trees lead to is drawn once, in the tree of its own area, with a line from the other.
  assert.equal(stepOf(plan, "SC-500").from, "SC-200");
  assert.deepEqual(stepOf(plan, "SC-500").also, ["AZ-104"]);
  // Only the AI exams lead to AI-103, and so to AI-500: none of these does.
  assert.equal(stepOf(plan, "AI-103"), undefined);
  assert.equal(stepOf(plan, "AI-500"), undefined);
  assert.equal(
    stepOf(draw(["AB-410", "AB-100"], ["PL-900"]), "AI-103"),
    undefined,
  );
  // A certification's own steps stay with it: AZ-700 leads to SC-500, and SC-100 does not take that into
  // a chain of its own.
  const network = draw(["AZ-700"], ["AZ-900"]);
  assert.equal(stepOf(network, "SC-500").from, "AZ-700");
  assert.deepEqual(stepOf(network, "SC-100").needs, []);
});

test("a prerequisite still to get goes in front of its step, once", () => {
  const ai = stepOf(draw(["DP-420"]), "AI-500");
  assert.deepEqual([ai.from, ai.needs], ["DP-420", ["AI-103"]]);
  assert.deepEqual(stepOf(draw(["SC-100"]), "AZ-305").needs, ["AZ-104"]);
  // Not when an alternative is held or planned, or is a next step already.
  assert.deepEqual(stepOf(draw(["GH-300"]), "AZ-401").needs, []);
  // Holding AI-500 means holding AI-103, its only prerequisite, which AB-100 accepts too.
  assert.deepEqual(stepOf(draw([], ["AI-500"]), "AB-100").needs, []);
  // PL-900 leads to AB-410 first; AB-100, only its level 5 step, does not take AB-410 into its chain.
  const power = draw(["PL-900"]);
  assert.equal(stepOf(power, "AB-410").level, 1);
  assert.deepEqual(stepOf(power, "AB-410").needs, []);
  assert.equal(stepOf(power, "AB-100").level, 5);
  assert.deepEqual(stepOf(power, "AB-100").needs, []);
});

/** Every next step of a forest by where it is: shown (with the prerequisites in front of it) or in a box. */
const stepsOf = (forest) => {
  const nodes = nodesOf(forest).map(({ node }) => node);
  const open = nodes.flatMap(({ steps, before }) => [...steps, ...before]);
  const boxes = nodes.flatMap(({ more }) => more ?? []);
  return { open, boxes };
};
const withNeeds = (steps) =>
  steps.flatMap((step) => [...step.needs, step.slug]);

test("the diagram folds the next steps that the list folds, and loses none", () => {
  for (const { input, forest, sections } of forests) {
    const about = () => nameOf(input);
    const folded = foldForest(forest, { sections });
    const { open, boxes } = stepsOf(folded);
    const listed = new Set(
      sections.flatMap(({ stages }) => stages.flatMap(({ slugs }) => slugs)),
    );
    const inView = new Set(
      sections.flatMap(({ stages }) =>
        foldStages(stages).open.flatMap(({ slugs }) => slugs),
      ),
    );
    // What the list shows is on the diagram without opening anything (a stage names what is planned too).
    const seen = new Set([...withNeeds(open), ...input.plan, ...input.held]);
    for (const slug of inView) check(seen.has(slug), about);
    // A box holds nothing that the list shows, says how many next steps it holds, and has at least one.
    for (const { steps, options } of boxes) {
      check(steps.length > 0, about);
      check(!withNeeds(steps).some((slug) => inView.has(slug)), about);
      assert.deepEqual(
        options,
        withNeeds(steps).filter((slug) => listed.has(slug)),
        nameOf(input),
      );
    }
    // Everything else is as it was, in the same order.
    const all = (trees) =>
      nodesOf(trees).map(({ node, parent, tree }) => [
        node.slug,
        parent,
        tree,
        node.before,
        new Set([...node.steps, ...(node.more?.steps ?? [])]),
      ]);
    assert.deepEqual(all(folded), all(forest), nameOf(input));
  }
});

test("a step with a prerequisite in front of it folds only when the list shows neither", () => {
  const step = (slug, ...first) => ({ slug, needs: first });
  const stage = (level, ...slugs) => ({ level, slugs });
  const [tree] = foldForest(
    [
      {
        slug: "plan",
        next: [],
        before: [],
        steps: [
          step("strong"),
          step("weak", "seen elsewhere"),
          step("weaker", "folded too"),
          step("weakest", "not a next step"),
        ],
      },
    ],
    {
      sections: [
        {
          stages: [
            stage(1, "strong"),
            stage(3, "weak", "folded too"),
            stage(4, "weaker", "weakest"),
          ],
        },
        // nothing below level 3 here, so the list keeps it open
        { stages: [stage(3, "seen elsewhere")] },
      ],
    },
  );
  assert.deepEqual(
    tree.steps.map(({ slug }) => slug),
    ["strong", "weak"],
  );
  assert.deepEqual(tree.more.options, ["folded too", "weaker", "weakest"]);
});

test("a next step only stays hidden behind a box while something else is there to see", () => {
  for (const { input, forest } of drawn.filter((_, index) => index % 2 === 0)) {
    const { open, boxes } = stepsOf(forest);
    if (boxes.length) check(open.length > 0, () => nameOf(input));
  }
});

test("the list names a next step once in a section, where its strongest relationship puts it, with that text", () => {
  for (const { input, sections } of forests)
    for (const { sources, stages } of sections) {
      const about = () => `${nameOf(input)}: after ${sources.join(" + ")}`;
      const slugs = stages.flatMap((stage) => stage.slugs);
      check(new Set(slugs).size === slugs.length, about);
      check(
        stages.every(({ level }, at) => !at || stages[at - 1].level < level),
        about,
      );
      const groups = sources
        .filter(
          (slug) => !outgrownFundamentals(certs, nextSteps, input.held, slug),
        )
        .flatMap((slug) => nextSteps[slug] ?? []);
      for (const { level, summary, leads, notes, ...stage } of stages) {
        // the sentence that introduces a stage is worded for the certifications under it
        check(
          !leads || summary === leads[stage.slugs.length > 1 ? 1 : 0],
          about,
        );
        for (const slug of stage.slugs) {
          const ways = groups.filter((group) => group.slugs.includes(slug));
          const strongest = Math.min(...ways.map((group) => group.level));
          check(level === strongest, about);
          check(
            Boolean(notes[slug]) &&
              ways.some(
                (group) =>
                  group.level === level && group.notes[slug] === notes[slug],
              ),
            about,
          );
        }
      }
    }
});

test("the poster marks the next steps the panel shows, and all of them once every box is open", () => {
  for (const { input, forest, sections } of forests) {
    const about = () => nameOf(input);
    const pathWith = (shown) =>
      planPath({
        certs,
        nextSteps,
        ...input,
        marked: (slug) => shown.has(slug),
      });
    const whole = planPath({ certs, nextSteps, ...input });
    for (const shown of [
      drawnSteps(foldForest(forest, { sections })),
      listedSteps(sections),
    ]) {
      const { suggested, edges } = pathWith(shown);
      assert.deepEqual(
        [...suggested],
        [...whole.suggested].filter((slug) => shown.has(slug)),
        nameOf(input),
      );
      // Every arrow joins what is planned, held or marked.
      const drawnTo = new Set([...input.plan, ...input.held, ...suggested]);
      for (const { from, to } of edges)
        check(drawnTo.has(from) && drawnTo.has(to), about);
    }
    const opened = new Set(nodesOf(forest).map(({ node }) => node.slug));
    for (const shown of [
      drawnSteps(foldForest(forest, { sections, opened })),
      listedSteps(sections, new Set(sections.map(sectionKey))),
    ])
      assert.deepEqual(pathWith(shown), whole, nameOf(input));
  }
});

test("an opened box shows its next steps right after it, and moves nothing before it", () => {
  for (const { input, forest, sections } of forests.filter(
    (_, index) => index % 5 === 0,
  )) {
    const closed = diagramPlaces(foldForest(forest, { sections }));
    for (const box of closed.items.filter(({ more }) => more)) {
      const opened = diagramPlaces(
        foldForest(forest, { sections, opened: new Set([box.more.of]) }),
      );
      const before = ({ row, column }) =>
        row < box.row || (row === box.row && column <= box.column);
      const places = (items) =>
        items.map(({ slug, column, row }) => `${slug} ${column} ${row}`);
      const now = new Set(places(opened.items));
      for (const place of places(
        closed.items.filter((item) => item.tree === box.tree && before(item)),
      ))
        check(now.has(place), () => `${place}: ${nameOf(input)}`);
      assert.deepEqual(
        opened.items
          .filter(
            ({ row, column }) =>
              row === box.row &&
              column > box.column &&
              column <= box.column + box.more.steps.length,
          )
          .map(({ slug }) => slug)
          .sort(),
        box.more.steps.map(({ slug }) => slug).sort(),
        nameOf(input),
      );
    }
  }
});

test("AZ-104 shows its strongest next steps and folds the others", () => {
  const input = planOf([slugOf("AZ-104")]);
  const { sections } = planPath({
    certs: tiles,
    nextSteps: sampleNextSteps,
    ...input,
  });
  const forest = draw(["AZ-104"]);
  const [azure] = foldForest(forest, { sections });
  assert.deepEqual(
    azure.steps.map((step) => named(step.slug)),
    ["AZ-305", "AZ-401", "SC-500"],
  );
  assert.equal(azure.more.open, false);
  assert.ok(azure.more.options.length > 3);
  // Closed, a box stands for its next steps, and AZ-104 names only what a line joins it to.
  const slugs = (trees) =>
    diagramPlaces(trees).items.map(({ slug, more }) =>
      more ? "more" : named(slug),
    );
  assert.deepEqual(slugs([azure]), [
    "AZ-104",
    "AZ-305",
    "AZ-401",
    "SC-500",
    "more",
  ]);
  const opened = foldForest(forest, { sections, opened: input.plan });
  assert.equal(slugs(opened).length, 5 + azure.more.steps.length);
  assert.deepEqual(
    diagramOutline(opened)
      .slice(5)
      .map(({ slug }) => slug),
    azure.more.steps.map(({ slug }) => slug),
  );
});

test("with AZ-900 earned and AZ-104 planned the poster marks four next steps until a box is open", () => {
  const input = planOf([slugOf("AZ-104")], [slugOf("AZ-900")]);
  const path = (shown) =>
    planPath({
      certs: tiles,
      nextSteps: sampleNextSteps,
      ...input,
      ...(shown ? { marked: (slug) => shown.has(slug) } : {}),
    });
  const marked = (shown) => [...path(shown).suggested].map(named).sort();
  const { sections } = path();
  const forest = draw(["AZ-104"], ["AZ-900"]);
  const four = ["AI-200", "AZ-305", "AZ-401", "SC-500"];
  assert.deepEqual(marked(listedSteps(sections)), four);
  assert.deepEqual(marked(drawnSteps(foldForest(forest, { sections }))), four);
  const all = marked();
  assert.ok(all.length > 8);
  // Each certification has a box of its own in the diagram, and the list one for both.
  const withBox = (...codes) =>
    marked(
      drawnSteps(
        foldForest(forest, { sections, opened: new Set(codes.map(slugOf)) }),
      ),
    );
  assert.ok(withBox("AZ-104").length > 4);
  assert.ok(!withBox("AZ-104").includes("SC-900"));
  assert.deepEqual(withBox("AZ-104", "AZ-900"), all);
  assert.deepEqual(
    marked(listedSteps(sections, new Set(sections.map(sectionKey)))),
    all,
  );
});

test("a step recommended before the next certification of the plan sits beside the one above", () => {
  const [github] = draw(["GH-300", "GH-900"]);
  assert.deepEqual(
    github.before.map((step) => named(step.slug)),
    ["GH-700"],
  );
  const { items, nets } = diagramPlaces([github]);
  const at = (code) => items.find((item) => named(item.slug) === code);
  assert.deepEqual(
    [at("GH-700").row, at("GH-700").column - at("GH-900").column],
    [at("GH-900").row, 1],
  );
  assert.equal(at("GH-300").column, at("GH-900").column);
  assert.deepEqual(
    nets
      .filter((net) => net.kind === "beside" || net.kind === "optional")
      .map((net) => [net.kind, named(net.from), named(net.to[0].slug)]),
    [
      ["beside", "GH-900", "GH-700"],
      ["optional", "GH-700", "GH-300"],
    ],
  );
});

test("a certification of the plan names what it is a prerequisite for", () => {
  const forest = draw(["AZ-305", "AZ-700"], ["AZ-104"]);
  assert.deepEqual(
    [...dependentsOf(forest, tiles)].map(([slug, list]) => [
      named(slug),
      list.map(named).sort(),
    ]),
    [["AZ-104", ["AZ-305", "AZ-401"]]],
  );
});

test("each box has a cell of its own, in the row under what it hangs from", () => {
  for (const { input, forest } of drawn) {
    const { items, trees, columns, rows } = diagramPlaces(forest);
    const bySlug = new Map(items.map((item) => [item.slug, item]));
    assert.equal(
      new Set(items.map((item) => `${item.column} ${item.row}`)).size,
      items.length,
      nameOf(input),
    );
    for (const item of items) {
      const { start, end } = trees[item.tree];
      assert.ok(item.column >= start && item.column <= end, nameOf(input));
      assert.ok(item.row < rows, nameOf(input));
      const parent = bySlug.get(item.parent);
      assert.equal(
        item.row,
        parent ? parent.row + (item.before ? 0 : 1) : 0,
        nameOf(input),
      );
    }
    // Trees side by side, with no column left over.
    assert.deepEqual(
      trees.map((tree) => tree.start),
      [0, ...trees.slice(0, -1).map((tree) => tree.end + 1)],
    );
    assert.equal(columns, trees.at(-1).end + 1);
  }
});

/** The page's part: boxes of all sorts of heights, and where that puts the rows. */
const measure = (places, routes, width, seed) => {
  let next = seed + 1;
  const height = () => 100 + ((next = (next * 48271) % 2147483647) % 300);
  const heights = new Map(places.items.map((item) => [item.slug, height()]));
  const tops = [];
  let y = 40;
  for (let row = 0; row < places.rows; row++) {
    tops.push(y);
    y +=
      Math.max(
        ...places.items
          .filter((item) => item.row === row)
          .map((item) => heights.get(item.slug)),
      ) + (routes.gaps[row] ?? 0);
  }
  const lefts = [];
  routes.strips.reduce((x, strip) => {
    lefts.push(x + strip);
    return x + strip + width;
  }, 0);
  const boxes = new Map(
    places.items.map((item) => [
      item.slug,
      {
        left: lefts[item.column],
        right: lefts[item.column] + width,
        top: tops[item.row],
        bottom: tops[item.row] + heights.get(item.slug),
      },
    ]),
  );
  return { tops, boxes, bottom: (slug) => boxes.get(slug).bottom };
};

const segmentsOf = (line) =>
  line.points.slice(1).map(([x, y], index) => {
    const [a, b] = line.points[index];
    return {
      line,
      left: Math.min(a, x),
      right: Math.max(a, x),
      top: Math.min(b, y),
      bottom: Math.max(b, y),
      upright: a === x,
      level: b === y,
    };
  });

test("the lines join their boxes, never cross one, and never run together", () => {
  // As wide as the page's boxes, and narrower, as with smaller text.
  for (const [index, { input, forest }] of drawn.entries()) {
    const width = index % 3 ? 184 : 138;
    const places = diagramPlaces(forest);
    const routes = diagramRoutes(places);
    const { tops, boxes, bottom } = measure(places, routes, width, index);
    const lines = diagramLines({ places, routes, width, tops, bottom });
    assert.equal(
      lines.length,
      places.nets.reduce((sum, net) => sum + net.to.length, 0),
    );
    const segments = lines.flatMap(segmentsOf);
    for (const line of lines) {
      const about = `${codeOf(line.from)} > ${codeOf(line.to)}: ${nameOf(input)}`;
      const on = ([x, y], box) =>
        x >= box.left &&
        x <= box.right &&
        y >= box.top - 0.5 &&
        y <= box.bottom + 0.5;
      assert.ok(on(line.points[0], boxes.get(line.from)), about);
      assert.ok(on(line.points.at(-1), boxes.get(line.to)), about);
    }
    for (const segment of segments) {
      const about = () =>
        `${codeOf(segment.line.from)} > ${codeOf(segment.line.to)}: ${nameOf(input)}`;
      check(segment.upright || segment.level, about);
      for (const box of boxes.values())
        check(
          segment.right <= box.left + 0.5 ||
            segment.left >= box.right - 0.5 ||
            segment.bottom <= box.top + 0.5 ||
            segment.top >= box.bottom - 0.5,
          about,
        );
    }
    // Lines of different certifications keep apart, except where one passes straight over the other.
    const ROOM = 5;
    segments.forEach((a, at) => {
      for (let index = at + 1; index < segments.length; index++) {
        const b = segments[index];
        if (
          a.line.net === b.line.net ||
          a.right + ROOM < b.left ||
          b.right + ROOM < a.left ||
          a.bottom + ROOM < b.top ||
          b.bottom + ROOM < a.top
        )
          continue;
        const [up, across] = a.upright && !a.level ? [a, b] : [b, a];
        check(
          up.upright &&
            across.level &&
            up.left > across.left + ROOM - 1 &&
            up.left < across.right - ROOM + 1 &&
            across.top > up.top + 2 &&
            across.top < up.bottom - 2,
          () =>
            `${codeOf(a.line.from)} > ${codeOf(a.line.to)} and ${codeOf(b.line.from)} > ${codeOf(b.line.to)}: ${nameOf(input)}`,
        );
      }
    });
  }
});

test("ordinary plans have no crossing lines at all", () => {
  const crossings = (plan, held, open) => {
    const input = planOf(plan.map(slugOf), held.map(slugOf));
    const { sections } = planPath({
      certs: tiles,
      nextSteps: sampleNextSteps,
      ...input,
    });
    const places = diagramPlaces(
      foldForest(draw(plan, held), {
        sections,
        opened: open ? new Set([...input.plan, ...input.held]) : new Set(),
      }),
    );
    const routes = diagramRoutes(places);
    const { tops, bottom } = measure(places, routes, 184, 1);
    const segments = diagramLines({
      places,
      routes,
      width: 184,
      tops,
      bottom,
    }).flatMap(segmentsOf);
    return segments.filter((a) =>
      segments.some(
        (b) =>
          a.line.net !== b.line.net &&
          a.upright &&
          b.level &&
          a.left > b.left &&
          a.left < b.right &&
          b.top > a.top &&
          b.top < a.bottom,
      ),
    ).length;
  };
  for (const [plan, held] of [
    [["AZ-104"], ["AZ-900"]],
    [["AZ-305", "AZ-700", "AZ-802", "AZ-140"], ["AZ-104"]],
    [["GH-300"], ["GH-900"]],
    [["AB-410", "AB-620"], ["PL-900"]],
    [["DP-600", "DP-700", "DP-300"], ["DP-900"]],
    [["SC-200", "SC-300", "SC-100"], ["SC-900"]],
  ])
    for (const open of [false, true])
      assert.equal(
        crossings(plan, held, open),
        0,
        `${plan} after ${held}, ${open ? "opened" : "closed"}`,
      );
});

test("on a phone the same trees are an outline, with a line into each box", () => {
  for (const { input, forest } of drawn) {
    const items = diagramOutline(forest);
    const wide = diagramPlaces(forest).items;
    assert.deepEqual(
      items.map((item) => item.slug).sort(),
      wide.map((item) => item.slug).sort(),
      nameOf(input),
    );
    // Each under the one it follows, one step further in, with nothing further out between the two.
    const position = new Map(items.map((item, index) => [item.slug, index]));
    const boxes = new Map();
    items.forEach((item, index) => {
      const above = position.get(item.parent) ?? -1;
      check(above < index, () => nameOf(input));
      check(item.depth === (above === -1 ? 0 : items[above].depth + 1), () =>
        nameOf(input),
      );
      for (let between = above + 1; between < index; between++)
        check(above === -1 || items[between].depth >= item.depth, () =>
          nameOf(input),
        );
      boxes.set(item.slug, {
        left: item.depth * DIAGRAM.INDENT,
        top: index * 102,
        bottom: index * 102 + 90,
      });
    });
    const lines = outlineLines(items, (slug) => boxes.get(slug));
    assert.equal(lines.length, items.filter((item) => item.parent).length);
    for (const segment of lines.flatMap(segmentsOf))
      for (const box of boxes.values())
        check(
          segment.right <= box.left ||
            segment.bottom <= box.top ||
            segment.top >= box.bottom,
          () =>
            `${codeOf(segment.line.from)} > ${codeOf(segment.line.to)}: ${nameOf(input)}`,
        );
  }
});
