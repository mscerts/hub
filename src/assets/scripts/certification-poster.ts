// The Certification Poster's page script (CertificationPoster.astro): filters, the poster's hover arrows,
// zoom and full screen, "Edit my poster" and its plan, and the downloads. The rules it applies to a
// plan are in src/utils/cert-poster-plan.mjs, where the tests reach them.
import {
  LONG_LINK,
  PLAN_PARAMS,
  chipState,
  cleanDate,
  cleanOrder,
  cleanTargets,
  examBadges,
  foldStages,
  levelOf,
  orderWarnings,
  planProgress,
  pngScales,
  undoMessage,
  planCalendar,
  prerequisiteNote,
  stepContext,
  planExams,
  planFromParams,
  planPath,
  planTree,
  planToParams,
  treeAttachments,
  roundedPath,
  routePoints,
  vouchersForPlan,
  emptyNextStepsText,
  searchRank,
} from "@utils/cert-poster-plan.mjs";

type PlanCert = {
  slug: string;
  name: string;
  tier: string;
  exams: string[];
  prerequisites: string[];
  prerequisitesAll: boolean;
  retired: boolean;
  retiring: boolean;
  replacedBy: string[];
  column: string;
  focus: string;
  columns: string[];
};

// Dragging with the mouse moves a box that scrolls sideways, like the plan diagram, instead of
// selecting the text under the pointer. Links, buttons and the like keep their own clicks, and
// the click that ends a drag does nothing.
function dragToScroll(box: HTMLElement) {
  let drag: {
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
  } | null = null;
  box.addEventListener("pointerdown", (event) => {
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      (event.target as HTMLElement).closest(
        "a, button, input, select, label, summary, textarea",
      ) ||
      (box.scrollWidth <= box.clientWidth &&
        box.scrollHeight <= box.clientHeight)
    )
      return;
    drag = {
      x: event.clientX,
      y: event.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    };
  });
  box.addEventListener("selectstart", (event) => {
    if (drag) event.preventDefault();
  });
  window.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      box.classList.add("is-dragging-scroll");
      window.getSelection()?.removeAllRanges();
    }
    box.scrollLeft = drag.left - dx;
    box.scrollTop = drag.top - dy;
  });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    if (drag.moved) {
      box.addEventListener("click", (event) => event.stopPropagation(), {
        capture: true,
        once: true,
      });
      setTimeout(() => box.classList.remove("is-dragging-scroll"), 0);
    }
    drag = null;
  });
}

function setUpPoster(root: HTMLElement) {
  const toolbar = root.querySelector<HTMLElement>("[data-poster-toolbar]");
  const poster = root.querySelector<HTMLElement>(".cert-poster");
  const dialog = root.querySelector<HTMLDialogElement>("[data-poster-dialog]");
  const fullscreen = root.querySelector<HTMLButtonElement>(
    "[data-poster-fullscreen]",
  );
  if (!toolbar || !poster || !dialog) return;
  const tiles = [...root.querySelectorAll<HTMLElement>("[data-tile]")];
  // The list shown in place of the poster on small screens, one item per certification and column.
  const certList = root.querySelector<HTMLElement>("[data-cert-list]");
  const listItems = [...root.querySelectorAll<HTMLElement>("[data-list-item]")];
  const tileBySlug = new Map(tiles.map((tile) => [tile.dataset.slug, tile]));
  // The poster as the plan's rules see it (cert-poster-plan.mjs): each certification's tier, exams,
  // prerequisites and column, read from its tile.
  const certs = new Map<string, PlanCert>(
    tiles.map((tile) => [
      tile.dataset.slug ?? "",
      {
        slug: tile.dataset.slug ?? "",
        name: tile.querySelector("[data-tile-open]")?.textContent?.trim() ?? "",
        tier: tile.dataset.tier ?? "",
        exams: [...tile.querySelectorAll(".cert-tile-bar a")].map(
          (link) => link.textContent?.trim() ?? "",
        ),
        prerequisites: (tile.dataset.prerequisites ?? "")
          .split(" ")
          .filter(Boolean),
        prerequisitesAll: Boolean(tile.dataset.prerequisitesAll),
        retired: Boolean(tile.dataset.retired),
        retiring: Boolean(tile.dataset.retiring),
        focus: tile.dataset.focus ?? "",
        replacedBy: (tile.dataset.replacedBy ?? "").split(" ").filter(Boolean),
        // A tile across two columns goes with the first of them.
        column:
          tile
            .closest<HTMLElement>("[data-columns]")
            ?.dataset.columns?.split(" ")[0] ?? "",
        columns: (
          tile.closest<HTMLElement>("[data-columns]")?.dataset.columns ?? ""
        )
          .split(" ")
          .filter(Boolean),
      },
    ]),
  );
  // Each exam's link on the poster, for its page and name ("CODE: name" in its title).
  const examLinks = new Map<string, HTMLAnchorElement>();
  for (const tile of tiles)
    for (const link of tile.querySelectorAll<HTMLAnchorElement>(
      ".cert-tile-bar a",
    ))
      if (!examLinks.has(link.textContent?.trim() ?? ""))
        examLinks.set(link.textContent?.trim() ?? "", link);
  const examNameOf = (code: string) => {
    const title = examLinks.get(code)?.title ?? "";
    return title.startsWith(`${code}: `) ? title.slice(code.length + 2) : "";
  };
  type ExamInfo = Parameters<typeof examBadges>[0];
  const examInfo: Record<string, NonNullable<ExamInfo>> = JSON.parse(
    root.dataset.examInfo ?? "{}",
  );
  const voucherOffers: Parameters<typeof vouchersForPlan>[1] = JSON.parse(
    root.dataset.vouchers ?? "[]",
  );
  const search = toolbar.querySelector<HTMLInputElement>('[name="q"]')!;
  const role = toolbar.querySelector<HTMLSelectElement>('[name="role"]')!;
  const retired = toolbar.querySelector<HTMLInputElement>('[name="retired"]')!;
  const retiring =
    toolbar.querySelector<HTMLInputElement>('[name="retiring"]')!;
  toolbar.hidden = false;

  // Draft mode: a visitor's own poster. Certifications in the plan are highlighted and the hidden
  // ones leave the poster; both are kept in this browser and can be shared as a link. The link
  // takes certification slugs (?plan=...&hide=...&earned=...) or exam codes (?exams=AZ-305 for the
  // plan, ?held=AZ-104 for what the visitor already has), which is how another page, such as the
  // certification roadmap, hands its result to the poster. An earned certification counts as met
  // when a planned one needs it.
  const STORE = "msfthub.certPoster.draft.v1";
  const draftPanel = root.querySelector<HTMLElement>("[data-poster-draft]")!;
  const draftToggle = root.querySelector<HTMLButtonElement>(
    "[data-draft-toggle]",
  )!;
  const planOnly =
    draftPanel.querySelector<HTMLInputElement>('[name="plan-only"]')!;
  // The path of a plan: arrows from what the visitor holds, through the plan, to what usually comes
  // next (the Certification Roadmap's next steps, by certification). It can be switched off.
  type NextGroup = {
    label: string;
    // 1 "Next step" to 5 "Stretch or too early" (src/data_files/cert-relations.json)
    level?: number;
    summary?: string;
    direct: boolean;
    slugs: string[];
    // Why each certification of the stage follows, by slug: the relationship's own text.
    notes?: Record<string, string>;
    // The interest each certification of the stage is for, by slug, when its relationship names one.
    interests?: Record<string, string>;
    // What to take before a certification of the stage, by slug (src/utils/cert-relations.mjs).
    firsts?: Record<
      string,
      { exams: string[]; any: boolean; firm: boolean; text: string }
    >;
    // Other certifications the explanation names (a prerequisite of a next step, say).
    mentioned?: string[];
  };
  type PathEdge = { from: string; to: string; next: boolean };
  // The "After ..." sections whose "More options" box the visitor opened, kept across redraws.
  const openMore = new Set<string>();
  const nextSteps: Record<string, NextGroup[]> = JSON.parse(
    root.dataset.nextSteps ?? "{}",
  );
  const NEXT_STORE = "msfthub.certPoster.nextSteps";
  // How the panel shows the next steps: as lists by stage, or as a diagram (kept in the browser).
  const NEXT_VIEW_STORE = "msfthub.certPoster.nextView";
  let nextView: "list" | "diagram" =
    localStorage.getItem(NEXT_VIEW_STORE) === "list" ? "list" : "diagram";
  // The extra lines of the plan's diagram: from the certification of another path to a step
  // that is drawn in the tree of its own area (AZ-104 to SC-500), over the trees.
  // A certification of the plan says which certifications it is a prerequisite of, but only those
  // the diagram connects it to: the ones that hang from it, sit beside it or follow it down the
  // path, and the ones a line from it leads to. (The rows hang as drawTreeLinks draws them.)
  const markPrerequisites = (
    tree: HTMLElement,
    acceptedPrerequisites: (slug: string) => string[],
    codesText: (slug: string) => string,
  ) => {
    const links = new Map<string, Set<string>>();
    const link = (from: string | undefined, to: string | undefined) => {
      if (!from || !to || from === to) return;
      if (!links.has(from)) links.set(from, new Set());
      links.get(from)!.add(to);
    };
    const slugOf = (item: Element) =>
      (item as HTMLElement).dataset.slug ??
      item.querySelector<HTMLElement>(":scope > .cert-tree-node")?.dataset.node;
    for (const track of tree.querySelectorAll(".cert-tree-track")) {
      const rows = [
        ...track.querySelectorAll<HTMLElement>(":scope > ul.cert-tree-row"),
      ];
      for (const item of track.querySelectorAll<HTMLElement>(
        ":scope > ul.cert-tree-row > li[data-beside]",
      ))
        link(
          item.previousElementSibling?.querySelector<HTMLElement>(
            ":scope > .cert-tree-node",
          )?.dataset.node,
          slugOf(item),
        );
      const pathNode = (row: HTMLElement) =>
        row.querySelector<HTMLElement>(":scope > li.is-path > .cert-tree-node");
      for (let i = 1; i < rows.length; i++) {
        const groups = new Map<string, HTMLElement[]>();
        for (const item of rows[i].children)
          groups.set((item as HTMLElement).dataset.parent ?? "", [
            ...(groups.get((item as HTMLElement).dataset.parent ?? "") ?? []),
            item as HTMLElement,
          ]);
        for (const [key, items] of groups) {
          let above = i - 1;
          let parent: HTMLElement | null = null;
          if (key) {
            parent = track.querySelector<HTMLElement>(
              `.cert-tree-node[data-node="${CSS.escape(key)}"]`,
            );
          } else {
            while (above > 0 && !pathNode(rows[above])) above--;
            parent = pathNode(rows[above]);
          }
          for (const item of items) link(parent?.dataset.node, slugOf(item));
        }
      }
    }
    for (const item of tree.querySelectorAll<HTMLElement>("[data-also]"))
      for (const other of (item.dataset.also ?? "").split(" "))
        link(other, item.dataset.slug);
    for (const box of tree.querySelectorAll<HTMLElement>(".cert-tree-node")) {
      const slug = box.dataset.node ?? "";
      const dependents = [...(links.get(slug) ?? [])]
        .filter((other) => acceptedPrerequisites(other).includes(slug))
        .map(codesText)
        .sort();
      if (!dependents.length) continue;
      const locate = box.querySelector<HTMLElement>(".cert-tree-locate");
      const held = box.classList.contains("is-held") ? "You have it · " : "";
      let meta = locate?.querySelector("small");
      if (!meta) {
        meta = document.createElement("small");
        locate?.append(meta);
      }
      meta.textContent = `${held}${held ? "a" : "A"} prerequisite for ${dependents.join(dependents.length > 2 ? ", " : " and ")}`;
    }
  };
  const drawTreeLinks = () => {
    const scroll = draftPanel.querySelector<HTMLElement>(
      "[data-draft-next-tree] .cert-tree-scroll",
    );
    if (!scroll) return;
    scroll.querySelector(".cert-tree-links")?.remove();
    // Every row as high as the highest row at its place in the other trees, so the rows of all
    // the trees line up across the diagram.
    const rowsByTrack = [...scroll.querySelectorAll(".cert-tree-track")].map(
      (track) => [
        ...track.querySelectorAll<HTMLElement>(":scope > ul.cert-tree-row"),
      ],
    );
    for (const rows of rowsByTrack)
      for (const row of rows) row.style.minHeight = "";
    const depth = Math.max(0, ...rowsByTrack.map((rows) => rows.length));
    for (let index = 0; index < depth; index++) {
      const height = Math.max(
        ...rowsByTrack.map((rows) => rows[index]?.offsetHeight ?? 0),
      );
      for (const rows of rowsByTrack)
        if (rows[index]) rows[index].style.minHeight = `${height}px`;
    }
    const targets = [...scroll.querySelectorAll<HTMLElement>("[data-also]")];
    if (!scroll.offsetWidth) return;
    const frame = scroll.getBoundingClientRect();
    const rectOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      return {
        left: box.left - frame.left + scroll.scrollLeft,
        right: box.right - frame.left + scroll.scrollLeft,
        top: box.top - frame.top,
        bottom: box.bottom - frame.top,
      };
    };
    // Everything a line must not cross: the boxes and the headings of the trees.
    const obstacles = [
      ...scroll.querySelectorAll(
        ".cert-tree-node, .cert-tree-step, .cert-tree-heading",
      ),
    ].map(rectOf);
    // A grid over the diagram, a cell for every few pixels, with the cells that a box or a
    // heading covers (and a margin round it) closed.
    const CELL = 4;
    const MARGIN = 4;
    const cols = Math.ceil(scroll.scrollWidth / CELL) + 1;
    const rowsCount = Math.ceil(scroll.scrollHeight / CELL) + 1;
    const blocked = new Uint8Array(cols * rowsCount);
    for (const box of obstacles)
      for (
        let gy = Math.max(0, Math.floor((box.top - MARGIN) / CELL));
        gy <= Math.min(rowsCount - 1, Math.ceil((box.bottom + MARGIN) / CELL));
        gy++
      )
        for (
          let gx = Math.max(0, Math.floor((box.left - MARGIN) / CELL));
          gx <= Math.min(cols - 1, Math.ceil((box.right + MARGIN) / CELL));
          gx++
        )
          blocked[gy * cols + gx] = 1;
    // Cells that cost more to pass: next to a box (so a line keeps some distance) and on the
    // tree's own lines, the bars across a row, the drops into its boxes and the spine (so a line
    // crosses them but never runs along them).
    const extra = new Uint8Array(cols * rowsCount);
    const soften = (
      left: number,
      top: number,
      right: number,
      bottom: number,
      value: number,
    ) => {
      for (
        let gy = Math.max(0, Math.floor(top / CELL));
        gy <= Math.min(rowsCount - 1, Math.ceil(bottom / CELL));
        gy++
      )
        for (
          let gx = Math.max(0, Math.floor(left / CELL));
          gx <= Math.min(cols - 1, Math.ceil(right / CELL));
          gx++
        )
          extra[gy * cols + gx] = Math.max(extra[gy * cols + gx], value);
    };
    for (const box of obstacles)
      soften(box.left - 14, box.top - 14, box.right + 14, box.bottom + 14, 2);
    // The tree's own lines: from each certification of the path, a spine down to a bar across
    // the row below it and a drop into each box of that row. The plan's colour to the path, grey to the
    // suggestions.
    const treeLines: { d: string; step: boolean; optional?: boolean }[] = [];
    const centreOf = (box: { left: number; right: number }) =>
      (box.left + box.right) / 2;
    for (const track of scroll.querySelectorAll(".cert-tree-track")) {
      const rows = [
        ...track.querySelectorAll<HTMLElement>(":scope > ul.cert-tree-row"),
      ];
      // A specialty certification beside the one it follows: a line out of that one's side.
      for (const item of track.querySelectorAll<HTMLElement>(
        ":scope > ul.cert-tree-row > li[data-beside]",
      )) {
        const before = item.previousElementSibling;
        const a = before?.querySelector(":scope > .cert-tree-node");
        const b = item.querySelector(":scope > .cert-tree-node");
        if (!a || !b) continue;
        const from = rectOf(a);
        const to = rectOf(b);
        const fy = Math.min(from.top + 22, (from.top + from.bottom) / 2);
        treeLines.push({
          d: `M ${from.right} ${fy} H ${to.left}`,
          step: false,
        });
      }
      for (let i = 1; i < rows.length; i++) {
        // The items of the row by the certification they hang from: a row of one tree hangs from one
        // certification, the shared row of steps under several trees from each of them (data-parent).
        const groups = new Map<string, HTMLElement[]>();
        for (const item of rows[i].children) {
          const key = (item as HTMLElement).dataset.parent ?? "";
          groups.set(key, [...(groups.get(key) ?? []), item as HTMLElement]);
        }
        for (const [key, items] of groups) {
          // The certification above: in the row before or, past a row of steps recommended
          // before the next certification, the row before that.
          let above = i - 1;
          let parent: Element | null = null;
          if (key) {
            // A row of a tree that hangs under a certification: under that certification's box.
            parent = track.querySelector(
              `.cert-tree-node[data-node="${CSS.escape(key)}"]`,
            );
            above = rows.findIndex((row) => parent && row.contains(parent));
          } else {
            while (
              above > 0 &&
              !rows[above].querySelector(
                ":scope > li.is-path > .cert-tree-node",
              )
            )
              above--;
            parent = rows[above].querySelector(
              ":scope > li.is-path > .cert-tree-node",
            );
          }
          if (!parent || above < 0) continue;
          const from = rectOf(parent);
          const px = centreOf(from);
          // (A step recommended before the next certification sits beside the one it follows and
          // has its own lines, below.)
          const boxes = items.flatMap((item) => {
            if ("via" in item.dataset) return [];
            if ("beside" in item.dataset) return [];
            const box = item.querySelector(
              ":scope > .cert-tree-node, :scope > .cert-tree-step",
            );
            return box
              ? [
                  {
                    rect: rectOf(box),
                    step: !item.classList.contains("is-path"),
                  },
                ]
              : [];
          });
          if (!boxes.length) continue;
          const rowTop = rectOf(rows[i]).top;
          const barY = Math.round(
            (rowTop + Math.min(...boxes.map((box) => box.rect.top))) / 2,
          );
          treeLines.push({
            d: `M ${px} ${from.bottom} V ${barY}`,
            step: false,
          });
          soften(px - 3, from.bottom, px + 3, barY, 9);
          for (const { rect, step } of boxes) {
            // Straight down when the box is under the line, else to its centre.
            const cx =
              px >= rect.left + 12 && px <= rect.right - 12
                ? px
                : centreOf(rect);
            treeLines.push({
              d: `M ${px} ${barY} H ${cx} V ${rect.top}`,
              step,
            });
            soften(Math.min(px, cx), barY - 8, Math.max(px, cx), barY + 8, 9);
            soften(cx - 3, barY, cx + 3, rect.top, 9);
          }
          if (key) continue;
          // From a step recommended before this row's certification (GH-700 before GH-300): it
          // sits beside the certification above, joined by a line out of that one's side, and a
          // dashed line runs down from it into the side of this row's certification, as it is
          // optional.
          const pathBox = rows[i].querySelector(
            ":scope > li.is-path > .cert-tree-node",
          );
          const target = pathBox ? rectOf(pathBox) : null;
          if (target)
            for (const item of rows[above].querySelectorAll<HTMLElement>(
              ":scope > li[data-via]",
            )) {
              const box = item.querySelector(
                ":scope > .cert-tree-step, :scope > .cert-tree-node",
              );
              if (!box) continue;
              const rect = rectOf(box);
              const fy = Math.min(from.top + 22, (from.top + from.bottom) / 2);
              treeLines.push({
                d: `M ${from.right} ${fy} H ${rect.left}`,
                step: true,
              });
              treeLines.push({
                d: `M ${centreOf(rect)} ${rect.bottom} V ${Math.min(target.top + 22, (target.top + target.bottom) / 2)} H ${target.right}`,
                step: true,
                optional: true,
              });
            }
        }
      }
    }
    const STEPS = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const TURN = 18;
    // The shortest way through the open cells, a turn counting as several cells, so the line
    // keeps to few bends.
    const route = (
      from: [number, number],
      to: [number, number],
      arrive: number,
    ) => {
      const states = cols * rowsCount * 4;
      const cost = new Float64Array(states).fill(Infinity);
      const back = new Int32Array(states).fill(-1);
      const heap: [number, number][] = [];
      const push = (state: number, value: number) => {
        heap.push([value, state]);
        let i = heap.length - 1;
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (heap[parent][0] <= heap[i][0]) break;
          [heap[parent], heap[i]] = [heap[i], heap[parent]];
          i = parent;
        }
      };
      const pop = () => {
        const top = heap[0];
        const last = heap.pop()!;
        if (heap.length) {
          heap[0] = last;
          let i = 0;
          for (;;) {
            const left = i * 2 + 1;
            const right = left + 1;
            let smallest = i;
            if (left < heap.length && heap[left][0] < heap[smallest][0])
              smallest = left;
            if (right < heap.length && heap[right][0] < heap[smallest][0])
              smallest = right;
            if (smallest === i) break;
            [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
            i = smallest;
          }
        }
        return top;
      };
      const open = (gx: number, gy: number) =>
        gx >= 0 &&
        gy >= 0 &&
        gx < cols &&
        gy < rowsCount &&
        !blocked[gy * cols + gx];
      for (let d = 0; d < 4; d++) {
        const state = (from[1] * cols + from[0]) * 4 + d;
        cost[state] = 0;
        push(state, 0);
      }
      let found = -1;
      while (heap.length) {
        const [value, state] = pop();
        if (value > cost[state]) continue;
        const cell = state >> 2;
        const d = state & 3;
        const gx = cell % cols;
        const gy = (cell - gx) / cols;
        // The last stretch goes into the step the way it is asked to (sideways or down).
        if (gx === to[0] && gy === to[1] && d === arrive) {
          found = state;
          break;
        }
        for (let n = 0; n < 4; n++) {
          const nx = gx + STEPS[n][0];
          const ny = gy + STEPS[n][1];
          if (!open(nx, ny) && !(nx === to[0] && ny === to[1])) continue;
          const next = (ny * cols + nx) * 4 + n;
          const value2 =
            value + 1 + extra[ny * cols + nx] + (n === d ? 0 : TURN);
          if (value2 < cost[next]) {
            cost[next] = value2;
            back[next] = state;
            push(next, value2);
          }
        }
      }
      if (found < 0) return null;
      const points: [number, number][] = [];
      for (let state = found; state >= 0; state = back[state]) {
        const cell = state >> 2;
        points.push([(cell % cols) * CELL, Math.floor(cell / cols) * CELL]);
      }
      return points.reverse();
    };
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.classList.add("cert-tree-links");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", String(scroll.scrollWidth));
    svg.setAttribute("height", String(scroll.scrollHeight));
    // All the grey lines as one shape and all the green ones as another, so where lines share a
    // stretch (a bar next to the spine) it is not drawn darker; green over grey.
    for (const step of [true, false]) {
      const d = treeLines
        .filter((line) => line.step === step && !line.optional)
        .map((line) => line.d)
        .join(" ");
      if (!d) continue;
      const line = document.createElementNS(svgNs, "path");
      line.setAttribute("d", d);
      line.classList.add("is-tree");
      if (step) line.classList.add("is-step");
      svg.append(line);
    }
    const optional = treeLines
      .filter((line) => line.optional)
      .map((line) => line.d)
      .join(" ");
    if (optional) {
      const line = document.createElementNS(svgNs, "path");
      line.setAttribute("d", optional);
      line.classList.add("is-tree", "is-step", "is-optional");
      svg.append(line);
    }
    const treeLinks: string[] = [];
    for (const item of targets) {
      const box = item.querySelector(
        ":scope > .cert-tree-step, :scope > .cert-tree-node",
      );
      if (!box) continue;
      const end = rectOf(box);
      for (const slug of (item.dataset.also ?? "").split(" ")) {
        const from = scroll.querySelector(
          `.cert-tree-node[data-node="${CSS.escape(slug)}"]`,
        );
        if (!from) continue;
        const start = rectOf(from);
        // As a branch of the certification's own tree when the way is clear: down its middle to
        // the height of the bars above the step's row, across, and down into the step's top,
        // so the step hangs from it like its other next steps.
        {
          const px = (start.left + start.right) / 2;
          const cx = (end.left + end.right) / 2;
          const row = item.parentElement;
          const barY = row
            ? Math.round((rectOf(row).top + end.top) / 2)
            : end.top - 18;
          const hits = (box: {
            left: number;
            right: number;
            top: number;
            bottom: number;
          }) =>
            // the way down from the certification
            (box.left - 4 < px &&
              box.right + 4 > px &&
              box.bottom > start.bottom + 1 &&
              box.top < barY + 4) ||
            // the way across
            (box.top - 4 < barY &&
              box.bottom + 4 > barY &&
              box.right > Math.min(px, cx) &&
              box.left < Math.max(px, cx));
          if (
            barY > start.bottom + 8 &&
            !obstacles.some(
              (box) =>
                hits(box) &&
                !(box.left === end.left && box.top === end.top) &&
                !(box.left === start.left && box.top === start.top),
            )
          ) {
            treeLinks.push(
              `M ${px} ${start.bottom} V ${barY} H ${cx} V ${end.top}`,
            );
            continue;
          }
        }
        // Otherwise out of the side of the certification that faces the step, round every box
        // and heading, and into the step's facing side, or else down into its top.
        const dir = start.right <= end.left ? 1 : -1;
        // Out of the side that faces the step or, when a box beside it leaves no room, out of
        // the bottom near that side.
        const sideOut = dir > 0 ? start.right : start.left;
        // Where the line meets the step's side, and where it leaves the certification: at the
        // same height when the step's falls within the certification's box, so it runs straight.
        const sideY = Math.min(end.top + 22, (end.top + end.bottom) / 2);
        const outY = Math.min(Math.max(sideY, start.top + 8), start.bottom - 8);
        const bottomOut = dir > 0 ? start.right - 24 : start.left + 24;
        const exits: { x: number; y: number; cell: [number, number] }[] = [
          {
            x: sideOut,
            y: outY,
            cell: [
              dir > 0
                ? Math.ceil((sideOut + MARGIN) / CELL) + 1
                : Math.floor((sideOut - MARGIN) / CELL) - 1,
              Math.round(outY / CELL),
            ],
          },
          {
            x: bottomOut,
            y: start.bottom,
            cell: [
              Math.round(bottomOut / CELL),
              Math.round((start.bottom + MARGIN + CELL) / CELL),
            ],
          },
        ];
        const sideX = dir > 0 ? end.left : end.right;
        const topX = dir > 0 ? end.left + 20 : end.right - 20;
        const ways: {
          to: [number, number];
          arrive: number;
          end: [number, number];
        }[] = [
          {
            to: [
              Math.round((sideX - dir * (MARGIN + 3 * CELL)) / CELL),
              Math.round(sideY / CELL),
            ],
            arrive: dir > 0 ? 0 : 1,
            end: [sideX, sideY],
          },
          {
            to: [
              Math.round(topX / CELL),
              Math.floor((end.top - MARGIN - 2 * CELL) / CELL),
            ],
            arrive: 2,
            end: [topX, end.top],
          },
        ];
        let points: [number, number][] | null = null;
        let way = ways[0];
        let exit = exits[0];
        search: for (const out of exits)
          for (const candidate of ways) {
            if (blocked[out.cell[1] * cols + out.cell[0]]) continue;
            blocked[candidate.to[1] * cols + candidate.to[0]] = 0;
            points = route(out.cell, candidate.to, candidate.arrive);
            way = candidate;
            exit = out;
            if (points) break search;
          }
        if (!points) continue;
        const sx = exit.x;
        const sy = exit.y;
        // The first and last stretches moved onto the exact heights (or line) of the two
        // boxes, off the grid's.
        const along = (
          index: number,
          axis: 0 | 1,
          value: number,
          step: number,
        ) => {
          const base = points![index][axis];
          for (
            let i = index;
            i >= 0 && i < points!.length && points![i][axis] === base;
            i += step
          )
            points![i][axis] = value;
        };
        // Out of the side: the first stretch on the side's height. Out of the bottom: straight
        // down first, then on.
        if (exit === exits[0]) along(0, 1, sy, 1);
        else if (points.length > 1 && points[1][0] === points[0][0])
          along(0, 0, sx, 1);
        else points.unshift([sx, points[0][1]]);
        if (way.arrive === 2) along(points.length - 1, 0, way.end[0], -1);
        else along(points.length - 1, 1, way.end[1], -1);
        // Only the corners, joined straight, then rounded.
        const all: [number, number][] = [[sx, sy], ...points, way.end];
        const corners: [number, number][] = [all[0]];
        for (let i = 1; i < all.length - 1; i++) {
          const [ax, ay] = all[i - 1];
          const [bx, by] = all[i];
          const [cx, cy] = all[i + 1];
          if ((bx - ax) * (cy - by) !== (by - ay) * (cx - bx))
            corners.push([bx, by]);
        }
        corners.push(way.end);
        // Drawn like the tree's own lines: square corners, no arrowhead, grey into a suggestion.
        const d = corners
          .map(([x, y], index) => `${index ? "L" : "M"} ${x} ${y}`)
          .join(" ");
        const line = document.createElementNS(svgNs, "path");
        line.setAttribute("d", d);
        line.classList.add("is-tree", "is-step");
        svg.append(line);
      }
    }
    // The branches into a step from another path's certification, under the tree's lines (so
    // where one runs down a green spine the green shows).
    if (treeLinks.length) {
      const line = document.createElementNS(svgNs, "path");
      line.setAttribute("d", treeLinks.join(" "));
      line.classList.add("is-tree", "is-step");
      svg.prepend(line);
    }
    scroll.prepend(svg);
  };
  window.addEventListener("resize", () => drawTreeLinks());
  type TreeStep = ReturnType<
    typeof planTree
  >[number]["nodes"][number]["steps"][number];
  const applyNextView = () => {
    const block = draftPanel.querySelector<HTMLElement>("[data-draft-next]");
    if (!block) return;
    block.querySelector<HTMLElement>("[data-draft-next-groups]")!.hidden =
      nextView !== "list";
    block.querySelector<HTMLElement>("[data-draft-next-tree]")!.hidden =
      nextView !== "diagram";
    if (nextView === "diagram") requestAnimationFrame(() => drawTreeLinks());
    for (const button of block.querySelectorAll<HTMLElement>(
      "[data-next-view]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.nextView === nextView),
      );
  };
  const showNext = draftPanel.querySelector<HTMLInputElement>(
    '[name="next-steps"]',
  )!;
  const showMyPath =
    draftPanel.querySelector<HTMLInputElement>('[name="my-path"]')!;
  const PATH_STORE = "msfthub.certPoster.path";
  try {
    showNext.checked = localStorage.getItem(NEXT_STORE) !== "off";
    showMyPath.checked = localStorage.getItem(PATH_STORE) !== "off";
  } catch {
    // Storage blocked: the path and the next steps are shown.
  }
  // The simple view (the default) shows the poster, the search and the download; advanced mode adds the
  // filters, hiding, next steps, dates and the rest of the planning tools. Kept in the browser.
  const ADVANCED_STORE = "msfthub.certPoster.advanced";
  let advanced = false;
  try {
    advanced = localStorage.getItem(ADVANCED_STORE) === "on";
  } catch {
    // Storage blocked: the simple view.
  }
  // The simple view draws the plan's path and no next steps, whatever the switches were left at.
  const pathShown = () => !advanced || showMyPath.checked;
  const stepsShown = () => advanced && showNext.checked;
  let pathEdges: PathEdge[] = [];
  let pathFrame = 0;
  const known = new Set(tiles.map((tile) => tile.dataset.slug ?? ""));
  type Draft = {
    plan: Set<string>;
    hide: Set<string>;
    held: Set<string>;
    // The visitor's order of the planned exams (exam codes); empty for the default order.
    order: string[];
    // The visitor's target date of each exam (exam code to YYYY-MM-DD).
    targets: Record<string, string>;
  };
  const emptyDraft = (): Draft => ({
    plan: new Set(),
    hide: new Set(),
    held: new Set(),
    order: [],
    targets: {},
  });
  const isEmpty = (value: Draft) =>
    !value.plan.size && !value.hide.size && !value.held.size;
  const colheads = [
    ...root.querySelectorAll<HTMLElement>(".cert-poster-colhead"),
  ];
  const knownAreas = new Set(colheads.map((head) => head.dataset.column ?? ""));
  // An area (a poster column) is a set of certifications: taking it off hides them, the same as
  // the eye button on each tile does, so any one of them can be brought back. A tile across the
  // line between two areas goes with the second of them to be taken off.
  const cellSlugs = new Map<string, string[]>();
  for (const cell of root.querySelectorAll<HTMLElement>(
    ".cert-poster-cell[data-columns]",
  ))
    cellSlugs.set(cell.dataset.columns ?? "", [
      ...(cellSlugs.get(cell.dataset.columns ?? "") ?? []),
      ...[...cell.querySelectorAll<HTMLElement>("[data-tile]")].map(
        (tile) => tile.dataset.slug ?? "",
      ),
    ]);
  const bridgeSlugs = [
    ...root.querySelectorAll<HTMLElement>(".cert-poster-bridge[data-columns]"),
  ].map((bridge) => ({
    columns: (bridge.dataset.columns ?? "").split(" ").filter(Boolean),
    slugs: [...bridge.querySelectorAll<HTMLElement>("[data-tile]")].map(
      (tile) => tile.dataset.slug ?? "",
    ),
  }));
  // Planned and earned certifications are kept when their area is taken off.
  const kept = (value: Draft, slug: string) =>
    value.plan.has(slug) || value.held.has(slug);
  // Off: every certification of the area that is not kept is hidden.
  const areaOff = (id: string, value: Draft = draft) => {
    const slugs = (cellSlugs.get(id) ?? []).filter(
      (slug) => !kept(value, slug),
    );
    return slugs.length > 0 && slugs.every((slug) => value.hide.has(slug));
  };
  // Gone from the poster (once editing is done): every certification in the area's cells hidden,
  // and each tile across its line either hidden or kept by the neighbouring area.
  const cellsHidden = (id: string) =>
    (cellSlugs.get(id) ?? []).every((slug) => draft.hide.has(slug));
  const areaGone = (id: string) =>
    cellsHidden(id) &&
    bridgeSlugs
      .filter((bridge) => bridge.columns.includes(id))
      .every(
        (bridge) =>
          bridge.slugs.every((slug) => draft.hide.has(slug)) ||
          bridge.columns.some((other) => other !== id && !cellsHidden(other)),
      );
  const setArea = (id: string, off: boolean, value: Draft = draft) => {
    for (const slug of cellSlugs.get(id) ?? [])
      if (!off) value.hide.delete(slug);
      else if (!kept(value, slug)) value.hide.add(slug);
    for (const bridge of bridgeSlugs) {
      if (!bridge.columns.includes(id)) continue;
      if (!off) for (const slug of bridge.slugs) value.hide.delete(slug);
      else if (
        bridge.columns.every((other) => other === id || areaOff(other, value))
      )
        for (const slug of bridge.slugs)
          if (!kept(value, slug)) value.hide.add(slug);
    }
  };
  const cleanAreas = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((id): id is string => knownAreas.has(id))
      : [];
  const cleanList = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((slug): slug is string => known.has(slug))
      : [];
  const readStored = (): Draft => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}");
      const stored: Draft = {
        plan: new Set(cleanList(saved.plan)),
        hide: new Set(cleanList(saved.hide)),
        held: new Set(cleanList(saved.held)),
        order: cleanOrder(saved.order),
        targets: cleanTargets(saved.targets),
      };
      // Saved before areas were hidden certifications: their areas become hidden ones.
      for (const id of cleanAreas(saved.areas)) setArea(id, true, stored);
      return stored;
    } catch {
      return emptyDraft();
    }
  };
  let draft = readStored();
  let editing = false;
  // Every change to the draft can be undone (the Undo notice, or Ctrl+Z): each saved state is kept,
  // and a change that takes something away says so in the notice.
  const serialize = (value: Draft) =>
    JSON.stringify({
      plan: [...value.plan].sort(),
      hide: [...value.hide].sort(),
      held: [...value.held].sort(),
      order: value.order,
      targets: value.targets,
    });
  const parseDraft = (text: string): Draft => {
    const value = JSON.parse(text);
    return {
      plan: new Set(value.plan),
      hide: new Set(value.hide),
      held: new Set(value.held),
      order: value.order,
      targets: value.targets,
    };
  };
  const undoStack: string[] = [];
  let lastSaved = serialize(draft);
  const toast = root.querySelector<HTMLElement>("[data-undo-toast]");
  let toastTimer = 0;
  const showUndo = (message: string | null) => {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.hidden = !message;
    if (!message) return;
    toast.querySelector("[data-undo-text]")!.textContent = message;
    toastTimer = window.setTimeout(() => (toast.hidden = true), 8000);
  };
  const record = () => {
    const now = serialize(draft);
    if (now === lastSaved) return;
    const before = parseDraft(lastSaved);
    undoStack.push(lastSaved);
    if (undoStack.length > 50) undoStack.shift();
    lastSaved = now;
    showUndo(
      undoMessage(before, draft, (slug) => certs.get(slug)?.name ?? slug),
    );
  };
  const save = () => {
    record();
    try {
      if (!isEmpty(draft))
        localStorage.setItem(
          STORE,
          JSON.stringify({
            plan: [...draft.plan],
            hide: [...draft.hide],
            held: [...draft.held],
            ...(draft.order.length ? { order: draft.order } : {}),
            ...(Object.keys(draft.targets).length
              ? { targets: draft.targets }
              : {}),
          }),
        );
      else localStorage.removeItem(STORE);
    } catch {
      // Storage can be blocked; the draft still works until the page is left.
    }
  };
  // The certifications a list of exam codes earns: those whose exams are all in the list, or else
  // every certification that has the exam.
  // The path of the plan and its next steps (planPath in cert-poster-plan.mjs), with what is on the
  // poster now.
  // Two switches: "Show my path" draws the arrows from what the visitor holds through the plan,
  // "Show next steps" outlines what usually comes next, with its arrows and the panel's list.
  const pathOf = () => {
    const showPath = pathShown();
    const showSteps = stepsShown();
    if (!showPath && !showSteps)
      return {
        sections: [] as {
          source: string;
          sources: string[];
          stages: NextGroup[];
        }[],
        suggested: new Set<string>(),
        edges: [] as PathEdge[],
      };
    const inPlan = (slug: string) =>
      draft.plan.has(slug) || draft.held.has(slug);
    // Without the next steps only the steps between certifications of the plan are left.
    const steps = showSteps
      ? nextSteps
      : Object.fromEntries(
          Object.entries(nextSteps).map(([slug, groups]) => [
            slug,
            groups.map((group) => ({
              ...group,
              slugs: group.slugs.filter(inPlan),
            })),
          ]),
        );
    const path = planPath({
      certs,
      nextSteps: steps,
      plan: draft.plan,
      held: draft.held,
      shown: (slug: string) => {
        const tile = tileBySlug.get(slug);
        return Boolean(tile) && !tile!.hidden && !draft.hide.has(slug);
      },
    });
    return {
      sections: showSteps ? path.sections : [],
      suggested: showSteps ? path.suggested : new Set<string>(),
      edges: showPath ? path.edges : path.edges.filter((edge) => edge.next),
    };
  };
  // The chip of a certification that finds it on the poster.
  const locateChip = (tile: HTMLElement, codes = false) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "cert-plan-chip";
    chip.dataset.locate = tile.dataset.slug;
    chip.title = "Find it on the poster";
    chip.textContent = nameOf(tile);
    if (codes) {
      const list = [
        ...tile.querySelectorAll<HTMLAnchorElement>(".cert-tile-bar a"),
      ]
        .map((link) => link.textContent?.trim())
        .filter(Boolean)
        .join(", ");
      if (list) {
        const span = document.createElement("span");
        span.className = "cert-next-codes";
        span.textContent = ` · ${list}`;
        chip.append(span);
      }
    }
    return chip;
  };
  const renderDraft = () => {
    const planned = tiles.filter((tile) =>
      draft.plan.has(tile.dataset.slug ?? ""),
    );
    const path = pathOf();
    for (const element of [...tiles, ...listItems])
      element.classList.toggle(
        "is-suggested",
        path.suggested.has(element.dataset.slug ?? ""),
      );
    pathEdges = path.edges;
    schedulePath();
    const nextBlock =
      draftPanel.querySelector<HTMLElement>("[data-draft-next]")!;
    nextBlock.hidden = path.sections.length === 0;
    // No next steps to show while the switch is on: say why, so an empty space does not look like a fault.
    // Where a path ends (AB-100, GH-500) nothing comes after it; otherwise everything that usually comes
    // next is planned or earned already.
    const endNote = draftPanel.querySelector<HTMLElement>(
      "[data-draft-next-end]",
    );
    if (endNote) {
      const own = tiles.filter((tile) => {
        const slug = tile.dataset.slug ?? "";
        return (draft.plan.has(slug) || draft.held.has(slug)) && !tile.hidden;
      });
      const ends = own.filter(
        (tile) => !(nextSteps[tile.dataset.slug ?? ""] ?? []).length,
      );
      endNote.hidden =
        !stepsShown() || path.sections.length > 0 || own.length === 0;
      endNote.textContent =
        ends.length === own.length
          ? `Nothing usually comes after ${own.map((tile) => nameOf(tile)).join(" or ")} on this map: it is where ${own.length > 1 ? "these paths end" : "this path ends"}. To broaden, pick a certification of another area.`
          : "Everything that usually comes next is in your plan or already earned.";
    }
    // One section per certification the steps follow from ("After Azure Administrator
    // Associate · AZ-104"); in it each stage of the roadmap: its name, its explanation and the
    // certifications, each finding its tile, with + to add it to the plan.
    // One next step's chip: its name and exams, what it is to the visitor now (chipState in
    // cert-poster-plan.mjs), and Show or + where it can be brought back or added.
    // What to take before a next step, unless the plan holds it already (one of them, when one is enough).
    const firstText = (group: NextGroup | undefined, slug: string) => {
      const first = group?.firsts?.[slug];
      if (!first) return "";
      const owned = new Set(
        [...certs.values()]
          .filter(
            (cert) => draft.plan.has(cert.slug) || draft.held.has(cert.slug),
          )
          .flatMap((cert) => cert.exams),
      );
      const met = first.any
        ? first.exams.some((code) => owned.has(code))
        : first.exams.every((code) => owned.has(code));
      return met ? "" : first.text;
    };
    const renderStep = (slug: string, group: NextGroup) => {
      const tile = tileBySlug.get(slug)!;
      const item = document.createElement("li");
      const chip = locateChip(tile, true);
      const { state, note } = chipState({
        slug,
        group,
        certs,
        plan: draft.plan,
        held: draft.held,
        hidden: (other: string) =>
          draft.hide.has(other) || Boolean(tileBySlug.get(other)?.hidden),
      });
      item.dataset.state = state;
      if (note) {
        const tag = document.createElement("span");
        tag.className = "cert-next-state";
        tag.textContent = ` · ${note}`;
        chip.append(tag);
      }
      item.append(chip);
      // A hidden certification can be brought back to the poster without planning it.
      if (state === "hidden" && draft.hide.has(slug)) {
        const show = document.createElement("button");
        show.type = "button";
        show.className = "cert-next-add cert-next-show";
        show.dataset.draftShow = slug;
        show.textContent = "Show";
        show.title = `Show ${nameOf(tile)} on the poster again`;
        show.setAttribute("aria-label", show.title);
        item.append(show);
      }
      if (state === "open" || state === "hidden") {
        const add = document.createElement("button");
        add.type = "button";
        add.className = "cert-next-add";
        add.dataset.draftAdd = slug;
        add.textContent = "+";
        add.title = `Add ${nameOf(tile)} to my plan`;
        add.setAttribute("aria-label", add.title);
        item.append(add);
      }
      return item;
    };
    const renderStage = (group: NextGroup) => {
      const wrap = document.createElement("div");
      wrap.className = "cert-next-stage";
      const label = document.createElement("p");
      label.className = "cert-next-label";
      label.textContent = group.label;
      wrap.append(label);
      if (group.summary) {
        const summary = document.createElement("p");
        summary.className = "cert-next-summary";
        // The roadmap writes it to introduce a list ("...: AZ-305, AZ-401").
        summary.textContent = group.summary.replace(/:\s*$/, ".");
        wrap.append(summary);
      }
      const list = document.createElement("ul");
      // with their texts the steps are a list, one under the other
      if (group.notes) list.className = "has-notes";
      list.append(
        ...[...group.slugs, ...(group.mentioned ?? [])]
          .filter((slug) => tileBySlug.has(slug))
          .map((slug) => {
            const item = renderStep(slug, group);
            // why this certification follows: the relationship's own text
            const note = group.notes?.[slug];
            if (note) {
              const why = document.createElement("p");
              why.className = "cert-next-why";
              const interest = group.interests?.[slug];
              if (interest) {
                const span = document.createElement("em");
                span.textContent = `Interest: ${interest}.`;
                why.append(span, " ");
              }
              const first = firstText(group, slug);
              if (first) {
                const strong = document.createElement("strong");
                strong.textContent = first;
                why.append(strong, " ");
              }
              why.append(note);
              item.append(why);
            }
            return item;
          }),
      );
      wrap.append(list);
      return wrap;
    };
    nextBlock.querySelector("[data-draft-next-groups]")!.replaceChildren(
      ...path.sections.map((section) => {
        const block = document.createElement("div");
        block.className = "cert-next-section";
        // One certification: its name and exams. Several on one path: their exams stacked
        // ("After AZ-900 + AZ-104"), with their names under them.
        const sources = section.sources.map((slug) => tileBySlug.get(slug)!);
        const codesOf = (tile: HTMLElement) =>
          [...tile.querySelectorAll<HTMLAnchorElement>(".cert-tile-bar a")]
            .map((link) => link.textContent?.trim())
            .filter(Boolean)
            .join(", ");
        const heading = document.createElement("p");
        heading.className = "cert-next-source";
        if (sources.length === 1) {
          const codes = codesOf(sources[0]);
          heading.textContent = `After ${nameOf(sources[0])}${codes ? ` · ${codes}` : ""}`;
          block.append(heading);
        } else {
          heading.textContent = `After ${sources.map(codesOf).join(" + ")}`;
          const names = document.createElement("p");
          names.className = "cert-next-source-names";
          names.textContent = sources.map((tile) => nameOf(tile)).join(" + ");
          block.append(heading, names);
        }
        // levels 3 to 5 fold into "More options", which stays open across redraws once opened
        const { open, more, count } = foldStages(section.stages);
        block.append(...open.map(renderStage));
        if (more.length) {
          const key = section.sources.join("+");
          const box = document.createElement("details");
          box.className = "cert-next-more";
          box.dataset.draftNextMore = key;
          box.open = openMore.has(key);
          box.addEventListener("toggle", () => {
            if (box.open) openMore.add(key);
            else openMore.delete(key);
          });
          const summary = document.createElement("summary");
          summary.className = "cert-next-label";
          summary.textContent = `More options (${count})`;
          box.append(summary, ...more.map(renderStage));
          block.append(box);
        }
        return block;
      }),
    );
    // The same next steps as a diagram (planTree in cert-poster-plan.mjs). Each certification held or
    // planned is a node, with its level and what it needs first; a line joins the ones on one path.
    // From each node hang the certifications that really follow it, grouped by how they relate (it
    // is their prerequisite, a level up, the same level), each with its level, why it is suggested,
    // what the hub knows about its exams and, in front, a prerequisite still to get.
    // Why a next step hangs where it does, in words for someone new to certifications: what it
    // has to do with the certification above it (its name already says what it covers).
    // The certifications a step accepts as its prerequisite (retired ones left out), as exam codes.
    const acceptedPrerequisites = (slug: string) =>
      (certs.get(slug)?.prerequisites ?? []).filter((p) => {
        const tile = tileBySlug.get(p);
        return tile && !tile.dataset.retired;
      });
    // The certifications themselves, by name with their exams, in alphabetical order.
    const prerequisiteLabels = (slug: string) =>
      acceptedPrerequisites(slug)
        .map((p) => ({
          name: certs.get(p)?.name ?? codesText(p),
          codes: certs.get(p)?.exams ?? [],
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const areaName = (id: string) =>
      root
        .querySelector<HTMLElement>(
          `[role="columnheader"][data-column="${id}"]`,
        )
        ?.textContent?.trim() ?? id;
    // "<CODE> is <what it is about>." A certification earned by collecting several exams is named
    // by its title, not by a list of codes.
    const aboutText = (slug: string) => {
      const cert = certs.get(slug);
      if (!cert?.focus) return "";
      const subject = cert.exams.length > 1 ? cert.name : codesText(slug);
      return `${subject} is ${cert.focus}.`;
    };
    const whyText = (
      relation: string,
      from: string,
      slug: string,
      direct: boolean,
      note?: string,
    ) => {
      // The relationship's own text says how the two tie together, when there is one.
      if (note) return note;
      // What the certification is about, then how it ties to the one it follows.
      const about = aboutText(slug);
      // What a step needs first is in its "Certification prerequisites" dropdown, not in this text.
      if (relation === "requires") return about;
      return [
        about,
        stepContext({
          relation: relation as "up" | "same" | "other",
          direct,
          from,
          to: slug,
          certs,
          columnName: areaName,
        }),
      ]
        .filter(Boolean)
        .join(" ");
    };
    const codesText = (slug: string) =>
      (certs.get(slug)?.exams ?? []).join(", ");
    const badgesFor = (slug: string) => {
      const row = document.createElement("span");
      row.className = "cert-plan-badges";
      for (const code of certs.get(slug)?.exams ?? [])
        for (const badge of examBadges(examInfo[code])) {
          const element = document.createElement(badge.href ? "a" : "span");
          element.className = `cert-plan-badge is-${badge.kind}`;
          element.textContent = `${code}: ${badge.text}`;
          if (badge.href) (element as HTMLAnchorElement).href = badge.href;
          row.append(element);
        }
      return row;
    };
    const tree = nextBlock.querySelector<HTMLElement>(
      "[data-draft-next-tree]",
    )!;
    // The "Certification prerequisites" dropdown of a box: each accepted certification by name, with
    // its exam codes linked to the hub, under the rule that one (or all) of them must be active.
    const prerequisiteDropdown = (
      more: { name: string; codes: string[] }[],
      rule: string,
    ) => {
      const details = document.createElement("details");
      details.className = "cert-tree-more";
      const summary = document.createElement("summary");
      summary.textContent = "Certification prerequisites";
      const note = document.createElement("p");
      note.textContent = rule;
      const list = document.createElement("ul");
      list.append(
        ...more.map(({ name, codes }) => {
          // "Name (CODE)": each exam code links to the hub's page for it.
          const item = document.createElement("li");
          item.append(`${name} (`);
          codes.forEach((code, index) => {
            if (index) item.append(", ");
            const href = examLinks.get(code)?.getAttribute("href");
            if (!href) return item.append(code);
            const anchor = document.createElement("a");
            anchor.href = href;
            anchor.textContent = code;
            item.append(anchor);
          });
          item.append(")");
          return item;
        }),
      );
      details.append(summary, note, list);
      // Opening it makes the box taller: the lines between the boxes are drawn again.
      details.addEventListener("toggle", () =>
        requestAnimationFrame(() => drawTreeLinks()),
      );
      return details;
    };
    // A box of the tree: a certification of the plan (solid) or a next step (dashed). The box holds
    // a button that finds the certification on the poster, and its prerequisites below it.
    const planBox = (slug: string) => {
      const tile = tileBySlug.get(slug)!;
      const cert = certs.get(slug);
      const box = document.createElement("div");
      box.className = `cert-tree-node ${draft.held.has(slug) ? "is-held" : "is-planned"}`;
      box.dataset.node = slug;
      const locate = document.createElement("button");
      locate.type = "button";
      locate.className = "cert-tree-locate";
      locate.dataset.locate = slug;
      locate.title = "Find it on the poster";
      const code = document.createElement("strong");
      code.textContent = codesText(slug) || nameOf(tile);
      const name = document.createElement("span");
      name.textContent = nameOf(tile);
      const meta = document.createElement("small");
      // The colour says whether it is in the plan or earned, so only "You have it" is written;
      // what it is a prerequisite for is added once the lines of the diagram are known.
      meta.textContent = draft.held.has(slug) ? "You have it" : "";
      locate.append(code, name);
      if (meta.textContent) locate.append(meta);
      box.append(locate);
      const about = aboutText(slug);
      if (about) {
        const line = document.createElement("p");
        line.className = "cert-tree-why";
        line.textContent = about;
        box.append(line);
      }
      const prerequisites = prerequisiteLabels(slug);
      if (prerequisites.length)
        box.append(
          prerequisiteDropdown(
            prerequisites,
            prerequisiteNote(
              prerequisites.length,
              Boolean(cert?.prerequisitesAll),
            ),
          ),
        );
      return box;
    };
    const stepBox = (
      slugs: string[],
      group: NextGroup,
      why: string,
      more: { name: string; codes: string[] }[] = [],
      rule = "",
    ) => {
      const box = document.createElement("div");
      box.className = "cert-tree-step";
      if (group.summary) box.title = group.summary.replace(/:\s*$/, ".");
      const chips = document.createElement("ul");
      chips.append(...slugs.map((slug) => renderStep(slug, group)));
      const line = document.createElement("p");
      line.className = "cert-tree-why";
      line.textContent = why;
      box.append(chips, line);
      if (more.length) box.append(prerequisiteDropdown(more, rule));
      for (const slug of slugs) {
        const badges = badgesFor(slug);
        if (badges.childElementCount) box.append(badges);
      }
      return box;
    };
    const branch = (
      box: HTMLElement,
      children: HTMLElement[],
      kind: string,
    ) => {
      const item = document.createElement("li");
      item.className = `cert-tree-item is-${kind}`;
      item.append(box);
      if (children.length) {
        const list = document.createElement("ul");
        list.className = "cert-tree-children";
        list.append(...children);
        item.append(list);
      }
      return item;
    };
    // All paths in one diagram, side by side, so a step that two paths lead to is drawn once, in
    // the tree of its own area, with a line from the other path's certification too. Each path
    // runs down the left as a spine: a row holds the next certification of the path, then the
    // steps of the certification above it, so a step stays next to what it follows.
    const stepItems = (slug: string, steps: TreeStep[]) => {
      const items: HTMLElement[] = [];
      for (const relation of ["requires", "up", "same", "other"])
        for (const step of steps) {
          if (step.relation !== relation || !tileBySlug.has(step.slug))
            continue;
          const also = step.also.filter((other) => tileBySlug.has(other));
          // the relationship from the certification it hangs from, else from the one that lists it
          const ownGroup = (nextSteps[slug] ?? []).find(
            (group) => group.notes?.[step.slug],
          );
          const interest = (ownGroup ?? step.group).interests?.[step.slug];
          const why = [
            interest ? `Interest: ${interest}.` : "",
            firstText(ownGroup ?? step.group, step.slug),
            whyText(
              step.relation,
              slug,
              step.slug,
              step.group.direct !== false,
              ownGroup?.notes?.[step.slug] ?? step.group.notes?.[step.slug],
            ),
            also.length
              ? `It also follows ${also.map(codesText).join(" and ")}.`
              : "",
          ]
            .filter(Boolean)
            .join(" ");
          const leaf = branch(
            stepBox(
              [step.slug],
              step.group,
              why,
              prerequisiteLabels(step.slug),
              prerequisiteNote(
                prerequisiteLabels(step.slug).length,
                Boolean(certs.get(step.slug)?.prerequisitesAll),
              ),
            ),
            [],
            "step",
          );
          const needs = step.needs.filter((need) => tileBySlug.has(need));
          const item = needs.length
            ? branch(
                stepBox(
                  needs,
                  step.group,
                  needs.length === 1
                    ? `You need this before you can earn ${codesText(step.slug)}.`
                    : certs.get(step.slug)?.prerequisitesAll
                      ? `You need all of these before you can earn ${codesText(step.slug)}.`
                      : `You need one of these before you can earn ${codesText(step.slug)}; any one is enough.`,
                ),
                [leaf],
                "step",
              )
            : leaf;
          if (also.length) item.dataset.also = also.join(" ");
          item.dataset.slug = step.slug;
          items.push(item);
        }
      // A step another path leads to goes at the end of the row that faces that path's tree
      // (trees to the left: first; to the right: last), so the line comes in from the side.
      const place = (slugOf: string) =>
        order.indexOf(trackOf.get(slugOf) ?? -1);
      const here = place(slug);
      const rank = (item: HTMLElement) => {
        const sources = (item.dataset.also ?? "").split(" ").filter(Boolean);
        if (!sources.length) return 1;
        return sources.every((other) => place(other) < here) ? 0 : 2;
      };
      for (const item of items)
        if (rank(item) === 2) item.dataset.alsoRight = "";
      return items.sort((a, b) => rank(a) - rank(b));
    };
    // Trees joined by a line (a step that another path leads to) sit side by side, so the line
    // is short and crosses no other tree: each tree is followed by the ones it is linked with.
    const built = planTree({
      certs,
      nextSteps,
      plan: draft.plan,
      held: draft.held,
      sections: path.sections,
    });
    // Trees of the plan that belong under another (AZ-700, AZ-802 and AZ-120 after AZ-104).
    const attached = treeAttachments({ certs, nextSteps, tracks: built });
    const hostOf = (index: number) => attached.get(index)?.track ?? index;
    const trackOf = new Map<string, number>();
    built.forEach((track, index) =>
      track.nodes.forEach(({ slug }) => trackOf.set(slug, hostOf(index))),
    );
    const linked = built.map(() => new Set<number>());
    built.forEach((track, index) =>
      track.nodes.forEach(({ steps }) =>
        steps.forEach((step) =>
          step.also.forEach((other) => {
            const at = trackOf.get(other);
            const here = hostOf(index);
            if (at === undefined || at === here) return;
            linked[here].add(at);
            linked[at].add(here);
          }),
        ),
      ),
    );
    const order: number[] = [];
    const visit = (index: number) => {
      if (order.includes(index)) return;
      order.push(index);
      [...linked[index]].sort((x, y) => x - y).forEach(visit);
    };
    built.forEach((_, index) => visit(index));
    type TreeRow = {
      items: HTMLElement[];
      spine: number;
      beside?: string;
      parent?: string;
      start?: number;
    };
    // The rows of one tree: each row and the item of the path in it (the spine runs through those
    // items). A certification's steps go to the left of the next one on the path when there are one
    // or two of them, else to its right; the rows are then lined up on the spine.
    const buildRows = (nodes: TreeNode[], allowBefore: boolean) => {
      // Each row and the item of the path in it (the spine runs through those items). A
      // certification's steps go to the left of the next one on the path when there are one or
      // two of them, else to its right; the rows are then lined up on the spine.
      const first = branch(planBox(nodes[0].slug), [], "path");
      const rows: TreeRow[] = [{ items: [first], spine: 0 }];
      // The row holding each certification's steps, for the trees that hang under it.
      const stepRowOf = new Map<string, TreeRow>();
      nodes.forEach(({ slug, steps }, index) => {
        const following = nodes[index + 1];
        const all = stepItems(slug, steps);
        const next = following
          ? branch(planBox(following.slug), [], "path")
          : null;
        // A specialty certification is an add-on, not a step up: it sits beside the certification
        // it follows (AZ-140 beside AZ-802), joined by a line out of that one's side, and its
        // steps share the row of steps below them.
        // A certification of the same level (AZ-401 after AZ-305, both Experts) is no step up either:
        // it sits next to it, hanging from the same certification above, with no line between.
        // (A specialty certification too: it hangs from the same trunk as its neighbours, with no line to
        // the one beside it, so the poster draws its arrow from the certification above as well.)
        const nextSibling =
          Boolean(following) &&
          (certs.get(following!.slug)?.tier === "specialty" ||
            levelOf(certs, following!.slug) <= levelOf(certs, slug));
        const nextBeside =
          Boolean(following) &&
          (certs.get(following!.slug)?.tier === "specialty" || nextSibling);
        const besideNow = index > 0 && rows.at(-1)!.beside === slug;
        // A step that itself leads to the next certification of the path (GH-700, then
        // GH-300) is recommended before it: a row of its own between the two, to the right of
        // the line down, with a dashed line on into the next certification.
        const via =
          following && !nextBeside
            ? all.filter((item) => {
                const step = item.dataset.slug ?? "";
                // (Not one of its prerequisites: that is required, not only recommended.)
                // (Of a lower tier than the certification it comes before: GH-700, Business, before GH-300,
                // Associate. A peer of the same tier that merely leads on to it, AI-200 before AI-103,
                // is an ordinary step.)
                const tierOrder = [
                  "fundamentals",
                  "business",
                  "associate",
                  "specialty",
                  "expert",
                ];
                const rank = (slug: string) =>
                  tierOrder.indexOf(certs.get(slug)?.tier ?? "");
                return (
                  !("also" in item.dataset) &&
                  rank(step) < rank(following.slug) &&
                  (nextSteps[step]?.[0]?.slugs ?? []).includes(
                    following.slug,
                  ) &&
                  !(certs.get(following.slug)?.prerequisites ?? []).includes(
                    step,
                  )
                );
              })
            : [];
        const stepsHere = all.filter((item) => !via.includes(item));
        if (via.length && following && !nextBeside) {
          for (const item of via) {
            item.dataset.via = "";
            const why = item.querySelector(".cert-tree-why");
            why?.append(
              ` Recommended before ${codesText(following.slug)}, but not required.`,
            );
          }
          // Beside the certification it follows, in its row.
          const previous = rows.at(-1)!;
          const at = previous.items.findIndex((item) =>
            item.classList.contains("is-path"),
          );
          previous.items.splice(at + 1, 0, ...via);
        }
        // (Not when one of them is joined to a tree on the right: it stays on that side.)
        if (nextBeside && next) {
          if (!nextSibling) next.dataset.beside = "";
          const previous = rows.at(-1)!;
          const at = previous.items.findIndex((item) =>
            item.classList.contains("is-path"),
          );
          previous.items.splice(at + 1, 0, next);
          if (stepsHere.length) {
            rows.push({
              items: stepsHere,
              spine: 0,
              beside: following!.slug,
            });
            stepRowOf.set(slug, rows.at(-1)!);
          } else rows.at(-1)!.beside = following!.slug;
          return;
        }
        // (The steps of a certification beside another join its row of steps.)
        if (besideNow && stepsHere.length && !next) {
          const previous = rows.at(-1)!;
          if (
            previous.items.some((item) => item.classList.contains("is-path"))
          ) {
            // (The row of the certifications themselves: the steps get a row of their own below.)
            rows.push({ items: stepsHere, spine: 0 });
            stepRowOf.set(slug, rows.at(-1)!);
          } else {
            previous.items.push(...stepsHere);
            stepRowOf.set(slug, previous);
          }
          return;
        }
        const before =
          allowBefore &&
          next &&
          stepsHere.length <= 2 &&
          !stepsHere.some((item) => "alsoRight" in item.dataset)
            ? stepsHere
            : [];
        const items = next
          ? [...before, next, ...(before.length ? [] : stepsHere)]
          : stepsHere;
        if (!items.length) return;
        rows.push({ items, spine: next ? before.length : 0 });
        stepRowOf.set(slug, rows.at(-1)!);
      });

      return { rows, stepRowOf };
    };
    type TreeNode = ReturnType<typeof planTree>[number]["nodes"][number];
    const tracks = order
      .filter((index) => !attached.has(index))
      .map((index) => ({ index, track: built[index] }))
      .flatMap(({ index, track }) => {
        const nodes = track.nodes.filter(({ slug }) => tileBySlug.has(slug));
        if (!nodes.length) return [];
        const element = document.createElement("div");
        element.className = "cert-tree-track";
        const heading = document.createElement("p");
        heading.className = "cert-tree-heading";
        heading.textContent = `Starting from ${nameOf(tileBySlug.get(nodes[0].slug)!)}`;
        element.append(heading);
        const { rows, stepRowOf } = buildRows(nodes, true);
        const widest = Math.max(...rows.map((row) => row.spine));
        rows.forEach((row) => (row.start = widest - row.spine));
        // The trees that hang under a certification of this one: their first row joins the row of
        // that certification's steps; the rows below follow, those at the same depth sharing one row
        // when they fit side by side (each item says which certification it hangs from).
        const levels: {
          start: number;
          items: HTMLElement[];
          parent: string;
        }[][] = [];
        const hostRows: TreeRow[] = [];
        for (const [other, { track: host, node }] of attached) {
          if (host !== index) continue;
          const sub = built[other].nodes.filter(({ slug }) =>
            tileBySlug.has(slug),
          );
          if (!sub.length) continue;
          let hostRow = stepRowOf.get(node);
          if (!hostRow) {
            hostRow = { items: [], spine: 0, start: widest };
            rows.push(hostRow);
          }
          hostRows.push(hostRow);
          const built2 = buildRows(sub, false);
          const [rootRow, ...below] = built2.rows;
          const rootAt = hostRow.start! + hostRow.items.length;
          hostRow.items.push(...rootRow.items);
          // Each row below hangs from the certification of the path above it in this tree.
          let parentSlug = sub[0].slug;
          below.forEach((row, depth) => {
            (levels[depth] ??= []).push({
              start: rootAt,
              items: row.items,
              parent: parentSlug,
            });
            const next = row.items.find((item) =>
              item.classList.contains("is-path"),
            );
            if (next)
              parentSlug =
                next.querySelector<HTMLElement>(".cert-tree-node")?.dataset
                  .node ?? parentSlug;
          });
        }
        // Right under the row they hang from (not after the rest of this tree).
        const added: TreeRow[] = [];
        for (const level of levels) {
          level.sort((x, y) => x.start - y.start);
          const fits = level.every(
            (entry, k) =>
              k === level.length - 1 ||
              entry.start + entry.items.length <= level[k + 1].start,
          );
          const groups = fits ? [level] : level.map((entry) => [entry]);
          for (const group of groups) {
            const items: HTMLElement[] = [];
            let cursor = group[0].start;
            for (const entry of group) {
              for (; cursor < entry.start; cursor++) {
                const spacer = document.createElement("li");
                spacer.className = "cert-tree-spacer";
                items.push(spacer);
              }
              for (const item of entry.items)
                item.dataset.parent = entry.parent;
              items.push(...entry.items);
              cursor += entry.items.length;
            }
            added.push({ items, spine: 0, start: group[0].start });
          }
        }
        if (added.length)
          rows.splice(
            Math.max(...hostRows.map((row) => rows.indexOf(row))) + 1,
            0,
            ...added,
          );
        // A row of steps only, between two rows of the path, keeps the spine's column free: the line
        // down to the next certification of the path runs through that column, so the first box of
        // the row starts one column to the right instead of being cut in half by it.
        rows.forEach((row, at) => {
          const onPath = (other: TreeRow) =>
            other.items.some((item) => item.classList.contains("is-path"));
          if (
            at > 0 &&
            !onPath(row) &&
            row.start === widest &&
            row.items.length &&
            !row.items.some((item) => item.dataset.parent) &&
            rows.slice(at + 1).some(onPath)
          ) {
            const spacer = document.createElement("li");
            spacer.className = "cert-tree-spacer";
            row.items.unshift(spacer);
          }
        });
        rows.forEach(({ items, start }, at) => {
          const list = document.createElement("ul");
          list.className = at ? "cert-tree-row is-following" : "cert-tree-row";
          if (start)
            list.style.marginLeft = `calc(var(--tree-column) * ${start})`;
          list.append(...items);
          element.append(list);
        });
        return [element];
      });
    const forest = document.createElement("div");
    forest.className = "cert-tree-forest";
    forest.append(...tracks);
    const treeScroll = document.createElement("div");
    treeScroll.className = "cert-tree-scroll";
    treeScroll.append(forest);
    dragToScroll(treeScroll);
    tree.replaceChildren(...(tracks.length ? [treeScroll] : []));
    markPrerequisites(tree, acceptedPrerequisites, codesText);
    applyNextView();
    requestAnimationFrame(() => drawTreeLinks());
    draftPanel.hidden = !editing && isEmpty(draft);
    poster.classList.toggle(
      "has-plan-focus",
      planOnly.checked && draft.plan.size > 0,
    );
    certList?.classList.toggle(
      "has-plan-focus",
      planOnly.checked && draft.plan.size > 0,
    );
    const count = draftPanel.querySelector("[data-draft-count]");
    if (count)
      count.textContent = [
        `${draft.plan.size} planned`,
        draft.held.size ? `${draft.held.size} earned` : "",
        draft.hide.size ? `${draft.hide.size} hidden` : "",
      ]
        .filter(Boolean)
        .join(", ");
    const summary = draftPanel.querySelector<HTMLElement>(
      "[data-draft-plan-summary]",
    )!;
    summary.hidden = planned.length === 0 && draft.held.size === 0;
    const earned = draftPanel.querySelector<HTMLElement>(
      "[data-draft-earned]",
    )!;
    const earnedTiles = tiles.filter((tile) =>
      draft.held.has(tile.dataset.slug ?? ""),
    );
    earned.hidden = earnedTiles.length === 0;
    // The same chips as the exams, one per certification already earned; each finds its tile.
    earned.querySelector("[data-draft-earned-list]")!.replaceChildren(
      ...earnedTiles.map((tile) => {
        const item = document.createElement("li");
        item.append(locateChip(tile));
        return item;
      }),
    );
    draftPanel.querySelector<HTMLElement>("[data-draft-exams-block]")!.hidden =
      planned.length === 0;
    // How far the visitor is: earned out of all held or planned, overall and for each path.
    const progress = planProgress({
      certs,
      plan: draft.plan,
      held: draft.held,
    });
    const progressBox = draftPanel.querySelector<HTMLElement>(
      "[data-draft-progress]",
    );
    if (progressBox) {
      progressBox.hidden = progress.total < 2 || !draft.plan.size;
      progressBox.querySelector("[data-draft-progress-text]")!.textContent =
        `Progress: ${progress.earned} of ${progress.total} planned certifications earned`;
      progressBox.querySelector<HTMLElement>(
        "[data-draft-progress-fill]",
      )!.style.width =
        `${progress.total ? (progress.earned / progress.total) * 100 : 0}%`;
    }
    // The exams of the plan, each once, in one path for each area (poster column) of the poster:
    // from Fundamentals to Expert, or in the order the visitor gave them (draft.order); under each
    // exam what the hub knows about it, and a field for its target date.
    const columnIds = colheads.map((head) => head.dataset.column ?? "");
    const paths = planExams({
      certs,
      plan: draft.plan,
      order: draft.order,
      columns: columnIds,
    });
    const warnings = orderWarnings({
      certs,
      paths,
      plan: draft.plan,
      held: draft.held,
    });
    const columnName = (id: string) =>
      colheads
        .find((head) => head.dataset.column === id)
        ?.textContent?.trim() ?? id;
    draftPanel.querySelector<HTMLElement>("[data-draft-order-reset]")!.hidden =
      draft.order.length === 0;
    showCalendar();
    draftPanel.querySelector("[data-draft-exams]")!.replaceChildren(
      ...paths.map(({ column, exams: inPath }) => {
        const path = document.createElement("div");
        path.className = "cert-plan-path";
        path.dataset.path = column;
        const heading = document.createElement("p");
        heading.className = "cert-plan-path-name";
        heading.textContent = columnName(column);
        const counted = progress.columns[column];
        if (counted && counted.earned) {
          const note = document.createElement("span");
          note.className = "cert-plan-path-progress";
          note.textContent = `· ${counted.earned} of ${counted.total} earned`;
          heading.append(note);
        }
        const list = document.createElement("ol");
        list.append(
          ...inPath.map(({ code }, index) => {
            const item = document.createElement("li");
            item.draggable = advanced;
            item.dataset.code = code;
            const grip = document.createElement("span");
            grip.className = "cert-plan-grip";
            grip.setAttribute("aria-hidden", "true");
            grip.textContent = "⠿";
            const anchor = document.createElement("a");
            anchor.href = examLinks.get(code)?.href ?? "#";
            anchor.draggable = false;
            const strong = document.createElement("strong");
            const name = examNameOf(code);
            strong.textContent = name ? `${code}:` : code;
            anchor.append(strong);
            if (name) {
              const label = document.createElement("span");
              label.className = "cert-plan-exam-name";
              label.textContent = name;
              anchor.append(" ", label);
            }
            const moves = document.createElement("span");
            moves.className = "cert-plan-move";
            for (const [direction, arrow, word, disabled] of [
              ["up", "↑", "earlier", index === 0],
              ["down", "↓", "later", index === inPath.length - 1],
            ] as const) {
              const button = document.createElement("button");
              button.type = "button";
              button.dataset.move = direction;
              button.textContent = arrow;
              button.disabled = disabled;
              button.setAttribute("aria-label", `Move ${code} ${word}`);
              button.title = `Move ${word}`;
              moves.append(button);
            }
            const date = document.createElement("input");
            date.type = "date";
            date.className = "cert-plan-date";
            date.dataset.target = code;
            date.value = draft.targets[code] ?? "";
            date.setAttribute("aria-label", `Target date for ${code}`);
            date.title = "Target date";
            item.append(grip, anchor, moves, date);
            const warning = warnings.get(code);
            if (warning) {
              const note = document.createElement("span");
              note.className = "cert-plan-warn";
              note.textContent = warning;
              item.append(note);
            }
            const badges = examBadges(examInfo[code]);
            if (badges.length) {
              const row = document.createElement("span");
              row.className = "cert-plan-badges";
              for (const badge of badges) {
                const element = document.createElement(
                  badge.href ? "a" : "span",
                );
                element.className = `cert-plan-badge is-${badge.kind}`;
                element.textContent = badge.text;
                if (badge.href)
                  (element as HTMLAnchorElement).href = badge.href;
                row.append(element);
              }
              item.append(row);
            }
            return item;
          }),
        );
        path.append(heading, list);
        return path;
      }),
    );
    // The hub's voucher offers for the plan's exams.
    const offers = vouchersForPlan(
      paths.flatMap((path) => path.exams.map((exam) => exam.code)),
      voucherOffers,
      examInfo,
    );
    const vouchers = draftPanel.querySelector<HTMLElement>(
      "[data-draft-vouchers]",
    )!;
    vouchers.hidden = offers.length === 0;
    vouchers.querySelector("[data-draft-voucher-list]")!.replaceChildren(
      ...offers.map((offer) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.href = offer.href;
        link.textContent = offer.title;
        item.append(link);
        const meta = document.createElement("span");
        meta.className = "cert-plan-voucher-meta";
        meta.textContent = ` · ${offer.label ? `${offer.label} · ` : ""}for ${offer.covers.join(", ")}`;
        item.append(meta);
        return item;
      }),
    );
    // Planned certifications whose prerequisite is neither in the plan nor already earned.
    const missing = draftPanel.querySelector("[data-draft-missing]")!;
    missing.replaceChildren(
      ...planned.flatMap((tile) => {
        const options = slugsOf(tile, "prerequisites")
          .map((slug) => tileBySlug.get(slug))
          .filter(
            (other): other is HTMLElement =>
              Boolean(other) && !other!.dataset.retired,
          );
        // All of them needed (a certification earned by collecting others): the missing ones.
        if (tile.dataset.prerequisitesAll) {
          const left = options.filter(
            (other) =>
              !draft.plan.has(other.dataset.slug ?? "") &&
              !draft.held.has(other.dataset.slug ?? ""),
          );
          if (!left.length) return [];
          const item = document.createElement("li");
          item.append(
            `${nameOf(tile)} needs ${left.length > 1 ? "these" : "this"} first: `,
          );
          left.forEach((other, index) => {
            const add = document.createElement("button");
            add.type = "button";
            add.dataset.draftAdd = other.dataset.slug;
            add.textContent = `Add ${nameOf(other)}`;
            if (index) item.append(" and ");
            item.append(add);
          });
          return [item];
        }
        if (
          !options.length ||
          options.some(
            (other) =>
              draft.plan.has(other.dataset.slug ?? "") ||
              draft.held.has(other.dataset.slug ?? ""),
          )
        )
          return [];
        const item = document.createElement("li");
        item.append(
          `${nameOf(tile)} needs ${options.length > 1 ? "one of these" : "this"} first: `,
        );
        options.forEach((other, index) => {
          const add = document.createElement("button");
          add.type = "button";
          add.dataset.draftAdd = other.dataset.slug;
          add.textContent = `Add ${nameOf(other)}`;
          if (index) item.append(" or ");
          item.append(add);
        });
        return [item];
      }),
    );
  };
  const nameOf = (tile: HTMLElement) =>
    tile.querySelector("[data-tile-open]")?.textContent?.trim() ?? "";
  // On a phone the "My poster" panel folds to its title, so the list is near; editing unfolds it.
  const narrow = window.matchMedia("(max-width: 47.99rem)");
  const fold = draftPanel.querySelector<HTMLButtonElement>("[data-draft-fold]");
  const setFolded = (on: boolean) => {
    draftPanel.classList.toggle("is-folded", on);
    if (!fold) return;
    fold.setAttribute("aria-expanded", String(!on));
    fold.textContent = on ? "Show details" : "Hide details";
  };
  fold?.addEventListener("click", () =>
    setFolded(!draftPanel.classList.contains("is-folded")),
  );
  setFolded(narrow.matches);
  const setEditing = (on: boolean) => {
    editing = on;
    if (on) setFolded(false);
    root.classList.toggle("is-editing", on);
    draftToggle.setAttribute("aria-pressed", String(on));
    const label = draftToggle.querySelector("[data-label]");
    if (label) label.textContent = on ? "Done editing" : "Edit my poster";
    filter();
  };
  const advancedToggle = toolbar.querySelector<HTMLButtonElement>(
    "[data-advanced-toggle]",
  );
  const showAdvanced = () => {
    root.classList.toggle("is-advanced", advanced);
    advancedToggle?.setAttribute("aria-pressed", String(advanced));
    // Taken out rather than styled away, so a downloaded poster leaves them out too.
    for (const element of poster.querySelectorAll<HTMLElement>(
      "[data-legend-advanced]",
    ))
      element.hidden = !advanced;
  };
  const setAdvanced = (on: boolean) => {
    advanced = on;
    try {
      if (on) localStorage.setItem(ADVANCED_STORE, "on");
      else localStorage.removeItem(ADVANCED_STORE);
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
    showAdvanced();
    if (!on) {
      // Nothing stays filtered by a control the simple view does not show.
      role.value = "";
      retired.checked = false;
      retiring.checked = false;
      planOnly.checked = false;
    }
    restoreExplanations();
    setEditing(editing);
    fit();
  };
  showAdvanced();
  advancedToggle?.addEventListener("click", () => setAdvanced(!advanced));
  draftPanel
    .querySelector("[data-advanced-on]")
    ?.addEventListener("click", () => {
      setAdvanced(true);
      advancedToggle?.focus();
    });
  const update = () => {
    save();
    filter();
  };

  // The areas taken off: their columns leave the poster (a track of no width, so the grid lines of
  // the other columns stay put), a solution area's heading goes with its last column, and a tile
  // across two columns stays while one of them is on the poster.
  let refit: (() => void) | null = null;
  const areasBox = draftPanel.querySelector<HTMLElement>("[data-draft-areas]");
  const applyAreas = () => {
    // The checklist shows while editing, or while an area is off so it can come back (advanced mode;
    // in the simple view what was hidden stays hidden while editing).
    const gone = new Set(
      editing && advanced ? [] : [...knownAreas].filter((id) => areaGone(id)),
    );
    const anyOff = [...knownAreas].some((id) => areaOff(id));
    if (areasBox) areasBox.hidden = !editing && !anyOff;
    const off = (ids: string) =>
      ids
        .split(" ")
        .filter(Boolean)
        .every((id) => gone.has(id));
    for (const element of root.querySelectorAll<HTMLElement>("[data-columns]"))
      element.hidden = off(element.dataset.columns ?? "");
    for (const head of colheads)
      head.hidden = gone.has(head.dataset.column ?? "");
    for (const head of root.querySelectorAll<HTMLElement>(
      ".cert-poster-grouphead",
    ))
      head.hidden = colheads
        .filter((column) => column.dataset.group === head.dataset.group)
        .every((column) => column.hidden);
    const columns = `2.75rem ${colheads
      .map((head) => (head.hidden ? "0px" : head.dataset.width))
      .join(" ")}`;
    // With few areas left the poster is narrow: its heading and legend wrap.
    poster.classList.toggle(
      "is-narrow",
      colheads.some((head) => head.hidden),
    );
    if (poster.style.gridTemplateColumns !== columns) {
      poster.style.gridTemplateColumns = columns;
      requestAnimationFrame(() => refit?.());
    }
    for (const chip of root.querySelectorAll<HTMLElement>("[data-area]"))
      chip.setAttribute(
        "aria-pressed",
        String(!areaOff(chip.dataset.area ?? "")),
      );
    for (const label of root.querySelectorAll<HTMLElement>(
      "[data-area-group]",
    )) {
      const parts = areaParts(label.dataset.areaGroup ?? "");
      const on = parts.filter((id) => !areaOff(id)).length;
      label.setAttribute(
        "aria-pressed",
        on === parts.length ? "true" : on ? "mixed" : "false",
      );
    }
    root
      .querySelector<HTMLElement>("[data-area-all]")
      ?.toggleAttribute("hidden", !anyOff);
  };
  const areaParts = (group: string) =>
    [...root.querySelectorAll<HTMLElement>(`[data-area-of="${group}"]`)].map(
      (chip) => chip.dataset.area ?? "",
    );
  // A chip shows or hides one area; a solution area's name hides all of its areas, or shows them
  // all again when any is off.
  draftPanel.addEventListener("click", (event) => {
    const view = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-next-view]",
    );
    if (view) {
      nextView = view.dataset.nextView === "list" ? "list" : "diagram";
      localStorage.setItem(NEXT_VIEW_STORE, nextView);
      applyNextView();
      return;
    }
  });
  draftPanel.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-area], [data-area-group]",
    );
    if (!button) return;
    if (button.dataset.area) {
      const id = button.dataset.area;
      setArea(id, !areaOff(id));
    } else {
      const parts = areaParts(button.dataset.areaGroup ?? "");
      const allOn = parts.every((id) => !areaOff(id));
      for (const id of parts) setArea(id, allOn);
    }
    update();
  });
  // "Add the dates to my calendar": a calendar file (planCalendar) with an event for each planned
  // exam that has a target date. A function declaration, so the plan can ask for it early.
  function datedExams() {
    const planned = new Set(
      [...draft.plan].flatMap((slug) => certs.get(slug)?.exams ?? []),
    );
    return Object.entries(draft.targets)
      .filter(([code]) => planned.has(code))
      .map(([code, date]) => ({
        code,
        date,
        name: examNameOf(code),
        href: examLinks.get(code)?.href,
      }));
  }
  function showCalendar() {
    const button = draftPanel.querySelector<HTMLElement>(
      "[data-draft-calendar]",
    );
    if (button) button.hidden = datedExams().length === 0;
  }
  draftPanel
    .querySelector("[data-draft-calendar]")
    ?.addEventListener("click", () => {
      const blob = new Blob([planCalendar(datedExams())], {
        type: "text/calendar",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "certification-exams.ics";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  // Reordering the exams of a path: by dragging an exam within its path, or with its arrow buttons
  // (which work by keyboard and touch too). The order of all the paths is kept as one list of exam
  // codes, draft.order; "Reset order" goes back to Fundamentals to Expert.
  const examsBox = draftPanel.querySelector<HTMLElement>("[data-draft-exams]")!;
  const shownOrder = () =>
    [...examsBox.querySelectorAll<HTMLElement>("li[data-code]")].map(
      (item) => item.dataset.code ?? "",
    );
  const commitOrder = (focus?: { code: string; move: string }) => {
    draft.order = shownOrder();
    update();
    if (!focus) return;
    const item = examsBox.querySelector<HTMLElement>(
      `li[data-code="${focus.code}"]`,
    );
    const button = item?.querySelector<HTMLButtonElement>(
      `[data-move="${focus.move}"]`,
    );
    (button && !button.disabled ? button : item?.querySelector("a"))?.focus();
  };
  // A target date is kept as it is typed; the page is not redrawn, so the field keeps its focus.
  examsBox.addEventListener("change", (event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>(
      "input[data-target]",
    );
    if (!input) return;
    const code = input.dataset.target ?? "";
    const date = cleanDate(input.value);
    if (date) draft.targets[code] = date;
    else delete draft.targets[code];
    save();
    showCalendar();
  });
  examsBox.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-move]",
    );
    if (!button) return;
    const item = button.closest<HTMLElement>("li")!;
    if (button.dataset.move === "up") item.previousElementSibling?.before(item);
    else item.nextElementSibling?.after(item);
    commitOrder({
      code: item.dataset.code ?? "",
      move: button.dataset.move ?? "",
    });
  });
  let dragged: HTMLElement | null = null;
  let before = "";
  examsBox.addEventListener("dragstart", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(
      "li[data-code]",
    );
    if (!item) return;
    dragged = item;
    before = shownOrder().join(",");
    item.classList.add("is-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item.dataset.code ?? "");
    }
  });
  examsBox.addEventListener("dragover", (event) => {
    if (!dragged) return;
    const item = (event.target as HTMLElement).closest<HTMLElement>(
      "li[data-code]",
    );
    // Within its own path only.
    if (!item || item.parentElement !== dragged.parentElement) return;
    event.preventDefault();
    if (item === dragged) return;
    const box = item.getBoundingClientRect();
    if (event.clientY < box.top + box.height / 2) item.before(dragged);
    else item.after(dragged);
  });
  examsBox.addEventListener("drop", (event) => {
    if (dragged) event.preventDefault();
  });
  examsBox.addEventListener("dragend", () => {
    if (!dragged) return;
    dragged.classList.remove("is-dragging");
    dragged = null;
    if (shownOrder().join(",") !== before) commitOrder();
  });
  draftPanel
    .querySelector("[data-draft-order-reset]")
    ?.addEventListener("click", () => {
      draft.order = [];
      update();
    });
  draftPanel.querySelector("[data-area-all]")?.addEventListener("click", () => {
    for (const id of knownAreas) if (areaOff(id)) setArea(id, false);
    update();
  });
  // A tile across the line between two columns sits in a lane under its poster row (where it stays
  // without JavaScript); lifted to just under the taller of its two columns, with a negative margin
  // so the lane shrinks with it.
  const placeBridges = () => {
    const scale =
      poster.getBoundingClientRect().width / (poster.offsetWidth || 1) || 1;
    const bridges = [
      ...poster.querySelectorAll<HTMLElement>(".cert-poster-bridge"),
    ];
    for (const bridge of bridges) bridge.style.marginTop = "";
    for (const bridge of bridges) {
      const tile = bridge.querySelector<HTMLElement>(
        "[data-tile]:not([hidden])",
      );
      if (!tile) continue;
      const columns = (bridge.dataset.columns ?? "").split(" ");
      const cells = [
        ...poster.querySelectorAll<HTMLElement>(
          `.cert-poster-cell[data-row="${bridge.dataset.row}"]`,
        ),
      ].filter((cell) => columns.includes(cell.dataset.columns ?? ""));
      if (!cells.length) continue;
      const top = Math.min(
        ...cells.map((cell) => cell.getBoundingClientRect().top),
      );
      const bottom = Math.max(
        top,
        ...cells.flatMap((cell) =>
          [
            ...cell.querySelectorAll<HTMLElement>("[data-tile]:not([hidden])"),
          ].map((other) => other.getBoundingClientRect().bottom),
        ),
      );
      // A tile's gap (0.65rem) under the taller column, and the cell's top padding when the two
      // columns are empty in this row.
      const room = bottom === top ? 14.4 : 10.4;
      const lift = (tile.getBoundingClientRect().top - bottom) / scale - room;
      if (lift > 0) bridge.style.marginTop = `${-lift}px`;
    }
  };
  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (element: HTMLElement) =>
      words.every((word) => (element.dataset.search ?? "").includes(word)) &&
      (!role.value ||
        (element.dataset.roles ?? "").split("|").includes(role.value));
    const mark = (element: HTMLElement) => {
      const slug = element.dataset.slug ?? "";
      // "Show retiring" off (the default) takes the retiring certifications away, except those in the plan or
      // already earned.
      const gone =
        (Boolean(element.dataset.retired) && !retired.checked) ||
        (Boolean(element.dataset.retiring) &&
          !retiring.checked &&
          !draft.plan.has(slug) &&
          !draft.held.has(slug)) ||
        (draft.hide.has(slug) && !(editing && advanced));
      element.classList.toggle("is-removed", draft.hide.has(slug));
      element.classList.toggle("is-planned", draft.plan.has(slug));
      element.classList.toggle("is-earned", draft.held.has(slug));
      for (const [name, set] of [
        ["plan", draft.plan],
        ["held", draft.held],
        ["hide", draft.hide],
      ] as const)
        element
          .querySelector(`[data-draft-${name}]`)
          ?.setAttribute("aria-pressed", String(set.has(slug)));
      return gone;
    };
    applyAreas();
    const offArea = (element: HTMLElement) =>
      Boolean(element.closest("[data-columns][hidden]"));
    for (const tile of tiles) {
      tile.hidden = mark(tile) || offArea(tile);
      tile.classList.toggle("is-dimmed", !matches(tile));
    }
    // The list leaves out what does not match instead of dimming it, and the headings left empty.
    for (const item of listItems)
      item.hidden = mark(item) || !matches(item) || offArea(item);
    // "Only my plan" leaves the other certifications out of the list with a style, so a heading is
    // left empty when none of its certifications is planned or earned.
    const planOnlyList = planOnly.checked && draft.plan.size > 0;
    const shownItem = planOnlyList
      ? "[data-list-item]:not([hidden]):is(.is-planned, .is-earned)"
      : "[data-list-item]:not([hidden])";
    for (const group of root.querySelectorAll<HTMLElement>(
      "[data-list-row], [data-list-column]",
    ))
      group.hidden = !group.querySelector(shownItem);
    const empty = root.querySelector<HTMLElement>("[data-list-empty]");
    if (empty) empty.hidden = listItems.some((item) => !item.hidden);
    // The jump bar leaves out the areas the list no longer shows; the Filters button counts the
    // filters that are not at their default.
    for (const link of root.querySelectorAll<HTMLElement>("[data-list-jump]"))
      link.hidden = Boolean(
        root.querySelector(`#list-${link.dataset.listJump}[hidden]`),
      );
    const active =
      Number(Boolean(role.value)) +
      Number(retiring.checked) +
      Number(retired.checked);
    const count = toolbar.querySelector<HTMLElement>("[data-filters-count]");
    if (count) {
      count.hidden = !active;
      count.textContent = String(active);
    }
    // While searching or choosing a role: how many certifications match (Enter opens the first),
    // and a word on the poster when none does.
    const searching = words.length > 0 || Boolean(role.value);
    const found = (
      narrow.matches
        ? listItems.filter((item) => !item.hidden)
        : tiles.filter(
            (tile) => !tile.hidden && !tile.classList.contains("is-dimmed"),
          )
    ).length;
    const counter = toolbar.querySelector<HTMLElement>("[data-search-count]");
    if (counter) {
      counter.hidden = !searching;
      counter.textContent = found
        ? `${found} certification${found === 1 ? "" : "s"} match${found === 1 ? "es" : ""}${words.length ? ". Press Enter to open the best one." : "."}`
        : "No certification matches.";
    }
    const posterEmpty = root.querySelector<HTMLElement>("[data-poster-empty]");
    if (posterEmpty) posterEmpty.hidden = !searching || found > 0;
    placeBridges();
    renderDraft();
  };
  toolbar.addEventListener("input", filter);
  toolbar.addEventListener("change", filter);
  // Enter in the search box brings the best match (searchRank in cert-poster-plan.mjs) into view and opens it:
  // "developer" is a certification with that word in its name before one that only lists the job role.
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const shown = narrow.matches
      ? listItems.filter((item) => !item.hidden)
      : tiles.filter(
          (tile) => !tile.hidden && !tile.classList.contains("is-dimmed"),
        );
    const rankOf = (element: HTMLElement) =>
      searchRank(search.value, certs.get(element.dataset.slug ?? ""));
    // sort is stable: equal matches keep the poster's order
    const [first] = shown.sort((a, b) => rankOf(a) - rankOf(b));
    if (!first) return;
    first.scrollIntoView({ block: "center", inline: "center" });
    first
      .querySelector<HTMLElement>("[data-tile-open], [data-list-open]")
      ?.click();
  });
  const filtersToggle = toolbar.querySelector<HTMLElement>(
    "[data-filters-toggle]",
  );
  filtersToggle?.addEventListener("click", () => {
    const filters = toolbar.querySelector<HTMLElement>("[data-filters]");
    const open = filters?.classList.toggle("is-open") ?? false;
    filtersToggle.setAttribute("aria-expanded", String(open));
  });
  // The jump bar marks the area being read (the last one whose heading has passed the top third of
  // the screen), and keeps its link in view.
  const jump = root.querySelector<HTMLElement>(".cert-list-jump");
  let jumpFrame = 0;
  const markJump = () => {
    jumpFrame = 0;
    if (!jump || !jump.offsetParent) return;
    const line = window.innerHeight / 3;
    let current: HTMLElement | undefined;
    for (const column of root.querySelectorAll<HTMLElement>(
      "[data-list-column]",
    ))
      if (!column.hidden && column.getBoundingClientRect().top <= line)
        current = column;
    for (const link of jump.querySelectorAll<HTMLElement>("[data-list-jump]")) {
      const on = `list-${link.dataset.listJump}` === current?.id;
      if (on === link.classList.contains("is-current")) continue;
      link.classList.toggle("is-current", on);
      if (on)
        jump.scrollLeft =
          link.offsetLeft - (jump.clientWidth - link.offsetWidth) / 2;
    }
  };
  window.addEventListener(
    "scroll",
    () => {
      jumpFrame ||= requestAnimationFrame(markJump);
    },
    { passive: true },
  );

  // Selecting a certification: its prerequisites and what it counts toward stay lit.
  const clearFocus = () => {
    poster.classList.remove("has-focus");
    for (const tile of tiles)
      tile.classList.remove("is-selected", "is-related");
  };
  const focusTile = (tile: HTMLElement) => {
    clearFocus();
    poster.classList.add("has-focus");
    tile.classList.add("is-selected");
    for (const slug of (tile.dataset.related ?? "").split(" ").filter(Boolean))
      tileBySlug.get(slug)?.classList.add("is-related");
    // A certification that names this one as a prerequisite lights up too.
    for (const other of tiles)
      if (
        (other.dataset.related ?? "")
          .split(" ")
          .includes(tile.dataset.slug ?? "")
      )
        other.classList.add("is-related");
  };
  // Hovering or focusing a certification draws a line from each prerequisite to it and from it to
  // each Expert it counts toward, in the poster's own (unzoomed) coordinates.
  const links = poster.querySelector<SVGGElement>("[data-poster-links-paths]");
  type Box = { left: number; top: number; right: number; bottom: number };
  const slugsOf = (tile: HTMLElement, key: string) =>
    (tile.dataset[key] ?? "").split(" ").filter(Boolean);
  let hovered: HTMLElement | null = null;
  const clearHover = () => {
    hovered = null;
    poster.classList.remove("has-hover");
    for (const tile of tiles)
      tile.classList.remove("is-hovered", "is-linked", "is-replacement-linked");
    links?.replaceChildren();
  };
  const boxOf = (tile: HTMLElement, origin: DOMRect, scale: number): Box => {
    const rect = tile.getBoundingClientRect();
    return {
      left: (rect.left - origin.left) * scale,
      top: (rect.top - origin.top) * scale,
      right: (rect.right - origin.left) * scale,
      bottom: (rect.bottom - origin.top) * scale,
    };
  };
  // An arrow from one tile to another drawn like a circuit: out of a side, along the gutter beside
  // the target, and into the target's side, with rounded corners. The arrows of one tile share
  // their trunk, so a certification with several Experts reads as one branching line.
  // An arrow starts and ends just outside the highlight outline of its tiles (3px at a 2px
  // offset), and the head sits on a straight piece of line between the gutter and the target.
  const route = (...args: Parameters<typeof routePoints>) =>
    roundedPath(routePoints(...args));
  // The path of the plan (see pathOf), drawn under the tiles until a tile is hovered. Declared as
  // functions, so the plan can ask for it before this part of the set-up has run.
  function schedulePath() {
    cancelAnimationFrame(pathFrame);
    pathFrame = requestAnimationFrame(drawPath);
  }
  function drawPath() {
    const layer = poster!.querySelector<SVGGElement>("[data-poster-path]");
    if (!layer) return;
    layer.replaceChildren();
    const pairs = pathEdges
      .map((edge) => ({
        edge,
        from: tileBySlug.get(edge.from),
        to: tileBySlug.get(edge.to),
      }))
      .filter(
        (
          pair,
        ): pair is {
          edge: PathEdge;
          from: HTMLElement;
          to: HTMLElement;
        } =>
          Boolean(pair.from && pair.to) &&
          pair.from!.offsetParent !== null &&
          pair.to!.offsetParent !== null,
      );
    if (!pairs.length) return;
    // The dashed arrows to suggestions first, so where one shares a stretch with an arrow of the
    // plan, the plan's solid line is drawn over it and the trunk reads as one line.
    pairs.sort((a, b) => Number(b.edge.next) - Number(a.edge.next));
    const origin = poster!.getBoundingClientRect();
    const scale = origin.width ? poster!.offsetWidth / origin.width : 1;
    // Where an arrow goes down the gutter of a column, it takes the left side of the tiles (a plan's
    // arrows from a Fundamentals certification, and every suggestion) or the right (the rest of the
    // plan's), and the other side when a tile in the gutter blocks it. Each certification whose arrows
    // share a gutter gets a lane of its own, so lines of different certifications never run on one line.
    const routed = new Map<(typeof pairs)[number], [number, number][]>();
    const solid: { from: HTMLElement; points: [number, number][] }[] = [];
    const slugOf = (tile: HTMLElement) => tile.dataset.slug ?? "";
    // A certification with several plan arrows down its column (AZ-104) sends them all out of its left
    // side as one trunk down the gutter that splits off into each target, like a Fundamentals one.
    const conduit = new Set(
      pairs
        .map((pair) => pair.from)
        .filter(
          (from) =>
            pairs.filter(
              (pair) =>
                pair.from === from &&
                !pair.edge.next &&
                pair.to.getBoundingClientRect().top >
                  from.getBoundingClientRect().bottom,
            ).length >= 2,
        ),
    );
    const prefers = (pair: (typeof pairs)[number]) =>
      pair.edge.next ||
      certs.get(slugOf(pair.from))?.tier === "fundamentals" ||
      conduit.has(pair.from)
        ? "left"
        : "right";
    const others = (pair: (typeof pairs)[number]) =>
      tiles
        .filter(
          (other) =>
            other !== pair.from &&
            other !== pair.to &&
            !other.hidden &&
            !other.classList.contains("is-removed") &&
            other.offsetParent !== null,
        )
        .map((other) => boxOf(other, origin, scale));
    const routeOne = (
      pair: (typeof pairs)[number],
      side: "left" | "right",
      lane: number,
    ) =>
      routePoints(
        boxOf(pair.from, origin, scale),
        boxOf(pair.to, origin, scale),
        cellBounds(pair.from, pair.to, origin, scale),
        others(pair),
        {
          skipRight: side === "right",
          side,
          lane,
          // (Through the side it prefers, round a tile in the way, not down the other side.)
          keepSide: true,
          avoid: solid
            .filter((line) => line.from !== pair.from)
            .map((line) => line.points),
        },
      );
    const order = [...pairs].reverse();
    const lanes = new Map<string, HTMLElement[]>();
    const trunk = new Map<(typeof pairs)[number], string>();
    for (const pair of order) {
      const points = routeOne(pair, prefers(pair), 0);
      routed.set(pair, points);
      solid.push({ from: pair.from, points });
      // A line out of the side of its tile, down a gutter and across into the target's side.
      if (
        points.length === 4 &&
        points[0][1] === points[1][1] &&
        points[1][0] === points[2][0] &&
        points[2][1] === points[3][1] &&
        Math.abs(points[1][0] - points[0][0]) <= 60
      ) {
        const side = points[1][0] < points[0][0] ? "left" : "right";
        const column =
          pair.from
            .closest<HTMLElement>(".cert-poster-cell, .cert-poster-bridge")
            ?.dataset.columns?.split(" ")[0] ?? "";
        const key = `${column}|${side}`;
        trunk.set(pair, key);
        const sources = lanes.get(key) ?? [];
        if (!sources.includes(pair.from)) sources.push(pair.from);
        lanes.set(key, sources);
      }
    }
    // The higher the certification, the nearer its lane to the tiles.
    for (const sources of lanes.values())
      sources.sort(
        (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
      );
    for (const pair of order) {
      const key = trunk.get(pair);
      if (!key) continue;
      const rank = lanes.get(key)!.indexOf(pair.from);
      // A suggestion leaves the gutter in the lane outside the plan's own arrow from the same
      // certification (AZ-900: AZ-104 in the lane by the tiles, AI-200 outside it).
      const outside =
        pair.edge.next &&
        order.some(
          (other) =>
            other !== pair &&
            !other.edge.next &&
            other.from === pair.from &&
            trunk.get(other) === key,
        )
          ? 1
          : 0;
      if (!rank && !outside) continue;
      const side = key.endsWith("|left") ? "left" : "right";
      // (Outside every other certification's lane in the gutter, not just the plan arrow's.)
      const points = routeOne(
        pair,
        side,
        (outside ? lanes.get(key)!.length : rank) * 1.6,
      );
      routed.set(pair, points);
    }
    for (const pair of pairs) {
      const { edge, from, to } = pair;
      const points = routed.get(pair)!;
      const fromBox = boxOf(from, origin, scale);
      const toBox = boxOf(to, origin, scale);
      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      // A suggestion that runs far (across several columns) is drawn lighter: it is a pointer to a
      // possible next step, not part of the plan's own path, and should not outweigh it.
      const length = points.reduce(
        (sum, [x, y], k) =>
          k
            ? sum +
              Math.abs(x - points[k - 1][0]) +
              Math.abs(y - points[k - 1][1])
            : 0,
        0,
      );
      path.setAttribute(
        "class",
        edge.next
          ? `cert-path is-next${length > 900 ? " is-far" : ""}`
          : "cert-path",
      );
      path.setAttribute("d", roundedPath(points));
      path.setAttribute(
        "marker-end",
        edge.next ? "url(#cert-path-arrow-next)" : "url(#cert-path-arrow)",
      );
      // The downloaded page lays the poster out again, a few pixels apart: it moves each point
      // with the tile it belongs to (the start's or the end's) and draws the line again.
      const fy = (fromBox.top + fromBox.bottom) / 2;
      const ty = (toBox.top + toBox.bottom) / 2;
      path.dataset.from = from.id;
      path.dataset.to = to.id;
      path.dataset.f = `${fromBox.left},${fromBox.top}`;
      path.dataset.t = `${toBox.left},${toBox.top}`;
      path.dataset.points = JSON.stringify(
        points.map(([x, y]) => [
          x,
          y,
          Math.abs(y - fy) <= Math.abs(y - ty) ? "f" : "t",
        ]),
      );
      layer.append(path);
    }
  }
  // A chip of the plan panel finds its certification: the poster scrolls to it and it pulses.
  const locate = (slug: string) => {
    const item = listItems.find(
      (element) =>
        element.dataset.slug === slug &&
        !element.hidden &&
        element.offsetParent !== null,
    );
    const tile = tileBySlug.get(slug);
    const target =
      item ?? (tile && tile.offsetParent !== null ? tile : undefined);
    if (!target) return;
    target.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "center",
    });
    target.classList.remove("is-located");
    void target.offsetWidth;
    target.classList.add("is-located");
    setTimeout(() => target.classList.remove("is-located"), 1800);
  };
  const hoverTile = (tile: HTMLElement) => {
    if (tile === hovered) return;
    clearHover();
    hovered = tile;
    if (!links || tile.hidden) return;
    const slug = tile.dataset.slug ?? "";
    const before = new Set(slugsOf(tile, "prerequisites"));
    const after = new Set(slugsOf(tile, "toward"));
    for (const other of tiles) {
      if (slugsOf(other, "prerequisites").includes(slug))
        after.add(other.dataset.slug ?? "");
      if (slugsOf(other, "toward").includes(slug))
        before.add(other.dataset.slug ?? "");
    }
    // A retiring or retired certification and its replacement: a dashed arrow to the new one.
    const replacedBy = new Set(slugsOf(tile, "replacedBy"));
    const replaces = new Set(
      tiles
        .filter((other) => slugsOf(other, "replacedBy").includes(slug))
        .map((other) => other.dataset.slug ?? ""),
    );
    const shown = (
      pair: (HTMLElement | undefined)[],
    ): pair is [HTMLElement, HTMLElement] =>
      Boolean(pair[0] && pair[1]) &&
      pair[0] !== pair[1] &&
      !pair[0]!.hidden &&
      !pair[1]!.hidden;
    const pairs: [HTMLElement, HTMLElement, boolean][] = [
      ...[...before].map((other) => [tileBySlug.get(other), tile]),
      ...[...after].map((other) => [tile, tileBySlug.get(other)]),
    ]
      .filter(shown)
      // A retired certification is not a path to take any more: it only leads to its replacement.
      .filter(
        ([from, to]) =>
          from.dataset.retired === undefined &&
          to.dataset.retired === undefined,
      )
      .map(([from, to]) => [from, to, false]);
    pairs.push(
      ...[
        ...[...replaces].map((other) => [tileBySlug.get(other), tile]),
        ...[...replacedBy].map((other) => [tile, tileBySlug.get(other)]),
      ]
        .filter(shown)
        .map(([from, to]): [HTMLElement, HTMLElement, boolean] => [
          from,
          to,
          true,
        ]),
    );
    if (!pairs.length) return;
    const origin = poster.getBoundingClientRect();
    const scale = origin.width ? poster.offsetWidth / origin.width : 1;
    poster.classList.add("has-hover");
    tile.classList.add("is-hovered");
    for (const [from, to, replacement] of pairs) {
      (from === tile ? to : from).classList.add(
        replacement ? "is-replacement-linked" : "is-linked",
      );
      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      path.setAttribute(
        "class",
        replacement ? "cert-link is-replacement" : "cert-link",
      );
      path.setAttribute(
        "d",
        route(
          boxOf(from, origin, scale),
          boxOf(to, origin, scale),
          cellBounds(from, to, origin, scale),
          tiles
            .filter(
              (other) =>
                other !== from &&
                other !== to &&
                !other.hidden &&
                !other.classList.contains("is-removed") &&
                other.offsetParent !== null,
            )
            .map((other) => boxOf(other, origin, scale)),
        ),
      );
      path.setAttribute(
        "marker-end",
        replacement
          ? "url(#cert-link-arrow-replaced)"
          : "url(#cert-link-arrow)",
      );
      links.append(path);
    }
  };
  // The cells of two tiles, as one band (a tile across two columns has no cell: the band of the
  // other tile's cell, or none).
  const cellBounds = (
    from: HTMLElement,
    to: HTMLElement,
    origin: DOMRect,
    scale: number,
  ) => {
    const cells = [from, to]
      .map((tile) =>
        tile.closest<HTMLElement>(".cert-poster-cell, .cert-poster-bridge"),
      )
      .filter((cell): cell is HTMLElement => cell !== null)
      .map((cell) => boxOf(cell, origin, scale));
    if (!cells.length) return { left: -Infinity, right: Infinity };
    return {
      left: Math.min(...cells.map((cell) => cell.left)) + 3,
      right: Math.max(...cells.map((cell) => cell.right)) - 3,
    };
  };
  const tileAt = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<HTMLElement>("[data-tile]")
      : null;
  // When the pointer or focus leaves a tile, a selected certification (one whose details were
  // opened) gets its own arrows back, until the poster's background is clicked.
  const restHover = () => {
    const selected = tiles.find((tile) =>
      tile.classList.contains("is-selected"),
    );
    if (selected && !selected.hidden) {
      if (hovered !== selected) {
        clearHover();
        hoverTile(selected);
      }
    } else if (hovered) clearHover();
  };
  poster.addEventListener("pointerover", (event) => {
    const tile = tileAt(event.target);
    if (tile) hoverTile(tile);
    else restHover();
  });
  poster.addEventListener("pointerleave", restHover);
  poster.addEventListener("focusin", (event) => {
    const tile = tileAt(event.target);
    if (tile) hoverTile(tile);
  });
  poster.addEventListener("focusout", (event) => {
    if (!tileAt(event.relatedTarget)) restHover();
  });

  // Once the details are closed, the selected certification shows its arrows.
  dialog.addEventListener("close", () => restHover());
  const openTile = (tile: HTMLElement) => {
    const template = tile.querySelector<HTMLTemplateElement>(
      "template[data-tile-details]",
    );
    const title = dialog.querySelector<HTMLElement>("[data-dialog-title]")!;
    const body = dialog.querySelector<HTMLElement>("[data-dialog-body]")!;
    title.textContent =
      tile.querySelector("[data-tile-open]")?.textContent?.trim() ?? "";
    body.replaceChildren(template ? template.content.cloneNode(true) : "");
    focusTile(tile);
    if (!hovered) restHover();
    if (!dialog.open) dialog.showModal();
  };

  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const locator = target.closest<HTMLElement>("[data-locate]");
    if (locator) {
      event.preventDefault();
      locate(locator.dataset.locate ?? "");
      return;
    }
    const shower = target.closest<HTMLElement>("[data-draft-show]");
    if (shower) {
      event.preventDefault();
      draft.hide.delete(shower.dataset.draftShow ?? "");
      update();
      return;
    }
    const control = target.closest<HTMLElement>(
      "[data-draft-plan], [data-draft-held], [data-draft-hide], [data-draft-add]",
    );
    if (control) {
      event.preventDefault();
      event.stopPropagation();
      const slug =
        control.dataset.draftAdd ??
        control.closest<HTMLElement>("[data-tile], [data-list-item]")?.dataset
          .slug ??
        "";
      if (control.matches("[data-draft-hide]")) {
        if (draft.hide.has(slug)) draft.hide.delete(slug);
        else {
          draft.hide.add(slug);
          draft.plan.delete(slug);
        }
      } else if (control.matches("[data-draft-held]")) {
        if (draft.held.has(slug)) draft.held.delete(slug);
        else {
          draft.held.add(slug);
          draft.plan.delete(slug);
          draft.hide.delete(slug);
        }
      } else if (control.matches("[data-draft-add]") || !draft.plan.has(slug)) {
        draft.plan.add(slug);
        draft.hide.delete(slug);
        draft.held.delete(slug);
      } else draft.plan.delete(slug);
      update();
      return;
    }
    const listOpener = target.closest<HTMLElement>("[data-list-open]");
    if (listOpener) {
      const tile = tileBySlug.get(
        listOpener.closest<HTMLElement>("[data-list-item]")?.dataset.slug ?? "",
      );
      if (tile) openTile(tile);
      return;
    }
    const opener = target.closest<HTMLElement>("[data-tile-open]");
    if (opener) {
      event.preventDefault();
      openTile(opener.closest<HTMLElement>("[data-tile]")!);
      return;
    }
    const jump = target.closest<HTMLElement>("[data-tile-jump]");
    if (jump?.dataset.tileJump) {
      const tile = tileBySlug.get(jump.dataset.tileJump);
      if (tile) {
        event.preventDefault();
        if (draft.hide.delete(tile.dataset.slug ?? "")) update();
        if (tile.hidden) {
          retired.checked = true;
          retiring.checked = true;
          filter();
        }
        tile.scrollIntoView({ block: "center", inline: "center" });
        openTile(tile);
      }
    }
  });

  // The address of this poster: what is planned, earned and hidden, and the areas taken off.
  // The link of the visitor's poster (planToParams in cert-poster-plan.mjs), with the target dates of
  // the planned exams only.
  const shareUrl = () => {
    const url = new URL(location.pathname, location.origin);
    const planned = new Set(
      [...draft.plan].flatMap((slug) => certs.get(slug)?.exams ?? []),
    );
    url.search = planToParams({
      ...draft,
      targets: Object.fromEntries(
        Object.entries(draft.targets).filter(([code]) => planned.has(code)),
      ),
    })
      .toString()
      // Commas and colons are fine in a query and keep the link readable.
      .replace(/%2C/g, ",")
      .replace(/%3A/g, ":");
    return url;
  };
  draftToggle.addEventListener("click", () => setEditing(!editing));
  planOnly.addEventListener("change", filter);
  for (const [box, key] of [
    [showNext, NEXT_STORE],
    [showMyPath, PATH_STORE],
  ] as const)
    box.addEventListener("change", () => {
      try {
        localStorage.setItem(key, box.checked ? "on" : "off");
      } catch {
        // Storage blocked: the choice lasts for this visit.
      }
      renderDraft();
    });
  draftPanel
    .querySelector("[data-draft-reset]")
    ?.addEventListener("click", () => {
      draft = emptyDraft();
      planOnly.checked = false;
      draftPanel
        .querySelector<HTMLElement>("[data-draft-notice]")
        ?.setAttribute("hidden", "");
      update();
    });
  const copyButton =
    draftPanel.querySelector<HTMLButtonElement>("[data-draft-copy]");
  const copyWord = () =>
    narrow.matches && typeof navigator.share === "function"
      ? "Share link"
      : "Copy link";
  const copyLabel = copyButton?.querySelector("[data-label]");
  if (copyLabel) copyLabel.textContent = copyWord();
  copyButton?.addEventListener("click", async (event) => {
    const url = shareUrl();
    const label = (event.currentTarget as HTMLElement).querySelector(
      "[data-label]",
    );
    const long = url.toString().length > LONG_LINK;
    // A phone opens its own share sheet (messages, mail, notes); a computer copies the link.
    if (narrow.matches && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "My certification poster",
          url: url.toString(),
        });
        return;
      } catch (error) {
        // Closing the share sheet is not a failure; anything else falls back to copying.
        if ((error as DOMException)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      if (label)
        label.textContent = long
          ? "Link copied (it is long: some apps may cut it off)"
          : "Link copied";
    } catch {
      window.prompt("Copy this link", url.toString());
    }
    setTimeout(
      () => {
        if (label) label.textContent = copyWord();
      },
      long ? 5000 : 2000,
    );
  });

  // A plan handed over in the address replaces the saved one; the saved one can be kept instead.
  const params = new URLSearchParams(location.search);
  const handed = PLAN_PARAMS;
  // The undo history starts after the link is read.
  const forgetHistory = () => {
    undoStack.length = 0;
    lastSaved = serialize(draft);
    showUndo(null);
  };
  const arrivedWithPlan = handed.some((name) => params.has(name));
  if (arrivedWithPlan) {
    const previous = draft;
    // planFromParams (cert-poster-plan.mjs) reads the plan; an older link's areas become hidden ones.
    const { areas, ...linked } = planFromParams(params, certs);
    draft = linked;
    for (const id of cleanAreas(areas)) setArea(id, true);
    for (const slug of [...draft.plan, ...draft.held]) draft.hide.delete(slug);
    planOnly.checked = advanced && draft.plan.size > 0;
    const notice = draftPanel.querySelector<HTMLElement>(
      "[data-draft-notice]",
    )!;
    const text = notice.querySelector("[data-draft-notice-text]");
    if (text)
      text.textContent = `This link opened a poster with ${draft.plan.size} planned certification${draft.plan.size === 1 ? "" : "s"}${draft.held.size ? ` and ${draft.held.size} you already have` : ""}.`;
    const undo = notice.querySelector<HTMLElement>("[data-draft-undo]")!;
    undo.hidden = isEmpty(previous);
    notice.hidden = false;
    undo.addEventListener("click", () => {
      draft = previous;
      planOnly.checked = false;
      notice.hidden = true;
      update();
    });
    save();
    forgetHistory();
    for (const name of handed) params.delete(name);
    const rest = params.toString();
    history.replaceState(
      history.state,
      "",
      `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`,
    );
  }
  dialog
    .querySelector("[data-dialog-close]")
    ?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  // Closing keeps the path lit until the next click on the poster's background.
  poster.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("[data-tile]")) return;
    clearFocus();
    clearHover();
  });

  // The poster is scaled to fit the page column, or the window in full screen. The zoom buttons
  // enlarge it in steps up to its real size; beyond the fitted size it scrolls sideways.
  const scroller = root.querySelector<HTMLElement>("[data-poster-scroll]");
  const hint = root.querySelector<HTMLElement>("[data-poster-hint]");
  const zoomLabel = root.querySelector<HTMLElement>("[data-zoom-label]");
  const STEPS = [0.5, 0.65, 0.8, 1];
  let level: number | null = null; // null: fitted
  let fitted = 1;
  // What scrolls the poster: the full-screen view itself, or the strip around the poster.
  const scrollBox = () =>
    root.classList.contains("is-fullscreen") ? root : (scroller ?? root);
  const fit = () => {
    clearHover();
    refit = fit;
    poster.style.zoom = "";
    placeBridges();
    const room = root.classList.contains("is-fullscreen")
      ? root.clientWidth - 24
      : (scroller?.clientWidth ?? root.clientWidth);
    fitted = Math.min(1, room / poster.scrollWidth);
    if (level !== null && level <= fitted + 0.01) level = null;
    const scale = level ?? fitted;
    poster.style.zoom = String(scale);
    restHover();
    schedulePath();
    if (zoomLabel)
      zoomLabel.textContent =
        level === null
          ? `Fit · ${Math.round(fitted * 100)}%`
          : `${Math.round(scale * 100)}%`;
    if (hint) hint.hidden = level === null;
    // A poster bigger than its room can be dragged around with the mouse.
    const box = scrollBox();
    root.classList.toggle(
      "can-pan",
      box.scrollWidth > box.clientWidth + 1 ||
        (root.classList.contains("is-fullscreen") &&
          box.scrollHeight > box.clientHeight + 1),
    );
    root
      .querySelector<HTMLButtonElement>('[data-poster-zoom="out"]')
      ?.toggleAttribute("disabled", level === null);
    root
      .querySelector<HTMLButtonElement>('[data-poster-zoom="in"]')
      ?.toggleAttribute("disabled", scale >= 1);
  };
  // Zooms to a level (null: fitted), keeping the point under the pointer (or the middle of the
  // view) where it is.
  const zoomTo = (next: number | null, anchor?: { x: number; y: number }) => {
    const box = scrollBox();
    const view = box.getBoundingClientRect();
    const x = anchor?.x ?? view.left + box.clientWidth / 2;
    const y = anchor?.y ?? view.top + box.clientHeight / 2;
    const before = poster.getBoundingClientRect();
    const scaleBefore = level ?? fitted;
    const px = (x - before.left) / scaleBefore;
    const py = (y - before.top) / scaleBefore;
    level = next;
    fit();
    const after = poster.getBoundingClientRect();
    const scaleAfter = level ?? fitted;
    box.scrollLeft += after.left + px * scaleAfter - x;
    box.scrollTop += after.top + py * scaleAfter - y;
  };
  const stepZoom = (step: string | undefined) => {
    const current = level ?? fitted;
    if (step === "fit") return zoomTo(null);
    if (step === "in")
      return zoomTo(STEPS.find((value) => value > current + 0.01) ?? 1);
    const smaller = [...STEPS]
      .reverse()
      .find((value) => value < current - 0.01);
    zoomTo(smaller === undefined || smaller <= fitted ? null : smaller);
  };
  root.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-poster-zoom]",
    );
    if (button) stepZoom(button.dataset.posterZoom);
  });
  // + and - zoom in and out and 0 fits, while the poster is shown and no field has the focus;
  // Ctrl (or a pinch on a touchpad) with the wheel zooms smoothly around the pointer.
  document.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement;
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      dialog.open ||
      poster.offsetParent === null ||
      target.closest("input, textarea, select, [contenteditable]")
    )
      return;
    const step =
      event.key === "+" || event.key === "="
        ? "in"
        : event.key === "-"
          ? "out"
          : event.key === "0"
            ? "fit"
            : null;
    if (!step) return;
    event.preventDefault();
    stepZoom(step);
  });
  let wheelDelta = 0;
  let wheelAt = { x: 0, y: 0 };
  let wheelFrame = 0;
  (scroller ?? root).addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      wheelDelta += event.deltaY;
      wheelAt = { x: event.clientX, y: event.clientY };
      if (wheelFrame) return;
      wheelFrame = requestAnimationFrame(() => {
        wheelFrame = 0;
        const next = Math.min(
          1,
          (level ?? fitted) * Math.exp(-wheelDelta * 0.0025),
        );
        wheelDelta = 0;
        zoomTo(next <= fitted + 0.01 ? null : next, wheelAt);
      });
    },
    { passive: false },
  );
  // Dragging the poster with the mouse moves it around when it is bigger than its room.
  let pan: {
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
  } | null = null;
  (scroller ?? root).addEventListener("pointerdown", (event) => {
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      !root.classList.contains("can-pan") ||
      (event.target as HTMLElement).closest(
        "a, button, input, select, label, summary, textarea",
      )
    )
      return;
    const box = scrollBox();
    pan = {
      x: event.clientX,
      y: event.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    };
  });
  (scroller ?? root).addEventListener("selectstart", (event) => {
    if (pan) event.preventDefault();
  });
  window.addEventListener("pointermove", (event) => {
    if (!pan) return;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 5) return;
    if (!pan.moved) {
      pan.moved = true;
      root.classList.add("is-panning");
      window.getSelection()?.removeAllRanges();
      clearHover();
    }
    event.preventDefault();
    const box = scrollBox();
    box.scrollLeft = pan.left - dx;
    box.scrollTop = pan.top - dy;
  });
  window.addEventListener("pointerup", () => {
    if (!pan) return;
    if (pan.moved) {
      // The click that ends a drag selects nothing.
      window.addEventListener(
        "click",
        (event) => {
          event.stopPropagation();
          event.preventDefault();
        },
        { capture: true, once: true },
      );
      setTimeout(() => root.classList.remove("is-panning"), 0);
    }
    pan = null;
  });
  const setFullscreen = (on: boolean) => {
    root.classList.toggle("is-fullscreen", on);
    document.documentElement.style.overflow = on ? "hidden" : "";
    if (fullscreen) {
      fullscreen.setAttribute("aria-pressed", String(on));
      const label = fullscreen.querySelector("[data-label]");
      if (label) label.textContent = on ? "Exit full screen" : "Full screen";
    }
    fit();
  };
  fullscreen?.addEventListener("click", () =>
    setFullscreen(!root.classList.contains("is-fullscreen")),
  );
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !dialog.open &&
      root.classList.contains("is-fullscreen")
    )
      setFullscreen(false);
  });
  // While the cookie banner is up, the full-screen poster keeps room under it, so its bottom row
  // can be scrolled above the banner instead of staying behind it.
  const consent = document.getElementById("cookie-consent-banner");
  const consentRoom = () => {
    const shown =
      consent !== null &&
      consent.style.visibility !== "hidden" &&
      getComputedStyle(consent).visibility !== "hidden";
    root.style.setProperty(
      "--consent-room",
      shown ? `${consent!.offsetHeight}px` : "0px",
    );
  };
  if (consent) {
    new MutationObserver(consentRoom).observe(consent, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });
    new ResizeObserver(consentRoom).observe(consent);
    consentRoom();
  }
  // Refit whenever the room for the poster changes (window, sidebar, full screen).
  new ResizeObserver(() => fit()).observe(scroller ?? root);
  // "About this poster" leaves full screen for the page around the poster (its introduction).
  root.querySelector("[data-poster-about]")?.addEventListener("click", () => {
    setFullscreen(false);
    window.scrollTo({ top: 0 });
  });
  // The explanations (the introduction and the legend) can be taken off the poster: on the page,
  // in print and in the downloads, which copy the poster as it is. Kept in the browser.
  const EXPLAIN_STORE = "msfthub.certPoster.explanations";
  const explain = root.querySelector<HTMLButtonElement>(
    "[data-poster-explain]",
  );
  const showExplanations = (on: boolean) => {
    for (const element of poster.querySelectorAll<HTMLElement>(
      "[data-explanation]",
    ))
      element.hidden = !on;
    if (explain) {
      explain.setAttribute("aria-pressed", String(on));
      const label = explain.querySelector("[data-label]");
      if (label)
        label.textContent = on ? "Hide explanations" : "Show explanations";
      explain
        .querySelector('[data-explain-icon="hide"]')
        ?.classList.toggle("hidden", !on);
      explain
        .querySelector('[data-explain-icon="show"]')
        ?.classList.toggle("hidden", on);
    }
  };
  // The simple view always shows them: it has no button to bring them back.
  const restoreExplanations = () => {
    try {
      showExplanations(
        !advanced || localStorage.getItem(EXPLAIN_STORE) !== "hidden",
      );
    } catch {
      showExplanations(true);
    }
  };
  restoreExplanations();
  explain?.addEventListener("click", () => {
    const on = explain.getAttribute("aria-pressed") !== "true";
    showExplanations(on);
    try {
      if (on) localStorage.removeItem(EXPLAIN_STORE);
      else localStorage.setItem(EXPLAIN_STORE, "hidden");
    } catch {
      // Private browsing without storage: the choice lasts for this visit.
    }
    fit();
  });
  // Downloads: the poster as the visitor sees it (planned, earned, hidden certifications and the
  // areas taken off), without the editing controls and hover lines. The PDF goes through the
  // browser's print dialog, scaled to a landscape page; the HTML file is a page of its own with
  // the poster's styles, which opens offline.
  const download = root.querySelector<HTMLDetailsElement>(
    "[data-poster-download]",
  );
  const printPlan = root.querySelector<HTMLElement>("[data-print-plan]")!;
  const fillPrintPlan = () => {
    const exams = draftPanel.querySelector("[data-draft-exams]");
    const earned = draftPanel.querySelector("[data-draft-earned-list]");
    printPlan.querySelector("[data-print-plan-exams]")!.innerHTML = draft.plan
      .size
      ? (exams?.innerHTML ?? "")
      : "";
    printPlan.querySelector<HTMLElement>(
      "[data-print-plan-exams-block]",
    )!.hidden = !draft.plan.size;
    // A printed plan shows each target date as text, and nothing for an exam without one.
    for (const input of printPlan.querySelectorAll<HTMLInputElement>(
      "input[data-target]",
    )) {
      const date = draft.targets[input.dataset.target ?? ""];
      if (!date) {
        input.remove();
        continue;
      }
      const text = document.createElement("span");
      text.className = "cert-plan-target";
      text.textContent = `Target: ${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}`;
      input.replaceWith(text);
    }
    printPlan.querySelector("[data-print-plan-earned]")!.innerHTML = draft.held
      .size
      ? (earned?.innerHTML ?? "")
      : "";
    printPlan.querySelector<HTMLElement>(
      "[data-print-plan-earned-block]",
    )!.hidden = !draft.held.size;
    const nextBlock =
      draftPanel.querySelector<HTMLElement>("[data-draft-next]")!;
    printPlan.querySelector("[data-print-plan-next]")!.innerHTML =
      nextBlock.hidden
        ? ""
        : (nextBlock.querySelector("[data-draft-next-groups]")?.innerHTML ??
          "");
    // the printed poster and the downloads show "More options" opened
    printPlan
      .querySelectorAll<HTMLDetailsElement>("[data-print-plan-next] details")
      .forEach((box) => (box.open = true));
    printPlan.querySelector<HTMLElement>(
      "[data-print-plan-next-block]",
    )!.hidden = nextBlock.hidden;
    printPlan.hidden = !draft.plan.size && !draft.held.size;
  };
  const CLEAN_CLASSES = [
    "is-located",
    "is-hovered",
    "is-linked",
    "is-replacement-linked",
    "is-selected",
    "is-related",
    "is-dimmed",
    "has-hover",
    "has-focus",
  ];
  // The downloaded page (and the PDF, which is printed from it): the visitor's poster without the
  // edit controls, hidden certifications and hidden areas, in the colours they picked, on one
  // page the size of the poster when printed.
  type Parts = { poster: boolean; plan: boolean; next: boolean };
  const posterHtml = (
    theme: "light" | "dark",
    parts: Parts = { poster: true, plan: true, next: true },
  ) => {
    // Editing done first, so the areas taken off leave the poster that is saved.
    if (editing) setEditing(false);
    fillPrintPlan();
    const wrap = document.createElement("div");
    for (const attribute of root.attributes)
      if (attribute.name.startsWith("data-astro-cid"))
        wrap.setAttribute(attribute.name, attribute.value);
    wrap.className = `cert-poster-wrap cert-poster-sheet not-prose show-poster${parts.poster ? "" : " is-plan-only"}`;
    // Copied at full size and in view (a phone shows the list), so the tiles between two columns and
    // the plan's arrows are placed for the size they are saved at; then put back.
    const listed = !root.classList.contains("show-poster");
    root.classList.add("show-poster");
    poster.style.zoom = "";
    placeBridges();
    drawPath();
    const copy = scroller!.cloneNode(true) as HTMLElement;
    if (listed) root.classList.remove("show-poster");
    fit();
    copy
      .querySelectorAll("[hidden], .is-removed, [data-poster-links-paths]")
      .forEach((element) => element.remove());
    copy
      .querySelectorAll(".cert-draft-controls")
      .forEach((element) => element.remove());
    for (const element of [copy, ...copy.querySelectorAll<HTMLElement>("*")])
      element.classList.remove(...CLEAN_CLASSES);
    const copyPoster = copy.querySelector<HTMLElement>(".cert-poster");
    copyPoster?.style.removeProperty("zoom");
    copy.removeAttribute("tabindex");
    for (const link of copy.querySelectorAll<HTMLAnchorElement>("a[href]"))
      link.setAttribute("href", link.href);
    if (parts.poster) wrap.append(copy);
    // The plan and the next steps, as far as the visitor chose them.
    const plan = printPlan.cloneNode(true) as HTMLElement;
    if (!parts.plan)
      plan
        .querySelectorAll(
          "[data-print-plan-exams-block], [data-print-plan-earned-block]",
        )
        .forEach((element) => element.remove());
    if (!parts.next)
      plan.querySelector("[data-print-plan-next-block]")?.remove();
    plan.querySelectorAll("[hidden]").forEach((element) => element.remove());
    if (
      !printPlan.hidden &&
      plan.querySelector(
        "[data-print-plan-exams-block], [data-print-plan-earned-block], [data-print-plan-next-block]",
      )
    ) {
      plan.removeAttribute("hidden");
      if (!parts.plan) {
        const heading = plan.querySelector("h2");
        if (heading) heading.textContent = "My next steps";
      }
      for (const link of plan.querySelectorAll<HTMLAnchorElement>("a[href]"))
        link.setAttribute("href", link.href);
      wrap.append(plan);
    }
    // Every rule of the page, with @import first (it only works there) and site addresses made
    // absolute, so the file finds the fonts when it is opened elsewhere.
    const imports: string[] = [];
    const rules: string[] = [];
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules)
          (rule instanceof CSSImportRule ? imports : rules).push(rule.cssText);
      } catch {
        // A sheet from another site that the browser does not let the page read.
      }
    }
    const css = [...imports, ...rules]
      .join("\n")
      .replace(/url\((["']?)\/(?!\/)/g, `url($1${location.origin}/`);
    const escape = (text: string) =>
      text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const link = shareUrl().toString();
    const title = parts.poster
      ? "My certification poster"
      : parts.plan
        ? "My certification plan"
        : "My next steps";
    const day = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const fitScript = `(() => {
const html = document.documentElement;
const poster = document.querySelector(".cert-poster");
const sheet = document.querySelector(".cert-poster-sheet");
const pageSize = document.getElementById("page-size");
const themeButton = document.querySelector("[data-theme-switch]");
// One page as big as the poster (and the plan under it), so the PDF is the whole poster.
// The path of the plan, moved with its tiles: each point follows the tile it belongs to.
const roundedPath = (points) => {
  let d = "M " + points[0][0] + " " + points[0][1];
  for (let index = 1; index < points.length; index++) {
    const [x, y] = points[index];
    const next = points[index + 1];
    if (!next) {
      d += " L " + x + " " + y;
      break;
    }
    const [px, py] = points[index - 1];
    const inLength = Math.hypot(x - px, y - py) || 1;
    const outLength = Math.hypot(next[0] - x, next[1] - y) || 1;
    const r = Math.min(6, inLength / 2, outLength / 2);
    d += " L " + (x - ((x - px) / inLength) * r) + " " + (y - ((y - py) / inLength) * r) +
      " Q " + x + " " + y + " " + (x + ((next[0] - x) / outLength) * r) + " " + (y + ((next[1] - y) / outLength) * r);
  }
  return d;
};
const relink = () => {
  if (!poster) return;
  const origin = poster.getBoundingClientRect();
  const at = (element) => {
    const box = element.getBoundingClientRect();
    return [box.left - origin.left, box.top - origin.top];
  };
  for (const path of document.querySelectorAll("[data-poster-path] path[data-points]")) {
    const from = document.getElementById(path.dataset.from);
    const to = document.getElementById(path.dataset.to);
    if (!from || !to) continue;
    const [fromLeft, fromTop] = at(from);
    const [toLeft, toTop] = at(to);
    const [oldFromLeft, oldFromTop] = path.dataset.f.split(",").map(Number);
    const [oldToLeft, oldToTop] = path.dataset.t.split(",").map(Number);
    const points = JSON.parse(path.dataset.points).map(([x, y, tile]) =>
      tile === "f"
        ? [x + fromLeft - oldFromLeft, y + fromTop - oldFromTop]
        : [x + toLeft - oldToLeft, y + toTop - oldToTop],
    );
    path.setAttribute("d", roundedPath(points));
  }
};
const size = () => {
  if (poster) poster.style.zoom = "1";
  relink();
  // The exact size, rounded up with a few pixels to spare: a page even a fraction of a pixel
  // shorter than the sheet sends its last line to a second page.
  const box = sheet.getBoundingClientRect();
  const width = Math.ceil(Math.max(sheet.scrollWidth, box.width)) + 4;
  const height = Math.ceil(Math.max(sheet.scrollHeight, box.height)) + 4;
  pageSize.textContent = "@page { size: " + width + "px " + height + "px; margin: 0; }";
};
const fit = () => {
  if (!poster) return;
  poster.style.zoom = "1";
  poster.style.zoom = String(Math.max(0.1, Math.min(1, (html.clientWidth - 48) / poster.scrollWidth)));
};
const label = () => {
  themeButton.textContent = html.classList.contains("dark") ? "Light colours" : "Dark colours";
};
themeButton.addEventListener("click", () => {
  html.classList.toggle("dark");
  label();
});
document.querySelector("[data-print]").addEventListener("click", () => print());
addEventListener("resize", fit);
addEventListener("beforeprint", size);
addEventListener("afterprint", fit);
size();
label();
fit();
document.fonts.ready.then(() => {
  size();
  fit();
});
})();`;
    return `<!doctype html>
<html lang="en" class="${theme === "dark" ? "dark" : ""}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${css.replace(/<\/style/gi, "<\\/style")}</style>
<style>
html { background: #eef2f6; color: #0f172a; }
html.dark { background: #0e0f11; color: #e5e7eb; color-scheme: dark; }
body { margin: 0; padding: 24px; }
.cert-download-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0 0 16px; font: 14px/1.5 "IBM Plex Sans", system-ui, sans-serif; }
.cert-download-head h1 { margin: 0; font-family: inherit; font-size: 20px; font-weight: 600; }
.cert-download-head p { flex: 1 1 24rem; margin: 0; }
.cert-download-head a { color: inherit; }
.cert-download-head button { padding: 6px 12px; border: 1px solid currentColor; border-radius: 8px; background: none; color: inherit; font: inherit; cursor: pointer; }
.cert-poster-sheet { width: max-content; }
.cert-poster-sheet.is-plan-only { width: min(100%, 60rem); }
.cert-poster-sheet.is-plan-only .cert-print-plan { border-radius: 1rem; }
.cert-poster-scroll { overflow: visible !important; border-radius: 1rem; }
.cert-poster-sheet, .cert-poster-sheet * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.cert-poster-sheet .cert-print-plan.cert-print-plan { display: block !important; margin: 0; padding: 16px 24px 20px; background: #e6ebf1; color: #0f172a; }
html.dark .cert-poster-sheet .cert-print-plan.cert-print-plan { background: #17181b; color: #ececec; }
.cert-print-plan a { color: inherit; }
@media print {
  html, html.dark { background: none; }
  body { padding: 0; }
  .cert-download-head { display: none; }
  .cert-poster-sheet .cert-poster.cert-poster { zoom: 1 !important; border-radius: 0 !important; }
  .cert-poster-scroll { border-radius: 0; }
}
</style>
<style id="page-size"></style>
</head>
<body>
<header class="cert-download-head">
<h1>${title}</h1>
<p>Made with the Certification Poster of the Microsoft Certification Hub on ${escape(day)}. <a href="${escape(link)}">Open it there again</a> to change it. For a PDF of all of it on one page, choose Save as PDF as the destination in the print dialog.</p>
<button type="button" data-theme-switch>Dark colours</button>
<button type="button" data-print>Print or save as PDF</button>
</header>
${wrap.outerHTML}
<script>${fitScript}<\/script>
</body>
</html>`;
  };
  // A checklist of the plan on ordinary paper: what is earned, each path's exams to tick off with
  // their target date and status, and the next steps; printed from a hidden frame.
  const escapeHtml = (text: string) =>
    text.replace(
      /[&<>"]/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
    );
  const checklistHtml = () => {
    const columnIds = colheads.map((head) => head.dataset.column ?? "");
    const columnName = (id: string) =>
      colheads
        .find((head) => head.dataset.column === id)
        ?.textContent?.trim() ?? id;
    const paths = planExams({
      certs,
      plan: draft.plan,
      order: draft.order,
      columns: columnIds,
    });
    const progress = planProgress({
      certs,
      plan: draft.plan,
      held: draft.held,
    });
    const date = (value: string) =>
      new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
    const name = (slug: string) => escapeHtml(certs.get(slug)?.name ?? slug);
    const held = [...draft.held].filter((slug) => certs.has(slug));
    // Each next step once, under the first stage that names it.
    const listed = new Set([...draft.plan, ...draft.held]);
    const steps = pathOf().sections.flatMap((section) =>
      section.stages
        .map((stage) => ({
          sources: section.sources,
          label: stage.label,
          slugs: stage.slugs.filter(
            (slug) => !listed.has(slug) && Boolean(listed.add(slug)),
          ),
        }))
        .filter((stage) => stage.slugs.length),
    );
    const link = shareUrl().toString();
    const body = [
      `<h1>My certification checklist</h1>`,
      `<p class="meta">${escapeHtml(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))} · ${progress.earned} of ${progress.total} planned certifications earned</p>`,
      held.length
        ? `<h2>Already earned</h2><ul class="done">${held.map((slug) => `<li><span class="box">✓</span>${name(slug)}</li>`).join("")}</ul>`
        : "",
      ...paths.map(
        ({ column, exams }) =>
          `<h2>${escapeHtml(columnName(column))}</h2><ol>${exams
            .map(({ code, slug }) => {
              const exam = examNameOf(code);
              const badges = examBadges(examInfo[code]).map((badge) =>
                escapeHtml(badge.text),
              );
              const target = draft.targets[code];
              return `<li><span class="box"></span><div><strong>${escapeHtml(code)}${exam ? `: ${escapeHtml(exam)}` : ""}</strong><span class="sub">For ${name(slug)}</span><span class="sub">Target date: ${target ? escapeHtml(date(target)) : "____________"}</span>${badges.length ? `<span class="sub note">${badges.join(" · ")}</span>` : ""}</div></li>`;
            })
            .join("")}</ol>`,
      ),
      steps.length
        ? `<h2>Next steps to consider</h2><ul class="next">${steps
            .map(
              (stage) =>
                `<li><span class="sub">After ${stage.sources.length === 1 ? name(stage.sources[0]) : stage.sources.map((slug) => escapeHtml((certs.get(slug)?.exams ?? [slug]).join(", "))).join(" + ")}${stage.label ? ` · ${escapeHtml(stage.label)}` : ""}</span>${stage.slugs
                  .map(
                    (slug) =>
                      `<span class="opt"><span class="box"></span>${name(slug)} (${escapeHtml((certs.get(slug)?.exams ?? []).join(", "))})</span>`,
                  )
                  .join("")}</li>`,
            )
            .join("")}</ul>`
        : "",
      `<p class="foot">Your plan on the Certification Poster: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    ].join("");
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My certification checklist</title><style>
@page { margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #111827; font: 11pt/1.4 system-ui, "Segoe UI", sans-serif; }
h1 { margin: 0 0 2pt; font-size: 18pt; }
h2 { margin: 14pt 0 4pt; padding-bottom: 2pt; border-bottom: 1pt solid #cbd5e1; font-size: 12pt; break-after: avoid; }
.meta { margin: 0; color: #4b5563; }
ol, ul { margin: 0; padding: 0; list-style: none; }
li { display: flex; gap: 8pt; padding: 4pt 0; break-inside: avoid; }
.box { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 11pt; height: 11pt; margin-top: 2pt; border: 1pt solid #374151; border-radius: 2pt; font-size: 8pt; }
.done li { color: #374151; }
.sub { display: block; color: #4b5563; font-size: 9.5pt; }
.note { color: #92400e; }
.next li { display: block; }
.opt { display: flex; gap: 8pt; margin: 3pt 0 0 0; }
.foot { margin-top: 16pt; color: #4b5563; font-size: 9pt; word-break: break-all; }
a { color: inherit; }
</style></head><body>${body}</body></html>`;
  };
  const printChecklist = () => {
    const frame = document.createElement("iframe");
    frame.className = "cert-print-frame";
    frame.setAttribute("aria-hidden", "true");
    frame.addEventListener("load", () => {
      const view = frame.contentWindow;
      if (!view) return;
      view.addEventListener("afterprint", () =>
        setTimeout(() => frame.remove(), 100),
      );
      view.focus();
      view.print();
    });
    frame.srcdoc = checklistHtml();
    document.body.append(frame);
  };
  draftPanel
    .querySelector("[data-draft-checklist]")
    ?.addEventListener("click", printChecklist);
  // The poster as a picture: the downloaded page laid out in a hidden frame, then drawn through an SVG
  // image. Such an image loads nothing from the network, so the fonts are put into it first.
  const embeddedFonts = async (css: string) => {
    const address = css.match(
      /@import (?:url\()?["']?(https:\/\/fonts\.googleapis\.com[^"')]+)/,
    )?.[1];
    if (!address) return "";
    try {
      const sheet = await (await fetch(address)).text();
      // The Latin faces only: the poster is in English.
      const faces = [
        ...sheet.matchAll(/\/\* latin \*\/\s*(@font-face\s*\{[^}]*\})/g),
      ].map((match) => match[1]);
      return (
        await Promise.all(
          faces.map(async (face) => {
            const file = face.match(/url\(([^)]+)\)/)?.[1];
            if (!file) return "";
            const blob = await (await fetch(file.replace(/["']/g, ""))).blob();
            const data = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            });
            return face.replace(/url\([^)]+\)/, `url("${data}")`);
          }),
        )
      ).join("\n");
    } catch {
      return ""; // Offline or blocked: the browser's own font.
    }
  };
  const posterPng = async (theme: "light" | "dark", parts: Parts) => {
    const frame = document.createElement("iframe");
    frame.className = "cert-print-frame";
    frame.setAttribute("aria-hidden", "true");
    // As wide as a big screen, so a phone gets the same picture.
    frame.style.width = "2800px";
    frame.style.height = "2000px";
    try {
      await new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
        frame.srcdoc = posterHtml(theme, parts);
        document.body.append(frame);
      });
      const view = frame.contentWindow!;
      const page = frame.contentDocument!;
      await page.fonts.ready;
      page.querySelector(".cert-download-head")?.remove();
      // The page's own script puts the poster at full size with its arrows in place.
      view.dispatchEvent(new Event("beforeprint"));
      const box = page
        .querySelector(".cert-poster-sheet")!
        .getBoundingClientRect();
      const margin = 24;
      const width = Math.ceil(box.width) + margin * 2;
      const height = Math.ceil(box.height) + margin * 2;
      const styles = [...page.querySelectorAll("style")];
      const fonts = await embeddedFonts(
        styles.map((style) => style.textContent).join("\n"),
      );
      for (const style of styles)
        style.textContent = (style.textContent ?? "").replace(
          /@import [^;]+;/g,
          "",
        );
      const faces = page.createElement("style");
      faces.textContent = fonts;
      page.head.prepend(faces);
      page.querySelectorAll("script").forEach((script) => script.remove());
      const markup = new XMLSerializer().serializeToString(
        page.documentElement,
      );
      for (const scale of pngScales(width, height)) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(width * scale);
        canvas.height = Math.floor(height * scale);
        const context = canvas.getContext("2d");
        if (!context) continue;
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">${markup}</foreignObject></svg>`,
        )}`;
        await image.decode();
        context.fillStyle = theme === "dark" ? "#0e0f11" : "#eef2f6";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0);
        // A canvas bigger than the browser allows stays empty.
        if (!context.getImageData(2, 2, 1, 1).data[3]) continue;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (blob) return blob;
      }
      throw new Error("This browser cannot make a picture of this size.");
    } finally {
      frame.remove();
    }
  };
  const saveFile = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pngStatus = download?.querySelector<HTMLElement>("[data-png-status]");
  let makingPng = false;
  const savePng = async (theme: "light" | "dark", parts: Parts) => {
    if (makingPng) return;
    makingPng = true;
    // The menu stays open to say what is happening: a big picture takes a few seconds.
    if (pngStatus) pngStatus.textContent = "Making the picture...";
    try {
      saveFile(await posterPng(theme, parts), "certification-poster.png");
      if (pngStatus) pngStatus.textContent = "";
      if (download) download.open = false;
    } catch {
      if (pngStatus)
        pngStatus.textContent =
          "Your browser could not make the picture. Try PDF or the HTML file.";
    } finally {
      makingPng = false;
    }
  };
  download?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-download]",
    );
    if (!button) return;
    if (button.dataset.download === "checklist") {
      download.open = false;
      printChecklist();
      return;
    }
    const parts = chosenParts();
    if (!parts.poster && !parts.plan && !parts.next) return;
    if (button.dataset.download !== "png") download.open = false;
    const theme =
      download.querySelector<HTMLInputElement>(
        '[name="download-theme"]:checked',
      )?.value === "dark"
        ? "dark"
        : "light";
    if (button.dataset.download === "png") {
      void savePng(theme, parts);
      return;
    }
    if (button.dataset.download === "pdf") {
      // Printed from a frame holding the downloaded page: the dialog shows only the poster.
      const frame = document.createElement("iframe");
      frame.className = "cert-print-frame";
      frame.setAttribute("aria-hidden", "true");
      frame.addEventListener("load", () => {
        const view = frame.contentWindow;
        if (!view) return;
        view.addEventListener("afterprint", () =>
          setTimeout(() => frame.remove(), 100),
        );
        // Give the fonts a moment, then print.
        (view.document.fonts?.ready ?? Promise.resolve()).then(() => {
          view.focus();
          view.print();
        });
      });
      frame.srcdoc = posterHtml(theme, parts);
      document.body.append(frame);
      return;
    }
    saveFile(
      new Blob([posterHtml(theme, parts)], { type: "text/html" }),
      "certification-poster.html",
    );
  });
  // What goes into the download: the poster, the plan and the next steps, each by choice (kept in
  // the browser). A part with nothing in it is shown as empty and left out.
  const PARTS_STORE = "msfthub.certPoster.downloadParts";
  const partBoxes = [
    ...(download?.querySelectorAll<HTMLInputElement>(
      '[name="download-part"]',
    ) ?? []),
  ];
  try {
    const saved = JSON.parse(localStorage.getItem(PARTS_STORE) ?? "null");
    if (saved)
      for (const box of partBoxes)
        if (typeof saved[box.value] === "boolean")
          box.checked = saved[box.value];
  } catch {
    // Storage blocked or unreadable: everything is included.
  }
  const available = () => {
    fillPrintPlan();
    return {
      poster: true,
      plan: !printPlan.hidden,
      next:
        !printPlan.querySelector<HTMLElement>("[data-print-plan-next-block]")!
          .hidden && !printPlan.hidden,
    };
  };
  const chosenParts = (): Parts => {
    const has = available();
    // The simple view has no choice of parts: the poster, with the plan under it when there is one.
    if (!advanced) return has;
    const on = (value: keyof Parts) =>
      has[value] &&
      Boolean(partBoxes.find((box) => box.value === value)?.checked);
    return { poster: on("poster"), plan: on("plan"), next: on("next") };
  };
  const showParts = () => {
    const has = available();
    for (const box of partBoxes) {
      const value = box.value as keyof Parts;
      box.disabled = !has[value];
      download
        ?.querySelector<HTMLElement>(`[data-part-empty="${value}"]`)
        ?.toggleAttribute("hidden", has[value]);
    }
    const emptyNext = download?.querySelector<HTMLElement>(
      '[data-part-empty="next"]',
    );
    if (emptyNext)
      emptyNext.textContent = emptyNextStepsText({
        planned: draft.plan.size > 0 || draft.held.size > 0,
        shown: showNext.checked,
      });
    const parts = chosenParts();
    const none = !parts.poster && !parts.plan && !parts.next;
    download
      ?.querySelector<HTMLElement>("[data-part-none]")
      ?.toggleAttribute("hidden", !none);
    for (const button of download?.querySelectorAll<HTMLButtonElement>(
      "[data-download]",
    ) ?? [])
      button.disabled =
        button.dataset.download === "checklist"
          ? !draft.plan.size && !draft.held.size
          : none;
  };
  for (const box of partBoxes)
    box.addEventListener("change", () => {
      try {
        localStorage.setItem(
          PARTS_STORE,
          JSON.stringify(
            Object.fromEntries(partBoxes.map((b) => [b.value, b.checked])),
          ),
        );
      } catch {
        // Storage blocked: the choice lasts for this visit.
      }
      showParts();
    });
  // The menu opens on the colours the visitor is looking at.
  download?.addEventListener("toggle", () => {
    if (!download.open) return;
    showParts();
    const current = document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
    const radio = download.querySelector<HTMLInputElement>(
      `[name="download-theme"][value="${current}"]`,
    );
    if (radio) radio.checked = true;
  });
  document.addEventListener("click", (event) => {
    if (download?.open && !download.contains(event.target as Node))
      download.open = false;
  });
  // Small screens show the list; the switch shows the poster instead.
  const wide = window.matchMedia("(min-width: 48rem)");
  const setView = (view: "list" | "poster") => {
    root.classList.toggle("show-poster", view === "poster");
    for (const button of root.querySelectorAll<HTMLElement>(
      "[data-poster-view]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.posterView === view),
      );
    if (view === "list" && !wide.matches) setFullscreen(false);
    // Fitted to a phone the poster is too small to read: it opens at half size and scrolls.
    if (view === "poster" && !wide.matches && level === null) level = STEPS[0];
    fit();
  };
  for (const button of root.querySelectorAll<HTMLElement>("[data-poster-view]"))
    button.addEventListener("click", () =>
      setView(button.dataset.posterView === "poster" ? "poster" : "list"),
    );
  // On a wide screen the page opens on the poster in full screen; Esc or "Exit full screen" shows the
  // page around it. A small screen opens on the list.
  if (wide.matches) setFullscreen(true);

  const undo = () => {
    const previous = undoStack.pop();
    if (previous === undefined) return false;
    draft = parseDraft(previous);
    lastSaved = previous;
    showUndo(null);
    update();
    return true;
  };
  toast
    ?.querySelector("[data-undo]")
    ?.addEventListener("click", () => void undo());
  document.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z" &&
      !target.closest("input, textarea, select, [contenteditable]") &&
      undo()
    )
      event.preventDefault();
  });

  // A link to a certification (#azure-administrator) opens it.
  const openHash = () => {
    const tile = tileBySlug.get(decodeURIComponent(location.hash.slice(1)));
    if (!tile) return;
    if (tile.hidden) {
      retired.checked = true;
      retiring.checked = true;
      filter();
    }
    tile.scrollIntoView({ block: "center", inline: "center" });
    openTile(tile);
  };
  window.addEventListener("hashchange", openHash);
  filter();
  openHash();
  // On a small screen a link with a plan opens on that plan: it would otherwise sit folded under the
  // page's introduction. (A wide screen opens on the poster in full screen.)
  if (arrivedWithPlan && !wide.matches && !location.hash) {
    setFolded(false);
    draftPanel.scrollIntoView({ block: "start" });
  }
}

for (const root of document.querySelectorAll<HTMLElement>("[data-cert-poster]"))
  setUpPoster(root);
