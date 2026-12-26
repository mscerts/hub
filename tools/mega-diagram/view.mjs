// What the mega diagram shows: the certifications and lines a set of filters leaves, the filters in words and in
// the address, and where the tiles go. The page takes this module's own text (page.mjs), so it imports nothing and
// touches neither the page nor the browser.

/** The kinds of line: the five levels of a recommended step, then the lines that are no recommendation. */
export const LINE_KINDS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "replace",
  "prereq",
  "topic",
];
/** The statuses in the order of the filter: every one an exam page can have, and AVAILABLE for an exam without one. */
export const STATUSES = [
  "AVAILABLE",
  "NEW",
  "BETA",
  "UPCOMING",
  "AT RISK",
  "RETIRING",
  "RETIRED",
];
/** How many Learn pages two courses must share for a line: what can be asked for, and what the page starts with. */
export const PAGES = { least: 6, most: 150 };
const START_PAGES = 30;

// The filters only choose what is on the diagram; what there is to know about a certification is in its details.
// There are two sorts. In a ticked group every value is ticked at the start and taking a tick away hides it. In a
// chosen group nothing is chosen at the start, which means that any value will do.
const TICKED = ["area", "type", "status", "kind"];
const CHOSEN = ["role", "topic"];

const natural = (a, b) =>
  String(a).localeCompare(String(b), "en", { numeric: true });
const slug = (text) => String(text).toLowerCase().replace(/\s+/g, "-");
const unique = (list) => [...new Set(list)];

/** What stands out about a certification's exams, its own retirement first; one without any is available. */
export function statusesOf(node, exams) {
  const list = node.retired ? ["RETIRED"] : [];
  for (const code of node.exams) {
    const status = exams[code]?.status?.text;
    if (status && status !== "GA") list.push(status);
  }
  if (node.beta) list.push("BETA");
  return list.length ? unique(list) : ["AVAILABLE"];
}

/**
 * What the details say about the prerequisites of a certification that has none recorded. Nothing for an Expert: every
 * one needs another certification, and the record of what it needed goes once it is retired.
 */
export function withoutPrerequisites(node) {
  if (node.row === "expert") return "";
  return node.retired
    ? "None."
    : "None. You can take it without holding another certification.";
}

const plainText = (text) =>
  ` ${String(text ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()}`;

/**
 * The model as the filters read it: the tiles by exam code, the lines with each way they can be read, every value of
 * the filters, and the order in which the certifications are read: area by area, from Fundamentals on.
 */
export function indexModel(model) {
  const nameIn = (list, id) => list.find((item) => item.id === id)?.name ?? id;
  const nodes = model.nodes
    .map((node) => {
      const codes = [...node.exams, ...node.earlierExams];
      const topics = unique([
        ...(node.products ?? []),
        ...(node.productPills?.products ?? []).map((item) => item.name),
        ...(node.productPills?.technologies ?? []).map((item) => item.name),
      ]);
      const area = nameIn(model.columns, node.col);
      const type = nameIn(model.rows, node.row);
      return {
        id: node.id,
        name: node.name,
        exams: node.exams,
        codes,
        retired: !!node.retired,
        area: node.col,
        type: node.row,
        status: statusesOf(node, model.exams),
        role: node.roles ?? [],
        topic: topics,
        words: plainText(
          [
            node.title,
            node.name,
            ...codes,
            ...codes.map((code) => code.replace("-", "")),
            ...(node.roles ?? []),
            ...topics,
            area,
            type,
          ].join(" "),
        ),
        text: plainText([node.about, node.description].join(" ")),
      };
    })
    .sort((a, b) => natural(a.exams[0] ?? a.name, b.exams[0] ?? b.name));
  const lines = model.edges.map((edge, i) => {
    const { from, to } = edge;
    const ways = [
      { from, to, kind: edge.level ? String(edge.level) : edge.type },
    ];
    if (edge.mutual)
      ways.push({
        from: to,
        to: from,
        kind: String(edge.reverseLevel ?? edge.level),
      });
    // two courses that share pages: neither comes first
    if (edge.type === "topic") ways.push({ ...ways[0], from: to, to: from });
    return { i, from, to, ways, pages: edge.weight ?? 0 };
  });
  const counted = (lists) => {
    const total = new Map();
    for (const list of lists)
      for (const value of unique(list).filter(Boolean))
        total.set(value, (total.get(value) ?? 0) + 1);
    return [...total]
      .sort((a, b) => b[1] - a[1] || natural(a[0], b[0]))
      .map(([id]) => ({ id, name: id }));
  };
  const statusName = (id) =>
    id === "AVAILABLE"
      ? "Available"
      : (model.statusNames?.[id.replace(" ", "_")] ?? id);
  const used = new Set(nodes.flatMap((node) => node.status));
  const values = {
    area: model.columns.map(({ id, name }) => ({ id, name })),
    type: model.rows.map(({ id, name }) => ({ id, name })),
    status: STATUSES.filter((id) => used.has(id)).map((id) => ({
      id,
      name: statusName(id),
    })),
    kind: LINE_KINDS.map((id) => ({
      id,
      name:
        model.levels?.[id]?.name ??
        {
          replace: "Replacement",
          prereq: "Prerequisite certification",
          topic: "Shared Learn content",
        }[id] ??
        `Level ${id}`,
    })),
    role: counted(nodes.map((node) => node.role)),
    topic: counted(nodes.map((node) => node.topic)),
  };
  const place = (group, node) =>
    values[group].findIndex(({ id }) => id === node[group]);
  const order = [...nodes]
    .sort(
      (a, b) =>
        place("area", a) - place("area", b) ||
        place("type", a) - place("type", b),
    )
    .map(({ id }) => id);
  return { nodes, lines, values, order };
}

const startKindsOff = (full) => new Set(full ? ["topic"] : ["prereq", "topic"]);

/** The diagram as it opens: no filter. Full mode also starts with the prerequisite lines. */
export function startView(full = false) {
  return {
    off: {
      area: new Set(),
      type: new Set(),
      status: new Set(),
      kind: startKindsOff(full),
    },
    any: { role: new Set(), topic: new Set() },
    words: "",
    add: new Set(), // certifications put on the diagram by hand, whatever the filters say
    hide: new Set(), // and the ones taken off it by hand
    focus: null, // { id, steps: 1, 2, 3 or Infinity }
    pages: START_PAGES,
    full,
  };
}

const wordsIn = (text) => plainText(text).split(" ").filter(Boolean);
const compact = (code) => code.replace(/[-\s]/g, "").toLowerCase();

/**
 * The certifications a search finds, the best match first. An exam code finds what it stands for and nothing else.
 * Other words, or the beginnings of them, are looked for in the names, then in the exams, areas, job roles, products
 * and technologies, and last in the texts. Retired certifications come after the others.
 */
export function find(index, text) {
  const words = wordsIn(text);
  if (!words.length) return [];
  const code = compact(text);
  const named = index.nodes.filter((node) =>
    node.codes.some((item) => compact(item) === code),
  );
  if (named.length)
    return named.sort((a, b) => Number(a.retired) - Number(b.retired));
  const has = (where) => words.every((word) => where.includes(` ${word}`));
  const rank = (node) =>
    (has(plainText(node.name)) ? 0 : has(node.words) ? 1 : 2) +
    (node.retired ? 0.5 : 0);
  return index.nodes
    .filter((node) => has(node.words + node.text))
    .map((node) => ({ node, rank: rank(node) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ node }) => node);
}

const valuesOf = (node, group) =>
  Array.isArray(node[group]) ? node[group] : [node[group]];

/** A certification with the ones that come after it and the ones that lead to it, within so many steps along the lines. */
function reach(lines, { id, steps }) {
  const found = new Set([id]);
  for (const after of [true, false]) {
    const seen = new Set([id]);
    let last = new Set([id]);
    for (let step = 0; step < steps && last.size; step++) {
      const next = new Set();
      for (const line of lines)
        for (const { from, to } of line.ways) {
          const [here, there] = after ? [from, to] : [to, from];
          if (last.has(here) && !seen.has(there)) next.add(there);
        }
      for (const item of next) {
        seen.add(item);
        found.add(item);
      }
      last = next;
    }
  }
  return found;
}

/**
 * What a view shows: the ids of its certifications, and its lines with only the ways the filters leave. The
 * certification in focus and the ones added by hand are always there.
 */
export function shownBy(index, view) {
  const { off, any } = view;
  const found = wordsIn(view.words).length
    ? new Set(find(index, view.words))
    : null;
  const fits = (node) =>
    ["area", "type", "status"].every((group) =>
      valuesOf(node, group).some((value) => !off[group].has(value)),
    ) &&
    CHOSEN.every(
      (group) =>
        !any[group].size || node[group].some((value) => any[group].has(value)),
    ) &&
    (!found || found.has(node));
  const kept = (id) => view.add.has(id) || view.focus?.id === id;
  const ids = new Set(
    index.nodes
      .filter(
        (node) => kept(node.id) || (!view.hide.has(node.id) && fits(node)),
      )
      .map((node) => node.id),
  );
  const inside = (line) => ids.has(line.from) && ids.has(line.to);
  let lines = [];
  for (const line of index.lines) {
    if (!inside(line)) continue;
    const ways = line.ways.filter(
      (way) =>
        !off.kind.has(way.kind) &&
        (way.kind !== "topic" || line.pages >= view.pages),
    );
    if (ways.length) lines.push({ ...line, ways });
  }
  if (view.focus) {
    const near = reach(lines, view.focus);
    for (const id of [...ids]) if (!near.has(id) && !kept(id)) ids.delete(id);
    lines = lines.filter(inside);
  }
  return { ids, lines };
}

/** The view with one of its filters taken off; the names are the keys of activeFilters. */
export function without(view, key) {
  const start = startView(view.full);
  if (TICKED.includes(key))
    return { ...view, off: { ...view.off, [key]: start.off[key] } };
  if (CHOSEN.includes(key))
    return { ...view, any: { ...view.any, [key]: start.any[key] } };
  if (key === "hand") return { ...view, add: start.add, hide: start.hide };
  return { ...view, [key]: start[key] };
}

/** Whether a value is ticked, or chosen (in a group with nothing chosen every value counts as chosen). */
const isOn = (view, group, value) =>
  TICKED.includes(group)
    ? !view.off[group].has(value)
    : !view.any[group].size || view.any[group].has(value);

/**
 * The view with one certification put on the diagram or taken off it by hand. That is only noted where the other
 * filters say something else, so taking it back leaves nothing behind.
 */
export function byHand(index, view, id, show) {
  const next = { ...view, add: new Set(view.add), hide: new Set(view.hide) };
  next.add.delete(id);
  next.hide.delete(id);
  if (!show && next.focus?.id === id) next.focus = null;
  if (shownBy(index, next).ids.has(id) !== show)
    (show ? next.add : next.hide).add(id);
  return next;
}

/**
 * The number behind every value of the filters: what is shown of it now or, for a value that is not ticked, what the
 * other filters would let through.
 */
export function countsOf(index, view) {
  const now = shownBy(index, view);
  const tally = (result, group) => {
    const total = new Map();
    const add = (values) => {
      for (const value of unique(values))
        total.set(value, (total.get(value) ?? 0) + 1);
    };
    if (group === "kind")
      for (const line of result.lines) add(line.ways.map(({ kind }) => kind));
    else
      for (const node of index.nodes)
        if (result.ids.has(node.id)) add(valuesOf(node, group));
    return total;
  };
  const counts = {};
  for (const group of [...TICKED, ...CHOSEN]) {
    const values = index.values[group];
    const here = tally(now, group);
    const open = values.every(({ id }) => isOn(view, group, id));
    // the same view with nothing of this group taken away
    const lifted = TICKED.includes(group)
      ? { ...view, off: { ...view.off, [group]: new Set() } }
      : without(view, group);
    const there = open ? here : tally(shownBy(index, lifted), group);
    counts[group] = new Map(
      values.map(({ id }) => [
        id,
        (isOn(view, group, id) ? here : there).get(id) ?? 0,
      ]),
    );
  }
  return counts;
}

const listed = (names, last) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`;
const shortened = (names, last) =>
  listed(
    names.length > 3
      ? [...names.slice(0, 2), `${names.length - 2} more`]
      : names,
    last,
  );
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/** What a certification is called in a sentence: its exam codes, or its name when it has several. */
export const shortName = (node) =>
  node.exams.length && node.exams.length < 3
    ? node.exams.join(" and ")
    : node.name;

/** The filters in use, in words, one entry for each that can be taken off on its own (without). */
export function activeFilters(index, view) {
  const out = [];
  const say = (key, text) => out.push({ key, text });
  const ticked = (group) => {
    const all = index.values[group];
    const on = all.filter(({ id }) => !view.off[group].has(id));
    const off = all.filter(({ id }) => view.off[group].has(id));
    const names = (list) => list.map(({ name }) => name);
    if (!on.length) return "none";
    if (on.length <= 3) return listed(names(on), "and");
    if (off.length <= 3) return `all but ${listed(names(off), "and")}`;
    return `${on.length} of ${all.length}`;
  };
  const chosen = (group) => shortened([...view.any[group]], "or");
  if (view.focus) {
    const node = index.nodes.find(({ id }) => id === view.focus.id);
    const { steps } = view.focus;
    const far =
      steps === Infinity
        ? "everything"
        : steps === 1
          ? "1 step"
          : `${steps} steps`;
    say("focus", `Around ${shortName(node)}: ${far}`);
  }
  if (view.off.area.size) say("area", `Area: ${ticked("area")}`);
  if (view.off.type.size) say("type", `Type: ${ticked("type")}`);
  if (view.off.status.size) say("status", `Status: ${ticked("status")}`);
  if (view.any.role.size) say("role", `Job role: ${chosen("role")}`);
  if (view.any.topic.size) say("topic", `About: ${chosen("topic")}`);
  if (view.words.trim()) say("words", `Words: “${view.words.trim()}”`);
  if (view.add.size || view.hide.size)
    say(
      "hand",
      `By hand: ${[
        view.add.size ? `${view.add.size} added` : "",
        view.hide.size ? `${view.hide.size} hidden` : "",
      ]
        .filter(Boolean)
        .join(", ")}`,
    );
  if (!sameSet(view.off.kind, startKindsOff(view.full))) {
    const on = LINE_KINDS.filter((kind) => !view.off.kind.has(kind));
    const levels = on.filter((kind) => /^\d$/.test(kind));
    const parts = [];
    if (levels.length === 5) parts.push("every step");
    else if (levels.length)
      parts.push(
        `${levels.length === 1 ? "level" : "levels"} ${listed(levels, "and")}`,
      );
    if (on.includes("replace")) parts.push("replacements");
    if (on.includes("prereq")) parts.push("prerequisites");
    if (on.includes("topic")) parts.push("shared content");
    say("kind", `Lines: ${parts.join(", ") || "none"}`);
  }
  if (view.pages !== START_PAGES && !view.off.kind.has("topic"))
    say("pages", `Shared content: at least ${view.pages} pages`);
  return out;
}

// ── the address ───────────────────────────────────────────────────────────────────────────────
// A view is the part after the # of the page's address, so a link opens it: #area=azure-ai,security&lines=1,2. A list
// that starts with a minus says what is left out instead, whichever of the two is shorter.

/** The exam code of a certification where it names no other one, otherwise its id. */
const codeFor = (node) => (node.exams.length === 1 ? node.exams[0] : node.id);
const nodeFor = (index, text) => {
  const wanted = String(text).toLowerCase();
  const plain = (code) => code.replace("-", "").toLowerCase();
  const byId = index.nodes.find(({ id }) => id.toLowerCase() === wanted);
  if (byId) return byId;
  const code = plain(wanted);
  return index.nodes
    .filter((node) => node.codes.some((item) => plain(item) === code))
    .sort(
      (a, b) =>
        Number(!a.exams.some((item) => plain(item) === code)) -
          Number(!b.exams.some((item) => plain(item) === code)) ||
        a.exams.length - b.exams.length,
    )[0];
};

const writeTicked = (values, off) => {
  const on = values.filter(({ id }) => !off.has(id));
  const out = values.filter(({ id }) => off.has(id));
  const names = (list) => list.map(({ id }) => slug(id)).join(",");
  if (!on.length) return "none";
  return out.length && out.length < on.length ? `-${names(out)}` : names(on);
};
function readTicked(values, text, unknown) {
  const all = values.map(({ id }) => id);
  if (text === "none") return new Set(all);
  const but = text.startsWith("-");
  const names = (but ? text.slice(1) : text).split(",").filter(Boolean);
  const known = all.filter((id) => names.includes(slug(id)));
  unknown.push(...names.filter((name) => !all.some((id) => slug(id) === name)));
  if (!known.length) return null;
  return new Set(but ? known : all.filter((id) => !known.includes(id)));
}

const TICKED_KEYS = {
  area: "area",
  type: "type",
  status: "status",
  kind: "lines",
};
const CHOSEN_KEYS = { role: "role", topic: "about" };

/** The view as the part of the address after the #, and the certification whose details are open. Empty: no filter. */
export function toAddress(index, view, open = null) {
  const out = [];
  const put = (key, value) =>
    out.push(`${key}=${encodeURIComponent(value).replace(/%2C/g, ",")}`);
  const start = startView(view.full);
  const codes = (ids) =>
    index.nodes
      .filter(({ id }) => ids.has(id))
      .map(codeFor)
      .join(",");
  if (view.full) out.push("full");
  if (view.focus) {
    const { id, steps } = view.focus;
    put("focus", codes(new Set([id])));
    if (steps !== 1) put("steps", steps === Infinity ? "all" : steps);
  }
  for (const [group, key] of Object.entries(TICKED_KEYS))
    if (!sameSet(view.off[group], start.off[group]))
      put(key, writeTicked(index.values[group], view.off[group]));
  if (view.pages !== start.pages) put("pages", view.pages);
  for (const [group, key] of Object.entries(CHOSEN_KEYS))
    for (const value of view.any[group])
      out.push(`${key}=${encodeURIComponent(value)}`);
  if (view.words.trim())
    out.push(`words=${encodeURIComponent(view.words.trim())}`);
  if (view.add.size) put("add", codes(view.add));
  if (view.hide.size) {
    const rest = index.nodes.filter(({ id }) => !view.hide.has(id));
    if (rest.length && rest.length < view.hide.size)
      put("only", codes(new Set(rest.map(({ id }) => id))));
    else put("hide", codes(view.hide));
  }
  if (open) put("open", codes(new Set([open])));
  return out.join("&");
}

/**
 * The view an address describes, the certification it opens and the names it holds that this diagram does not know
 * (an exam that is gone, a typing mistake). What is not understood changes nothing.
 */
export function fromAddress(index, hash) {
  const unknown = [];
  const pairs = String(hash ?? "")
    .replace(/^#/, "")
    .split("&")
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf("=");
      const raw = at < 0 ? "" : part.slice(at + 1);
      let value = raw;
      try {
        value = decodeURIComponent(raw);
      } catch {
        // a percent sign that is no code: the text as it stands
      }
      return [at < 0 ? part : part.slice(0, at), value.trim()];
    });
  const get = (key) => pairs.find(([name]) => name === key)?.[1];
  const has = (key) => pairs.some(([name]) => name === key);
  const nodes = (key) => {
    const ids = new Set();
    for (const text of (get(key) ?? "").split(",").filter(Boolean)) {
      const node = nodeFor(index, text.trim());
      if (node) ids.add(node.id);
      else unknown.push(text.trim());
    }
    return ids;
  };
  const view = startView(has("full"));
  for (const [group, key] of Object.entries(TICKED_KEYS)) {
    const text = get(key)?.toLowerCase();
    const off = text && readTicked(index.values[group], text, unknown);
    if (off) view.off[group] = off;
  }
  for (const [group, key] of Object.entries(CHOSEN_KEYS))
    for (const [name, text] of pairs) {
      if (name !== key || !text) continue;
      const value = index.values[group].find(
        ({ id }) => id.toLowerCase() === text.toLowerCase(),
      );
      if (value) view.any[group].add(value.id);
      else unknown.push(text);
    }
  view.words = get("words") ?? "";
  const pages = Number(get("pages"));
  if (get("pages") && Number.isFinite(pages))
    view.pages = Math.min(PAGES.most, Math.max(PAGES.least, Math.round(pages)));
  const only = nodes("only");
  view.add = nodes("add");
  view.hide = only.size
    ? new Set(index.nodes.map(({ id }) => id).filter((id) => !only.has(id)))
    : nodes("hide");
  for (const id of view.add) view.hide.delete(id);
  const [focus] = nodes("focus");
  if (focus) {
    const steps = get("steps");
    view.focus = {
      id: focus,
      steps:
        steps === "all" ? Infinity : ["2", "3"].includes(steps) ? +steps : 1,
    };
    view.hide.delete(focus);
  }
  const [open = null] = nodes("open");
  return { view, open, unknown: unique(unknown) };
}

// ── the places ────────────────────────────────────────────────────────────────────────────────
export const TILE_WIDTH = 340;
const GAP = { x: 44, y: 56 }; // between the tiles of an area
const PAD = { x: 44, y: 40 }; // around them
const AREA_GAP = 96;
const TYPE_GAP = 170;
const START = { x: 270, y: 130 }; // room for the names of the types and of the areas
const LEAST_HEIGHT = 120;

/**
 * Where everything goes: a column for each area and a row for each type of certification that has something to show,
 * the others leave no gap. An area is one or two tiles wide, or as many as make the diagram clearly larger on the
 * screen (room: the free part of the window): more on a wide window, one on a phone.
 * @param {(id: string) => number} heightOf the height of a certification's tile
 */
export function placeTiles(index, ids, heightOf, room) {
  const cells = new Map();
  for (const node of index.nodes) {
    if (!ids.has(node.id)) continue;
    const key = `${node.type}|${node.area}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(node.id);
  }
  const cell = (type, area) => cells.get(`${type.id}|${area.id}`) ?? [];
  const types = index.values.type.filter((type) =>
    index.values.area.some((area) => cell(type, area).length),
  );
  const areas = index.values.area.filter((area) =>
    types.some((type) => cell(type, area).length),
  );
  const most = new Map(
    areas.map((area) => [
      area.id,
      Math.max(...types.map((type) => cell(type, area).length)),
    ]),
  );
  const place = (lanesFor) => {
    const tiles = new Map();
    let x = START.x;
    const columns = areas.map((area) => {
      const lanes = lanesFor(most.get(area.id));
      const width = lanes * (TILE_WIDTH + GAP.x) - GAP.x + PAD.x * 2;
      const column = { ...area, x, width, lanes };
      x += width + AREA_GAP;
      return column;
    });
    // a line of tiles side by side is as tall as its tallest one
    const linesOf = (list, lanes) => {
      const lines = [];
      for (let i = 0; i < list.length; i += lanes) {
        const items = list.slice(i, i + lanes);
        lines.push({
          items,
          height: Math.max(LEAST_HEIGHT, ...items.map(heightOf)),
        });
      }
      return lines;
    };
    const tall = (lines) =>
      lines.reduce((sum, line) => sum + line.height + GAP.y, -GAP.y);
    let y = START.y;
    const rows = types.map((type, row) => {
      const stacks = columns.map((column) =>
        linesOf(cell(type, column), column.lanes),
      );
      const height =
        Math.max(LEAST_HEIGHT, ...stacks.filter((s) => s.length).map(tall)) +
        PAD.y * 2;
      stacks.forEach((lines, c) => {
        const column = columns[c];
        let top = y + PAD.y;
        for (const line of lines) {
          const free = column.lanes - line.items.length;
          const left = column.x + PAD.x + (free * (TILE_WIDTH + GAP.x)) / 2;
          line.items.forEach((id, i) =>
            tiles.set(id, {
              x: left + i * (TILE_WIDTH + GAP.x),
              y: top,
              w: TILE_WIDTH,
              h: line.height,
              row,
            }),
          );
          top += line.height + GAP.y;
        }
      });
      const placed = { ...type, y, height };
      y += height + TYPE_GAP;
      return placed;
    });
    return {
      areas: columns,
      types: rows,
      tiles,
      width: x - AREA_GAP + 60,
      height: y,
    };
  };
  const usual = place((count) => (count <= 3 ? 1 : 2));
  const scale = (placed) =>
    Math.min(room.w / placed.width, room.h / placed.height);
  let best = usual;
  let toBeat = scale(usual) * 1.15;
  for (let lines = 1; lines <= Math.max(0, ...most.values()); lines++) {
    const other = place((count) => Math.ceil(count / lines));
    if (scale(other) <= toBeat) continue;
    best = other;
    toBeat = scale(other);
  }
  return best;
}

/**
 * The path of every line between its two tiles, for the lines and the tiles of a view. Where several lines meet a tile
 * they are spread along its side, so that they fan out.
 */
export function routeLines(lines, tiles) {
  const ports = new Map();
  const routes = lines.map((line) => {
    const [way] = line.ways;
    const a = tiles.get(way.from);
    const b = tiles.get(way.to);
    const sides =
      a.row < b.row ? ["b", "t"] : a.row > b.row ? ["t", "b"] : ["b", "b"];
    const route = { line, way, ends: [] };
    [
      [way.from, a, b],
      [way.to, b, a],
    ].forEach(([id, tile, other], end) => {
      const side = sides[end];
      const key = `${id}|${side}`;
      if (!ports.has(key)) ports.set(key, { tile, side, list: [] });
      const toward = other.x + other.w / 2;
      ports.get(key).list.push({ route, end, toward });
    });
    return route;
  });
  for (const { tile, side, list } of ports.values()) {
    list.sort((u, v) => u.toward - v.toward || u.route.line.i - v.route.line.i);
    list.forEach(({ route, end }, i) => {
      route.ends[end] = {
        x: tile.x + 34 + ((i + 0.5) * (tile.w - 68)) / list.length,
        y: side === "t" ? tile.y : tile.y + tile.h,
        side,
      };
    });
  }
  return routes.map(({ line, way, ends: [a, b] }) => {
    const across = a.side === b.side; // both at the bottom: the line hangs below the row
    const bend = across
      ? 70 + Math.min(280, Math.abs(a.x - b.x) * 0.12)
      : Math.max(120, Math.abs(b.y - a.y) * 0.46) * (a.side === "b" ? 1 : -1);
    const d = `M${a.x},${a.y} C${a.x},${a.y + bend} ${b.x},${b.y + (across ? bend : -bend)} ${b.x},${b.y}`;
    return { line, way, d };
  });
}
