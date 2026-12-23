// Tests of the mega diagram (tools/mega-diagram): the committed page is built by hand
// (node tools/mega-diagram/build.mjs), so it must not fall behind its parts or the
// relationships it draws. Statuses and dates in it are as old as the last build. The rules
// of its filters, its address and its layout (view.mjs) are tried on a small made-up
// diagram and, with random filters, on the real one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { examStatusNames } from "../../src/data_files/exam-status.mjs";
import { assemblePage } from "../../tools/mega-diagram/page.mjs";
import {
  activeFilters,
  byHand,
  countsOf,
  fromAddress,
  indexModel,
  LINE_KINDS,
  PAGES,
  placeTiles,
  quickViews,
  searchRank,
  shownBy,
  startView,
  STATUSES,
  statusesOf,
  TILE_WIDTH,
  toAddress,
  without,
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
// Two areas, three types. AA-1 leads to AA-10 (level 1) and to AA-2 (level 3, for one
// interest), AA-10 and BB-1 lead to each other (level 2 one way, 4 the other), AA-10 is
// required for AA-30, BB-9 is retired and BB-1 replaces it, and two courses share pages.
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
      badges: [{ kind: "change", text: "changes" }],
    }),
    node("aa-2", "cloud", "job", {
      roles: ["Developer"],
      earlierExams: ["OLD-5"],
    }),
    node("aa-1", "cloud", "basics"),
    node("bb-1", "data", "job", {
      roles: ["Developer", "Administrator"],
      partner: [{ designation: "Data and AI", required: true }],
    }),
    node("bb-9", "data", "job", { retired: true }),
  ],
  edges: [
    { from: "aa-1", to: "aa-10", type: "next", level: 1 },
    {
      from: "aa-1",
      to: "aa-2",
      type: "later",
      level: 3,
      interestFwd: "coding",
      unreviewed: true,
    },
    {
      from: "aa-10",
      to: "bb-1",
      type: "next",
      level: 2,
      reverseLevel: 4,
      mutual: true,
      interestFwd: "data",
      interestBack: "networks",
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
  assert.equal(certs("partner=Data and AI"), "bb-1");
  assert.equal(certs("changes"), "aa-10");
  assert.equal(certs("words=cloud aa1"), "aa-1 aa-10");
  assert.equal(certs("words=old5"), "aa-2");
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
  assert.equal(lines("interest=coding"), "aa-1 aa-2");
  assert.equal(lines("interest=networks"), "aa-10 bb-1");
  assert.equal(lines("unreviewed"), "aa-1 aa-2");
  assert.equal(certs("interest=coding&linked"), "aa-1 aa-2");
  assert.equal(certs("lines=prereq&linked"), "aa-10 aa-30");
});

test("a focus follows the lines that are asked for, one way or both", () => {
  assert.equal(certs("focus=AA-10"), "aa-1 aa-10 bb-1");
  assert.equal(certs("focus=AA-10&way=after"), "aa-10 bb-1");
  assert.equal(certs("focus=AA-10&way=before"), "aa-1 aa-10 bb-1");
  assert.equal(certs("focus=AA-1&way=after"), "aa-1 aa-2 aa-10");
  assert.equal(certs("focus=AA-1&way=after&steps=2"), "aa-1 aa-2 aa-10 bb-1");
  assert.equal(certs("focus=AA-30"), "aa-30");
  assert.equal(certs("focus=AA-30&lines=prereq"), "aa-10 aa-30");
  assert.equal(certs("focus=AA-10&area=data"), "aa-10 bb-1");
  assert.equal(certs("focus=BB-9&steps=all&way=after&lines=1"), "bb-9");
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

test("the search puts the exam code first, then the name, and retired ones last", () => {
  const rank = (id, text) =>
    searchRank(
      small.nodes.find((item) => item.id === id),
      text,
    );
  assert.ok(rank("aa-1", "aa1") < rank("aa-10", "aa1"));
  assert.ok(rank("aa-10", "aa-10 name") < rank("aa-10", "storage"));
  assert.ok(rank("bb-1", "name") < rank("bb-9", "name"));
});

// ── the real diagram, with random filters ─────────────────────────────────────────────
const index = indexModel(model);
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
  for (const group of ["role", "topic", "partner", "interest"])
    if (next() < 0.15) view.any[group] = some(ids(group), 4);
  for (const key of ["changes", "linked", "unreviewed"])
    view[key] = next() < 0.12;
  if (next() < 0.1)
    view.words = pick(["azure", "az104", "copilot data", "100% & more", "x=y"]);
  if (next() < 0.2)
    view.pages = PAGES.least + Math.floor(next() * (PAGES.most - PAGES.least));
  if (next() < 0.25)
    view.focus = {
      id: pick(index.nodes).id,
      way: pick(["both", "after", "before"]),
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

test("every quick view shows something, and the first one is the whole diagram", () => {
  for (const full of [false, true]) {
    const all = quickViews(index, full);
    assert.equal(toAddress(index, all[0].view), full ? "full" : "");
    assert.equal(new Set(all.map(({ name }) => name)).size, all.length);
    for (const { name, view } of all) {
      const { ids, lines: drawn } = shownBy(index, view);
      assert.ok(ids.size && drawn.length, `${name} shows nothing`);
    }
  }
});

test("the filters know every status an exam page can have", () => {
  for (const key of Object.keys(examStatusNames)) {
    const status = key.replace("_", " ");
    const [shown] = statusesOf(
      { exams: ["AA-1"] },
      { "AA-1": { status: { text: status } } },
    );
    assert.equal(shown, status === "GA" ? "AVAILABLE" : status);
    assert.ok(STATUSES.includes(shown), `${status} is missing in view.mjs`);
  }
});

// ── the help and the message at the start ─────────────────────────────────────────────
const all = (text, pattern) => [...text.matchAll(pattern)].map(([, x]) => x);

test("the help explains every filter, line, level, status and badge", () => {
  const part = help.match(/<section id="help-filters">[\s\S]*?<\/section>/)[0];
  const explained = all(part, /<dt>(.*?)<\/dt>/g).flatMap((t) => t.split(", "));
  const filters = [
    ...all(template, /<span class="f-title">([^<$]+)<\/span>/g),
    ...all(template, /\btitle: "([^"]+)"/g),
    ...all(template, /\btoggle\([^{]*\{ name: "([^"]+)"/g),
  ];
  assert.ok(filters.length > 10, "the filters are written in another way now");
  assert.deepEqual(explained.sort(), filters.sort());

  const levels = all(help, /data-level="(\d)"/g);
  const kinds = all(help, /data-line="(\w+)"/g);
  assert.deepEqual(levels, Object.keys(model.levels));
  for (const kind of LINE_KINDS)
    assert.ok([...levels, ...kinds].includes(kind), `line ${kind}`);
  assert.deepEqual(all(help, /data-status="([\w ]+)"/g), STATUSES);

  const badges = new Set([
    ...model.nodes.flatMap((n) => (n.badges ?? []).map(({ kind }) => kind)),
    ...model.nodes.filter((n) => n.core).map(() => "core"),
    ...model.nodes.filter((n) => n.cross).map(() => "cross"),
  ]);
  const shown = all(help, /class="c-pill (\w+)"/g);
  for (const badge of badges) assert.ok(shown.includes(badge), badge);
});

test("the help's list of contents, examples and samples all lead somewhere", () => {
  const parts = [
    ...help.matchAll(/<section id="help-(\w+)">\s*<h3>(.*?)<\/h3>/g),
  ].map(([, id, title]) => [id, title]);
  const links = (text) =>
    [...text.matchAll(/<a href="#help=(\w+)">(.*?)<\/a>/g)].map(
      ([, id, title]) => [id, title],
    );
  assert.deepEqual(links(help.match(/<nav[\s\S]*?<\/nav>/)[0]), parts);
  for (const [id] of links(help))
    assert.ok(
      parts.some(([part]) => part === id),
      `#help=${id}`,
    );

  const examples = [
    ...all(help, /data-try="([^"]+)"/g),
    ...all(help, /<code>#([^<]+)<\/code>/g),
  ].map((text) => text.replace(/&amp;/g, "&"));
  assert.ok(examples.length > 2);
  for (const address of examples) {
    const { view, open, unknown } = fromAddress(index, address);
    assert.deepEqual(unknown, [], address);
    assert.equal(toAddress(index, view, open), address);
    assert.ok(shownBy(index, view).ids.size > 1, `${address} shows nothing`);
  }
  const quick = quickViews(index).map(({ id }) => id);
  for (const id of all(help, /data-view="(\w+)"/g))
    assert.ok(quick.includes(id), `there is no quick view ${id}`);

  const script = template.slice(template.indexOf("function fillHelp"));
  for (const name of new Set(all(help, /data-fill="(\w+)"/g)))
    assert.match(script, new RegExp(`^ {4}${name}: `, "m"), `fill ${name}`);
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
