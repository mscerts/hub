// What a study guide change did to the content of a course: how many Learn modules and documentation pages the
// course gained and lost between two versions of it. Pure and dependency-free: course-promote.mjs records the
// counts when the upcoming course takes over (src/data_files/course-changes.json), and the course page's banner
// says them in words (docs/course-next.md).

// name of the count, the kinds of the picks it counts (a page of the PostgreSQL manual is a documentation page)
const KINDS = [
  ["modules", ["module"]],
  ["docs", ["docs", "postgresql"]],
  ["other", ["github"]],
];

/** The pages a course links, once each: `<kind>|<path>` of every pick of every task and every group's fundamentals. */
export function courseContent(course) {
  const pages = new Set();
  const take = (picks) => {
    for (const pick of picks ?? [])
      if (pick?.target?.path)
        pages.add(`${pick.target.kind}|${pick.target.path}`);
  };
  for (const domain of course?.domains ?? [])
    for (const group of domain.groups ?? []) {
      take(group.foundations);
      for (const task of group.tasks ?? []) take(task.picks);
    }
  return pages;
}

/**
 * The pages `after` has and `before` has not (added) and the other way round (removed), counted per kind:
 * `{ modules: { added, removed }, docs: { added, removed }, other: { added, removed } }`. A page that only moved
 * to another task is in both courses and counts for nothing.
 */
export function courseContentChanges(before, after) {
  const was = courseContent(before);
  const now = courseContent(after);
  const changes = {};
  for (const [name, kinds] of KINDS) {
    const has = (key) => kinds.some((kind) => key.startsWith(`${kind}|`));
    changes[name] = {
      added: [...now].filter((key) => has(key) && !was.has(key)).length,
      removed: [...was].filter((key) => has(key) && !now.has(key)).length,
    };
  }
  return changes;
}

const noun = (name, n) =>
  name === "modules"
    ? `${n} Microsoft Learn module${n === 1 ? "" : "s"}`
    : name === "docs"
      ? `${n} documentation page${n === 1 ? "" : "s"}`
      : `${n} GitHub repositor${n === 1 ? "y" : "ies"}`;

const list = (items) =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The counts in plain words. `upcoming` is the course that is not in force yet ("the upcoming course adds ... compared
 * with the current one"), `now` the course in force ("the course adds ..."). Empty when `changes` is missing.
 */
export function contentChangeSentence(changes, voice = "now") {
  if (!changes) return "";
  const part = (side) =>
    KINDS.map(([name]) => [name, changes[name]?.[side] ?? 0])
      .filter(([, n]) => n > 0)
      .map(([name, n]) => noun(name, n));
  const added = part("added");
  const removed = part("removed");
  // what the numbers are: the two courses side by side. They count every page that differs, so a course edit made
  // between the two versions would be in them too, and the sentence does not say the guide caused it.
  const subject = voice === "upcoming" ? "the upcoming course" : "the course";
  const lead =
    voice === "upcoming"
      ? "Compared with the current course, "
      : "Compared with the previous course, ";
  if (!added.length && !removed.length)
    return voice === "upcoming"
      ? "The upcoming course has the same modules and documentation pages as the current one."
      : "The course keeps the same modules and documentation pages: none were added or removed.";
  const did = [
    added.length ? `adds ${list(added)}` : "",
    removed.length ? `drops ${list(removed)}` : "",
  ].filter(Boolean);
  return `${lead}${subject} ${did.join(" and ")}.`;
}
