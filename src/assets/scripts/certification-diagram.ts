// The diagram of a plan on the Certification Poster ("Next steps" as a diagram): puts the boxes in their
// places and draws the lines between them. What follows what, the places and the lines are worked out in
// src/utils/cert-poster-diagram.mjs, where the tests reach them; what a box says is the page's own
// (certification-poster.ts).
import {
  DIAGRAM,
  diagramLines,
  diagramOutline,
  diagramPlaces,
  diagramRoutes,
  outlineLines,
} from "@utils/cert-poster-diagram.mjs";
import { dragToScroll } from "./drag-to-scroll";

export type DiagramTree = Parameters<typeof diagramPlaces>[0][number];
/** A certification of the plan (`node`), a next step (`step`) or the box of the weaker ones (`more`), and
 * the certification it hangs from. */
export type DiagramCell = Pick<
  ReturnType<typeof diagramPlaces>["items"][number],
  "slug" | "node" | "step" | "more" | "parent" | "before"
>;
type DiagramLine = ReturnType<typeof diagramLines>[number];

const SVG = "http://www.w3.org/2000/svg";

/**
 * Sets up the diagram in its element. It keeps one scrolling box for good, so a redraw does not lose the
 * place the visitor scrolled to.
 */
export function setUpDiagram(
  host: HTMLElement,
  {
    boxes,
    heading,
    codes,
  }: {
    /** What a cell holds: the box of the certification, below the boxes of what it needs first. */
    boxes: (cell: DiagramCell) => HTMLElement[];
    /** The words above a tree. */
    heading: (tree: DiagramTree) => string;
    /** A certification's exam codes. */
    codes: (slug: string) => string;
  },
) {
  const scroll = document.createElement("div");
  scroll.className = "cert-tree-scroll";
  const grid = document.createElement("div");
  grid.className = "cert-tree-grid";
  const svg = document.createElementNS(SVG, "svg");
  svg.classList.add("cert-tree-lines");
  svg.setAttribute("aria-hidden", "true");
  scroll.append(grid);
  host.replaceChildren(scroll);
  const wider = () => scroll.scrollWidth > scroll.clientWidth;
  dragToScroll(scroll, {
    can: wider,
    moving: (on) => scroll.classList.toggle("is-dragging-scroll", on),
  });
  // On a phone a tree with its branches side by side is several screens wide: there it is an outline,
  // one box under the other.
  const narrow = window.matchMedia("(max-width: 47.99rem)");
  let trees: DiagramTree[] = [];
  const cells = new Map<string, HTMLElement>();
  let lines: () => DiagramLine[] = () => [];

  // Every line, from the boxes' sizes as they are now. Lines of one certification are one group; where
  // two groups cross, the later one passes over the other, with a little room beside it, and the plan's
  // own lines come last.
  const draw = () => {
    scroll.classList.toggle("can-drag", wider());
    // Not shown now (the list is, or the panel is folded): drawn when it is.
    if (!grid.getClientRects().length) return;
    const groups = new Map<number, DiagramLine[]>();
    for (const line of lines())
      groups.set(line.net, [...(groups.get(line.net) ?? []), line]);
    const planned = (group: DiagramLine[]) =>
      group.some((line) => line.style === "plan");
    svg.replaceChildren(
      ...[...groups.values()]
        .sort((a, b) => Number(planned(a)) - Number(planned(b)))
        .map((group) => {
          const element = document.createElementNS(SVG, "g");
          for (const style of ["room", "step", "optional", "plan"] as const) {
            const own =
              style === "room"
                ? group
                : group.filter((line) => line.style === style);
            if (!own.length) continue;
            const path = document.createElementNS(SVG, "path");
            path.classList.add(`is-${style}`);
            path.setAttribute(
              "d",
              own
                .map(({ points }) =>
                  points
                    .map(([x, y], index) => `${index ? "L" : "M"}${x} ${y}`)
                    .join(""),
                )
                .join(""),
            );
            element.append(path);
          }
          return element;
        }),
    );
  };
  // A box changes its size when its prerequisites are opened, when the fonts arrive, when the panel is
  // shown or when the window changes: each time the lines are drawn again, before the page is painted.
  const sizes = new ResizeObserver(draw);

  const boxOf = (slug: string) => {
    const origin = grid.getBoundingClientRect();
    const box = cells.get(slug)!.getBoundingClientRect();
    return {
      left: Math.round(box.left - origin.left),
      top: Math.round(box.top - origin.top),
      bottom: Math.round(box.bottom - origin.top),
      width: box.width,
    };
  };

  const render = () => {
    sizes.disconnect();
    cells.clear();
    const cellOf = (item: DiagramCell) => {
      const cell = document.createElement("li");
      cell.className = "cert-tree-cell";
      cell.dataset.cell = item.slug;
      // The lines say what a box follows; for a screen reader the box does.
      if (item.parent) {
        const after = document.createElement("span");
        after.className = "sr-only";
        after.textContent = `After ${codes(item.parent)}:`;
        cell.append(after);
      }
      cell.append(...boxes(item));
      cells.set(item.slug, cell);
      return cell;
    };
    const groupOf = (tree: DiagramTree, own: HTMLElement[]) => {
      const group = document.createElement("div");
      group.className = "cert-tree-group";
      group.setAttribute("role", "group");
      const title = document.createElement("p");
      title.className = "cert-tree-heading";
      title.id = `cert-tree-${tree.slug}`;
      title.textContent = heading(tree);
      group.setAttribute("aria-labelledby", title.id);
      const list = document.createElement("ul");
      list.className = "cert-tree-list";
      list.setAttribute("role", "list");
      list.append(...own);
      group.append(title, list);
      return { group, title };
    };
    grid.classList.toggle("is-outline", narrow.matches);
    if (narrow.matches) {
      const items = diagramOutline(trees);
      grid.removeAttribute("style");
      grid.replaceChildren(
        svg,
        ...trees.map(
          (tree, index) =>
            groupOf(
              tree,
              items
                .filter((item) => item.tree === index)
                .map((item) => {
                  const cell = cellOf(item);
                  cell.style.marginLeft = `${item.depth * DIAGRAM.INDENT}px`;
                  return cell;
                }),
            ).group,
        ),
      );
      lines = () => outlineLines(items, boxOf);
    } else {
      const places = diagramPlaces(trees);
      const routes = diagramRoutes(places);
      // A strip, a column, a strip and so on; the headings, a row, a strip, a row and so on.
      grid.style.gridTemplateColumns = routes.strips
        .map((strip) => `${strip}px`)
        .join(" var(--tree-box) ");
      grid.style.gridTemplateRows = [
        "auto",
        ...routes.gaps.map((gap) => `auto ${gap}px`),
        "auto",
      ].join(" ");
      grid.replaceChildren(
        svg,
        ...trees.map((tree, index) => {
          const { column, end } = places.trees[index];
          const { group, title } = groupOf(
            tree,
            places.items
              .filter((item) => item.tree === index)
              .map((item) => {
                const cell = cellOf(item);
                cell.style.gridColumn = String(item.column * 2 + 2);
                cell.style.gridRow = String(item.row * 2 + 2);
                return cell;
              }),
          );
          title.style.gridColumn = `${column * 2 + 2} / ${end * 2 + 3}`;
          return group;
        }),
      );
      lines = () => {
        const tops: number[] = [];
        for (const { slug, row } of places.items) tops[row] ??= boxOf(slug).top;
        return diagramLines({
          places,
          routes,
          width: places.items.length ? boxOf(places.items[0].slug).width : 0,
          tops,
          bottom: (slug) => boxOf(slug).bottom,
        });
      };
    }
    sizes.observe(scroll);
    for (const cell of cells.values()) sizes.observe(cell);
  };
  narrow.addEventListener("change", render);

  return {
    /** Shows these trees (planForest in cert-poster-diagram.mjs). */
    show(next: DiagramTree[]) {
      trees = next;
      render();
    },
  };
}
