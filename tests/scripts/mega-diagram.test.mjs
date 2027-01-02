// Tests of the mega diagram (tools/mega-diagram). The site builds its page from the data of
// the day (src/pages/certs/mega-diagram.astro). The committed copy, one file, is built by
// hand (node tools/mega-diagram/build.mjs), so it must not fall behind its parts or the
// relationships it draws; statuses and dates in it are as old as the last build. The rules
// of the filters, the search, the address and the layout (view.mjs) are tried on a small
// made-up diagram and, with random filters, on the real one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { examStatusNames } from "../../src/data_files/exam-status.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { examFacts } from "../../src/utils/exam-facts.mjs";
import { detours } from "../../src/utils/guide-changes/state.mjs";
import {
  hubLink,
  model as today,
  newestGuide,
} from "../../tools/mega-diagram/build-model.mjs";
import { assemblePage, sitePage } from "../../tools/mega-diagram/page.mjs";
import { readable } from "../../tools/mega-diagram/read.mjs";
import * as rules from "../../tools/mega-diagram/view.mjs";
import { socialSvg } from "../../tools/mega-diagram/social.mjs";
import {
  activeFilters,
  byHand,
  countsOf,
  find,
  fromAddress,
  indexModel,
  LINE_KINDS,
  PAGES,
  placeTiles,
  routeLines,
  shownBy,
  startView,
  STATUSES,
  statusesOf,
  TILE_WIDTH,
  toAddress,
  without,
  withoutPrerequisites,
} from "../../tools/mega-diagram/view.mjs";

const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const REBUILD = "run node tools/mega-diagram/build.mjs and commit the page";

const page = read("tools/mega-diagram/mega-diagram.html");
const template = read("tools/mega-diagram/template.html");
const help = read("tools/mega-diagram/help.html");
const model = JSON.parse(page.match(/const MODEL = (\{.*\});\r?\n/)[1]);

test("the committed diagram is built from its parts", () => {
  assert.ok(assemblePage(model) === page, REBUILD);
  for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g))
    new Script(code);
});

test("the app of an Office exam is on the diagram, also when no study guide of it is recorded", () => {
  const { examProducts } = JSON.parse(read("tools/mega-diagram/products.json"));
  const office = today.nodes.filter(
    ({ exams }) => exams.length === 1 && exams[0].startsWith("MO-"),
  );
  assert.ok(office.length > 5);
  for (const { id, exams, productPills } of office) {
    const apps = examProducts[exams[0]];
    assert.ok(
      apps,
      `${exams[0]}: name its app under examProducts in products.json`,
    );
    assert.deepEqual(
      productPills.products.map(({ name }) => name).sort(),
      [...apps].sort(),
      id,
    );
  }
});

test("the committed diagram shows every relationship as the file has it", () => {
  const shown = new Map(
    model.edges
      .filter((edge) => edge.level)
      .map((edge) => [`${edge.from} ${edge.to}`, edge]),
  );
  const { relations } = JSON.parse(read("src/data_files/cert-relations.json"));
  const facts = (level, reverseLevel, interest, text, mutual, unreviewed) => ({
    level,
    reverseLevel: reverseLevel ?? null,
    interest: interest ?? "",
    text,
    mutual: mutual === true,
    unreviewed: unreviewed === true,
  });
  for (const r of relations) {
    const edge = shown.get(`${r.from} ${r.to}`);
    assert.ok(edge, `${r.pair} is not on the diagram: ${REBUILD}`);
    assert.deepEqual(
      facts(
        edge.level,
        edge.reverseLevel,
        edge.interest,
        edge.context,
        edge.mutual,
        edge.unreviewed,
      ),
      facts(
        r.level,
        r.reverseLevel,
        r.interest,
        r.text,
        r.mutual,
        r.unreviewed,
      ),
      `${r.pair}: ${REBUILD}`,
    );
  }
  assert.equal(shown.size, relations.length, REBUILD);
});

// ── the rules, on a small diagram ─────────────────────────────────────────────────────
// Two areas, three types. AA-1 leads to AA-10 (level 1) and to AA-2 (level 3), AA-10 and
// BB-1 lead to each other (level 2 one way, 4 the other), AA-10 is required for AA-30, BB-9
// is retired and BB-1 replaces it, and two courses share pages.
const node = (id, col, row, more = {}) => ({
  id,
  name: `${id} name`,
  title: `The ${id} certification`,
  exams: [id.toUpperCase()],
  earlierExams: [],
  col,
  row,
  roles: [],
  products: [],
  ...more,
});
const small = indexModel({
  columns: [
    { id: "cloud", name: "Cloud" },
    { id: "data", name: "Data" },
  ],
  rows: [
    { id: "basics", name: "Basics" },
    { id: "job", name: "Job" },
    { id: "expert", name: "Expert" },
  ],
  exams: { "BB-1": { status: { text: "BETA" } } },
  levels: { 1: { name: "Next step" } },
  statusNames: { BETA: "Beta" },
  nodes: [
    node("aa-30", "cloud", "expert"),
    node("aa-10", "cloud", "job", {
      roles: ["Administrator"],
      products: ["Storage"],
      about: "running machines",
    }),
    node("aa-2", "cloud", "job", {
      roles: ["Developer"],
      earlierExams: ["OLD-5"],
      description: "It is about storage as well.",
    }),
    node("aa-1", "cloud", "basics"),
    node("bb-1", "data", "job", {
      roles: ["Developer", "Administrator"],
    }),
    node("bb-9", "data", "job", { retired: true }),
  ],
  edges: [
    { from: "aa-1", to: "aa-10", type: "next", level: 1 },
    { from: "aa-1", to: "aa-2", type: "later", level: 3 },
    {
      from: "aa-10",
      to: "bb-1",
      type: "next",
      level: 2,
      reverseLevel: 4,
      mutual: true,
    },
    { from: "aa-10", to: "aa-30", type: "prereq" },
    { from: "bb-9", to: "bb-1", type: "replace" },
    { from: "aa-2", to: "bb-1", type: "topic", weight: 40 },
  ],
});
const see = (address) => {
  const { view, unknown } = fromAddress(small, address);
  const { ids, lines } = shownBy(small, view);
  assert.deepEqual(unknown, [], address);
  return [
    small.nodes.filter(({ id }) => ids.has(id)).map(({ id }) => id),
    lines.map(({ from, to }) => `${from} ${to}`),
  ];
};
const certs = (address) => see(address)[0].join(" ");
const lines = (address) => see(address)[1].join(", ");

test("the diagram opens with everything but the lines that are no step", () => {
  assert.equal(certs(""), "aa-1 aa-2 aa-10 aa-30 bb-1 bb-9");
  assert.equal(lines(""), "aa-1 aa-10, aa-1 aa-2, aa-10 bb-1, bb-9 bb-1");
  assert.match(lines("full"), /aa-10 aa-30/);
  assert.deepEqual(activeFilters(small, startView()), []);
  assert.deepEqual(activeFilters(small, startView(true)), []);
});

test("a certification has to fit every group, with one value of each", () => {
  assert.equal(certs("area=data"), "bb-1 bb-9");
  assert.equal(certs("area=cloud,data&type=job"), "aa-2 aa-10 bb-1 bb-9");
  assert.equal(certs("type=job&status=-retired"), "aa-2 aa-10 bb-1");
  assert.equal(certs("status=beta"), "bb-1");
  assert.equal(certs("role=Administrator"), "aa-10 bb-1");
  assert.equal(
    certs("role=Administrator&role=Developer&area=cloud"),
    "aa-2 aa-10",
  );
  assert.equal(certs("about=Storage"), "aa-10");
  assert.equal(certs("words=cloud expert"), "aa-30");
  assert.equal(certs("words=old5"), "aa-2");
  assert.equal(certs("words=storage&role=Developer"), "aa-2");
  assert.equal(certs("area=none"), "");
});

test("a line needs both of its ends, and one way of it that is asked for", () => {
  assert.equal(lines("area=cloud"), "aa-1 aa-10, aa-1 aa-2");
  assert.equal(lines("lines=1"), "aa-1 aa-10");
  assert.equal(lines("lines=2"), "aa-10 bb-1");
  assert.equal(lines("lines=4"), "aa-10 bb-1");
  const back = shownBy(small, fromAddress(small, "lines=4").view).lines[0];
  assert.deepEqual(
    back.ways.map(({ from, to }) => [from, to]),
    [["bb-1", "aa-10"]],
  );
  assert.equal(lines("lines=topic"), "aa-2 bb-1");
  assert.equal(lines("lines=topic&pages=41"), "");
  assert.equal(lines("lines=none"), "");
  assert.equal(certs("lines=none"), certs(""));
});

test("a focus follows the lines that are asked for, before it and after it", () => {
  assert.equal(certs("focus=AA-10"), "aa-1 aa-10 bb-1");
  assert.equal(certs("focus=AA-1"), "aa-1 aa-2 aa-10");
  assert.equal(certs("focus=AA-1&steps=2"), "aa-1 aa-2 aa-10 bb-1");
  // not from AA-2 back to AA-1 and on to its other steps
  assert.equal(certs("focus=AA-2&steps=all"), "aa-1 aa-2");
  assert.equal(certs("focus=AA-30"), "aa-30");
  assert.equal(certs("focus=AA-30&lines=prereq"), "aa-10 aa-30");
  assert.equal(certs("focus=AA-10&area=data"), "aa-10 bb-1");
  assert.equal(certs("focus=BB-9&steps=all&lines=1"), "bb-9");
});

test("a tick by hand wins over the other filters, and leaves nothing behind", () => {
  const { view } = fromAddress(small, "area=data");
  const added = byHand(small, view, "aa-1", true);
  assert.equal(toAddress(small, added), "area=data&add=AA-1");
  assert.ok(shownBy(small, added).ids.has("aa-1"));
  const back = byHand(small, added, "aa-1", false);
  assert.equal(toAddress(small, back), "area=data");
  const hidden = byHand(small, view, "bb-1", false);
  assert.equal(toAddress(small, hidden), "area=data&hide=BB-1");
  assert.equal(certs("area=data&hide=BB-1"), "bb-9");
  assert.equal(certs("only=AA-1,BB-1"), "aa-1 bb-1");
  const focus = byHand(
    small,
    fromAddress(small, "focus=AA-1").view,
    "aa-1",
    false,
  );
  assert.equal(focus.focus, null);
  assert.ok(!shownBy(small, focus).ids.has("aa-1"));
});

test("an address with names the diagram does not know changes nothing else", () => {
  const { view, open, unknown } = fromAddress(
    small,
    "#area=data,mars&focus=ZZ-1&open=old5&role=Pilot&about=%E0%A4%A&steps=9&pages=x&nonsense",
  );
  assert.deepEqual(unknown, ["mars", "Pilot", "%E0%A4%A", "ZZ-1"]);
  assert.equal(toAddress(small, view), "area=data");
  assert.equal(open, "aa-2");
});

test("the search takes an exam code at its word and puts names before texts", () => {
  const found = (text) => find(small, text).map(({ id }) => id);
  assert.deepEqual(found("AA-1"), ["aa-1"]); // and not AA-10
  assert.deepEqual(found("aa10"), ["aa-10"]);
  assert.deepEqual(found("old 5"), ["aa-2"]); // an earlier exam
  assert.deepEqual(found("bb name"), ["bb-1", "bb-9"]); // retired ones last
  assert.deepEqual(found("storage"), ["aa-10", "aa-2"]); // a product, then a text
  assert.deepEqual(found("machin"), ["aa-10"]);
  assert.deepEqual(found("machin developer"), []);
  assert.deepEqual(found(" - "), []);
});

test("the certifications are read area by area, from the first type on", () => {
  assert.deepEqual(small.order, [
    "aa-1",
    "aa-2",
    "aa-10",
    "aa-30",
    "bb-1",
    "bb-9",
  ]);
});

// ── the real diagram, with random filters ─────────────────────────────────────────────
const index = indexModel(today);
/** Numbers that look random and are the same in every run. */
function random(seed) {
  let x = seed;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A view somebody could have clicked together. */
function anyView(next) {
  const pick = (list) => list[Math.floor(next() * list.length)];
  const some = (list, most) =>
    new Set(
      Array.from({ length: Math.floor(next() * (most + 1)) }, () => pick(list)),
    );
  const ids = (group) => index.values[group].map(({ id }) => id);
  let view = startView(next() < 0.3);
  for (const group of ["area", "type", "status", "kind"])
    if (next() < 0.35) view.off[group] = some(ids(group), ids(group).length);
  for (const group of ["role", "topic"])
    if (next() < 0.2) view.any[group] = some(ids(group), 4);
  if (next() < 0.1)
    view.words = pick(["azure", "az104", "copilot data", "100% & more", "x=y"]);
  if (next() < 0.2)
    view.pages = PAGES.least + Math.floor(next() * (PAGES.most - PAGES.least));
  if (next() < 0.25)
    view.focus = {
      id: pick(index.nodes).id,
      steps: pick([1, 2, 3, Infinity]),
    };
  if (next() < 0.3)
    for (let i = Math.floor(next() * 60); i > 0; i--)
      view = byHand(index, view, pick(index.nodes).id, next() < 0.4);
  return view;
}
const views = (() => {
  const next = random(20261223);
  return Array.from({ length: 400 }, () => anyView(next));
})();

test("an address brings back exactly the view it was made from", () => {
  for (const [i, view] of views.entries()) {
    const open = index.nodes[i % index.nodes.length].id;
    const address = toAddress(index, view, open);
    const back = fromAddress(index, `#${address}`);
    assert.deepEqual(back.unknown, [], address);
    assert.equal(back.open, open, address);
    assert.equal(toAddress(index, back.view, open), address);
    const [a, b] = [view, back.view].map((v) => shownBy(index, v));
    assert.deepEqual([...b.ids].sort(), [...a.ids].sort(), address);
    assert.deepEqual(b.lines, a.lines, address);
    assert.deepEqual(
      activeFilters(index, back.view),
      activeFilters(index, view),
      address,
    );
  }
});

test("every filter in use has a chip, and taking all of them off brings everything back", () => {
  for (const view of views) {
    const address = toAddress(index, view);
    let left = view;
    for (const { key, text } of activeFilters(index, view)) {
      assert.ok(text && !/undefined|null|NaN/.test(text), text);
      left = without(left, key);
    }
    // the share of pages has no chip while no line of shared content is asked for
    left = without(left, "pages");
    assert.deepEqual(activeFilters(index, left), [], address);
    assert.equal(
      toAddress(index, left),
      toAddress(index, startView(view.full)),
      address,
    );
  }
});

test("the number behind a value is what the diagram shows of it", () => {
  for (const view of views.slice(0, 120)) {
    const counts = countsOf(index, view);
    const { ids, lines: drawn } = shownBy(index, view);
    for (const { id } of index.values.area) {
      if (view.off.area.has(id)) continue;
      const here = index.nodes.filter((n) => n.area === id && ids.has(n.id));
      assert.equal(counts.area.get(id), here.length, toAddress(index, view));
    }
    for (const { id } of index.values.kind) {
      if (view.off.kind.has(id)) continue;
      const here = drawn.filter(({ ways }) =>
        ways.some(({ kind }) => kind === id),
      );
      assert.equal(counts.kind.get(id), here.length, toAddress(index, view));
    }
  }
});

test("tiles never overlap, and stand in the column of their area and the row of their type", () => {
  const next = random(7);
  for (const view of [startView(), startView(true), ...views]) {
    const { ids } = shownBy(index, view);
    const heights = new Map(
      index.nodes.map(({ id }) => [id, 90 + Math.floor(next() * 700)]),
    );
    const room = { w: 300 + next() * 2200, h: 300 + next() * 1200 };
    const placed = placeTiles(index, ids, (id) => heights.get(id), room);
    assert.deepEqual([...placed.tiles.keys()].sort(), [...ids].sort());
    const tiles = [...placed.tiles].map(([id, tile]) => ({
      ...tile,
      node: index.nodes.find((n) => n.id === id),
    }));
    for (const { node: n, ...tile } of tiles) {
      const area = placed.areas.find(({ id }) => id === n.area);
      const type = placed.types.find(({ id }) => id === n.type);
      assert.ok(tile.w === TILE_WIDTH && tile.h >= heights.get(n.id), n.id);
      assert.ok(tile.x >= area.x && tile.x + tile.w <= area.x + area.width);
      assert.ok(tile.y >= type.y && tile.y + tile.h <= type.y + type.height);
      assert.ok(
        tile.x + tile.w <= placed.width && tile.y + tile.h <= placed.height,
      );
    }
    for (const [i, a] of tiles.entries())
      for (const b of tiles.slice(i + 1))
        assert.ok(
          a.x + a.w <= b.x ||
            b.x + b.w <= a.x ||
            a.y + a.h <= b.y ||
            b.y + b.h <= a.y,
          `${a.node.id} and ${b.node.id} overlap: ${toAddress(index, view)}`,
        );
  }
});

test("every line runs from the edge of one tile to the edge of the other", () => {
  for (const view of [startView(), startView(true), ...views]) {
    const { ids, lines } = shownBy(index, view);
    const { tiles } = placeTiles(index, ids, () => 200, { w: 1400, h: 800 });
    const routes = routeLines(lines, tiles);
    assert.deepEqual(
      routes.map(({ line }) => line.i),
      lines.map(({ i }) => i),
    );
    const starts = new Set();
    for (const { way, d } of routes) {
      const points = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(
        ([, x, y]) => ({ x: +x, y: +y }),
      );
      assert.equal(points.length, 4, d);
      [
        [way.from, points[0]],
        [way.to, points[3]],
      ].forEach(([id, { x, y }], end) => {
        const tile = tiles.get(id);
        assert.ok(x > tile.x && x < tile.x + tile.w, `${id} ${d}`);
        assert.ok(y === tile.y || y === tile.y + tile.h, `${id} ${d}`);
        const place = `${id} ${x} ${y}`;
        assert.ok(!starts.has(place), `two lines meet ${place}, end ${end}`);
        starts.add(place);
      });
    }
  }
});

test("the picture of a shared link is the diagram as it opens", () => {
  const svg = socialSvg(today);
  const { ids, lines } = shownBy(indexModel(today), startView());
  assert.match(svg, /^<svg [^>]*width="1200" height="630"/);
  assert.equal(svg.match(/<rect [^>]*rx="4"/g).length, ids.size);
  assert.equal(svg.match(/<path /g).length, lines.length);
  assert.ok(svg.includes(`${ids.size} certifications · ${lines.length} lines`));
  assert.doesNotMatch(svg, /undefined|NaN|null/);
  for (const colour of new Set(svg.match(/#[0-9a-f]{6}/g)))
    assert.ok(template.includes(colour), `the page has no ${colour}`);
  // Nothing is cut off, and every exam code fits its tile.
  const number = (tag, name) => +tag.match(` ${name}="([^"]+)"`)[1];
  for (const [tile, text, words] of svg.matchAll(
    /<rect [^>]*rx="4"[^>]*><text ([^>]*)>([^<]*)/g,
  )) {
    const at = number(tile, "x");
    const width = number(tile, "width");
    assert.ok(at >= 0 && at + width <= 1200 && number(tile, "y") >= 0, words);
    assert.ok(number(tile, "y") + number(tile, "height") <= 600, words);
    assert.ok(number(` ${text}`, "font-size") >= 8, `${words} is too small`);
    assert.ok(
      words.length * number(` ${text}`, "font-size") * 0.56 <= width,
      `${words} is wider than its tile`,
    );
  }
});

test("the filters know every status an exam of the diagram can have", () => {
  for (const key of Object.keys(examStatusNames)) {
    const status = key.replace("_", " ");
    // an exam Microsoft is only considering has no certification, so it is never on the diagram (nor explained)
    if (status === "POTENTIAL") {
      for (const node of today.nodes)
        for (const code of node.exams)
          assert.notEqual(today.exams[code]?.status?.text, status, code);
      continue;
    }
    const [shown] = statusesOf(
      { exams: ["AA-1"] },
      { "AA-1": { status: { text: status } } },
    );
    assert.equal(shown, status === "GA" ? "AVAILABLE" : status);
    assert.ok(STATUSES.includes(shown), `${status} is missing in view.mjs`);
  }
});

// ── what there is to read ─────────────────────────────────────────────────────────────
const wordsOf = (text) =>
  text
    .replace(/[^\p{L}\p{N}%]+/gu, " ")
    .trim()
    .split(" ");

test("a long description is laid out as its parts say", () => {
  const { about, audience, intro, parts, more } = readable(
    "AA-1 is about machines (and what e.g. runs on them. All of it). It is new. " +
      "The audience is people. They work. It has two parts, 9 skills in all. " +
      "Running them (30-35%, 5 skills): starting (keys, plugs (EU and US)), " +
      "stopping (buttons) and moving (wheels). " +
      "Looking after them (65-70%): oil, dust and rust. Then nothing. " +
      "It is dated May 1, 2026.",
  );
  assert.deepEqual(about, [
    "AA-1 is about machines (and what e.g. runs on them. All of it). It is new.",
  ]);
  assert.deepEqual(audience, ["The audience is people. They work."]);
  assert.equal(intro, "It has two parts, 9 skills in all.");
  assert.deepEqual(
    parts.map(({ name, weight, note }) => [name, weight, note]),
    [
      ["Running them", "30-35%", "5 skills"],
      ["Looking after them", "65-70%", ""],
    ],
  );
  assert.deepEqual(parts[0].groups, [
    { name: "starting", detail: "keys, plugs (EU and US)" },
    { name: "stopping", detail: "buttons" },
    { name: "moving", detail: "wheels" },
  ]);
  assert.equal(parts[1].groups, null);
  assert.equal(parts[1].text, "oil, dust and rust.");
  assert.deepEqual(more, ["Then nothing. It is dated May 1, 2026."]);
});

test("a part of an outline without weights has only its number of skills", () => {
  const { intro, parts, more } = readable(
    "AA-1 is new (12 skills). The outline lists two parts. " +
      "Running them (5 skills, the most of any part): starting (keys) and moving (wheels). " +
      "Looking after them (1 skill): oil. It has no weights.",
  );
  assert.equal(intro, "The outline lists two parts.");
  assert.deepEqual(
    parts.map(({ name, weight, note }) => [name, weight, note]),
    [
      ["Running them", "", "5 skills, the most of any part"],
      ["Looking after them", "", "1 skill"],
    ],
  );
  assert.equal(parts[0].groups.length, 2);
  assert.deepEqual(more, ["It has no weights."]);
});

test("a list never makes one name of several topics", () => {
  const [{ groups }] = readable(
    "Doing it (10-15%): a, b and c (d), e (f), g (h) for i (j) and k (l).",
  ).parts;
  assert.deepEqual(groups, [
    { name: "", detail: "a, b and c (d)" },
    { name: "e", detail: "f" },
    { name: "", detail: "g (h) for i (j)" },
    { name: "k", detail: "l" },
  ]);
});

test("the audience has its own part wherever the text names it", () => {
  const { audience, more } = readable(
    "AA-1 is new. It has one part. Doing it (100%): all of it. " +
      "The audience profile is people. It is dated May 1, 2026.",
  );
  assert.deepEqual(audience, ["The audience profile is people."]);
  assert.deepEqual(more, ["It is dated May 1, 2026."]);
});

test("no long description loses a word on the page", () => {
  const texts = today.nodes.filter(({ description }) => description);
  assert.ok(texts.length > 50);
  for (const { id, description } of texts) {
    const read = readable(description);
    const part = ({ name, weight, note, text, groups }) => [
      name,
      weight,
      note,
      ...(groups
        ? groups.flatMap((group) => [group.name, group.detail])
        : [text]),
    ];
    const shown = wordsOf(
      [
        ...read.about,
        ...read.audience,
        read.intro,
        ...read.parts.flatMap(part),
        ...read.more,
      ].join(" "),
    );
    // the "and" between two items of a list is what the list takes the place of
    const left = new Map();
    for (const word of wordsOf(description))
      left.set(word, (left.get(word) ?? 0) + 1);
    for (const word of shown) left.set(word, (left.get(word) ?? 0) - 1);
    const lost = [...left].filter(([word, n]) => n && !/^and$/.test(word));
    assert.deepEqual(lost, [], id);
    assert.ok((left.get("and") ?? 0) >= 0, id);
  }
});

test("every line joins two tiles, and every step says why it is there", () => {
  const known = new Set(today.nodes.map(({ id }) => id));
  for (const edge of today.edges) {
    assert.ok(known.has(edge.from) && known.has(edge.to), edge.from);
    if (edge.level) assert.ok(edge.context?.trim(), `${edge.from} ${edge.to}`);
  }
});

test("an older guide that Microsoft's page showed by mistake is not the guide of an exam", () => {
  const version = (n, asOf, firstSeen, ...tasks) => ({
    n,
    asOf,
    firstSeen,
    lines: ["## Skills measured", "### Do things (100%)", ...tasks],
  });
  const old = version(1, "2025-01-01", "2025-01-01", "- Paint a wall");
  const current = version(2, "2026-01-01", "2026-01-01", "- Build a house");
  const announced = version(3, "2026-12-01", "2026-10-01", "- Build a town");
  const back = { ...old, n: 4, firstSeen: "2026-11-01" };
  assert.equal(newestGuide({ versions: [old, current] }), current);
  assert.equal(
    newestGuide({ versions: [old, current, announced, back] }),
    announced,
  );

  let shown = 0;
  for (const [code, { guide }] of Object.entries(today.exams)) {
    if (!guide) continue;
    const history = JSON.parse(
      read(`src/data_files/study-guide-history/${code}.json`),
    );
    const mistakes = detours(history.versions);
    shown += mistakes.size;
    assert.equal(guide.asOf, newestGuide(history).asOf, code);
    assert.deepEqual(
      guide.versions.map(({ mistake }) => mistake === true),
      history.versions.map((_, i) => mistakes.has(i)),
      code,
    );
  }
  assert.ok(shown > 0, "the history of autumn 2026 has such guides");
});

test("a link from a monitor's data has the hub's code and does not lead to a page that is gone", () => {
  const track = "WT.mc_id=studentamb_165290";
  for (const [from, to] of [
    [
      "https://www.measureup.com/a.html",
      "https://www.measureup.com/a.html#u44",
    ],
    [
      "/training/courses/x",
      `https://learn.microsoft.com/training/courses/x?${track}`,
    ],
    [
      "https://learn.microsoft.com/x?a=b#c",
      `https://learn.microsoft.com/x?a=b&${track}#c`,
    ],
    ["https://aka.ms/x", "https://aka.ms/x"],
  ]) {
    assert.equal(hubLink(from), to);
    assert.equal(hubLink(to), to, "once is enough");
  }

  const { courses } = JSON.parse(read("src/data_files/learn-courses.json"));
  const gone = new Set(
    courses.filter((c) => c.state === "removed").map((c) => c.number),
  );
  assert.ok(gone.size > 0, "Learn has removed courses before");
  let links = 0;
  for (const [code, exam] of Object.entries(today.exams)) {
    const { announcements, beta, learnCourse, measureUp } = exam;
    for (const url of [
      ...measureUp.map((product) => product.url),
      ...(learnCourse ? [learnCourse.url] : []),
      ...announcements,
    ]) {
      assert.equal(url, hubLink(url), code);
      links++;
    }
    if (learnCourse)
      assert.ok(!gone.has(learnCourse.number), `${code}: no such course`);
    // the hub's own link is checked by hand, and the page has it already
    if (beta?.announcement?.startsWith("https:"))
      assert.deepEqual(announcements, [], code);
  }
  assert.ok(links > 100, `${links}`);
});

test("an exam has the level, the exam time and the validity that its page on the hub shows", () => {
  const { certifications } = JSON.parse(
    read("src/data_files/learn-exams.json"),
  );
  let timed = 0;
  for (const [code, { facts }] of Object.entries(today.exams)) {
    const page = examFacts(code, certifications).map(
      ({ label, values }) => `${label}: ${values[0].text}`,
    );
    // the page has the certification in front of them, which the diagram shows as the tile
    assert.deepEqual(facts, page.slice(1), code);
    if (facts.some((fact) => fact.startsWith("Exam time: "))) timed++;
  }
  assert.ok(timed > 30, `${timed}`);
  assert.match(template, /e\.facts/);
});

test("the page takes every rule that it uses", () => {
  const taken = template
    .match(/const \{([^}]*)\} = VIEW;/)[1]
    .split(",")
    .map((name) => name.trim());
  for (const name of Object.keys(rules))
    if (new RegExp(`(?<![.\\w])${name}\\(`).test(template))
      assert.ok(taken.includes(name), `${name} is used, but not taken`);
  for (const name of taken) assert.ok(name in rules, `${name} is no rule`);
});

test("no Expert certification is said to need nothing", () => {
  assert.match(withoutPrerequisites({ row: "associate" }), /^None\. You can/);
  assert.equal(
    withoutPrerequisites({ row: "associate", retired: true }),
    "None.",
  );
  assert.equal(withoutPrerequisites({ row: "expert", retired: true }), "");
  // One that can still be earned has its prerequisites recorded.
  const silent = today.nodes.filter(
    (node) => node.row === "expert" && !node.retired && !node.prereqList.length,
  );
  assert.deepEqual(
    silent.map(({ name }) => name),
    [],
  );
});

// ── the page of the site ──────────────────────────────────────────────────────────────
test("the page of the site is the diagram, with links that stay on the site", () => {
  const { head, body } = sitePage(today);
  for (const [, code] of (head + body).matchAll(
    /<script>([\s\S]*?)<\/script>/g,
  ))
    new Script(code);
  assert.match(head, /<style>/);
  assert.doesNotMatch(head + body, /<\/?(?:html|head|body)[ >]/);
  // what is written by hand, without the data and the scripts
  const written = body.replace(/<script>[\s\S]*?<\/script>/g, "");
  const routes = new Set(
    JSON.parse(read("src/data_files/public-routes.json")).paths,
  );
  const links = [...written.matchAll(/<a [^>]*href="([^"]*)"[^>]*>/g)];
  const hrefs = links.map(([, href]) => href);
  for (const route of [
    "",
    "certs/guide/roadmap/",
    "certs/guide/certification-poster/",
  ])
    assert.ok(hrefs.includes(`/${route}`), `no link to /${route}`);
  for (const [tag, href] of links) {
    assert.doesNotMatch(href, /msfthub\.com/, tag);
    if (!href.startsWith("/")) continue;
    assert.doesNotMatch(tag, /target=/, tag);
    assert.ok(routes.has(href), `${href} is no page of the site`);
  }
  // the title is there for a screen reader, also on a phone, where nobody sees it
  assert.match(written, /<h1>Mega Diagram<\/h1>/);
  assert.doesNotMatch(head, /\bh1\b[^{}]*\{[^}]*(?:display: ?none|visibility)/);
  // the site's search knows the page by its name and its description
  assert.match(
    read("src/pages/certs/mega-diagram.astro"),
    /<p data-pagefind-body hidden>\{description\}<\/p>/,
  );
  // and the copy that also works from the disk has the whole address
  assert.match(page, /href="https:\/\/msfthub\.com\/certs\/guide\/roadmap\/"/);
});

test("the details of every certification of the poster lead to it on the diagram", async () => {
  assert.match(
    read("src/components/CertificationPoster.astro"),
    /href=\{`\/certs\/mega-diagram\/#open=\$\{cert\.slug\}`\}/,
  );
  const index = indexModel(today);
  const { certifications } = await loadCertPoster();
  assert.ok(certifications.length > 60);
  for (const { slug } of certifications) {
    const { open, unknown } = fromAddress(index, `#open=${slug}`);
    assert.deepEqual([open, unknown], [slug, []]);
  }
});

// ── the two windows: the help and the message at the start ───────────────────────────
const all = (text, pattern) => [...text.matchAll(pattern)].map(([, x]) => x);

test("the help is one short window that names every filter as the page does", () => {
  assert.match(help, /<h2 id="helpTitle">[^<]+<\/h2>/);
  const words = help.replace(/<[^>]+>/g, " ").match(/[\w'’-]+/g).length;
  assert.ok(words <= 140, `${words} words: the help is meant to be brief`);

  const explained = all(help, /<dt>(.*?)<\/dt>/g).flatMap((t) => t.split(", "));
  const filters = [
    ...all(template, /<span class="f-title">([^<$]+)<\/span>/g),
    ...all(template, /\btitle: "([^"]+)"/g),
    ...all(template, /\btoggle\([^{]*\{ name: "([^"]+)"/g),
  ];
  assert.ok(filters.length > 8, "the filters are written in another way now");
  assert.deepEqual(explained.sort(), filters.sort());

  const buttons = all(template, /<button[^>]*>([\w ]+?) ?</g);
  for (const name of all(help, /<b>(.*?)<\/b>/g))
    assert.ok(buttons.includes(name), `there is no button ${name}`);
});

test("the message at the start has a title and a text", () => {
  const message = read("tools/mega-diagram/welcome.html");
  const title = message.match(/<h2 id="welcomeTitle">(.*?)<\/h2>/)?.[1];
  assert.ok(title?.trim(), "the window has no title");
  assert.ok(
    message
      .replace(/<h2[\s\S]*?<\/h2>/, "")
      .replace(/<[^>]+>/g, "")
      .trim(),
    "the window has no text",
  );
});
