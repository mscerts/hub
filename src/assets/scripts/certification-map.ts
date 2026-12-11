// The Certification Map's page script (CertificationMap.astro): filters, the poster's hover arrows,
// zoom and full screen, "Edit my poster" and its plan, and the downloads. The rules it applies to a
// plan are in src/utils/cert-map-plan.mjs, where the tests reach them.
import {
  LONG_LINK,
  PLAN_PARAMS,
  chipState,
  cleanDate,
  cleanOrder,
  cleanTargets,
  examBadges,
  orderWarnings,
  planProgress,
  undoMessage,
  planCalendar,
  planExams,
  planFromParams,
  planPath,
  planToParams,
  roundedPath,
  routePoints,
  vouchersForPlan,
} from "@utils/cert-map-plan.mjs";

type PlanCert = {
  slug: string;
  name: string;
  tier: string;
  exams: string[];
  prerequisites: string[];
  prerequisitesAll: boolean;
  retired: boolean;
  column: string;
};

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
  // The poster as the plan's rules see it (cert-map-plan.mjs): each certification's tier, exams,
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
        // A tile across two columns goes with the first of them.
        column:
          tile
            .closest<HTMLElement>("[data-columns]")
            ?.dataset.columns?.split(" ")[0] ?? "",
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
  const STORE = "msfthub.certMap.draft.v1";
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
    summary?: string;
    direct: boolean;
    slugs: string[];
    // Other certifications the explanation names (a prerequisite of a next step, say).
    mentioned?: string[];
  };
  type PathEdge = { from: string; to: string; next: boolean };
  const nextSteps: Record<string, NextGroup[]> = JSON.parse(
    root.dataset.nextSteps ?? "{}",
  );
  const NEXT_STORE = "msfthub.certMap.nextSteps";
  const showNext = draftPanel.querySelector<HTMLInputElement>(
    '[name="next-steps"]',
  )!;
  try {
    showNext.checked = localStorage.getItem(NEXT_STORE) !== "off";
  } catch {
    // Storage blocked: the path is shown.
  }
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
  // The path of the plan and its next steps (planPath in cert-map-plan.mjs), with what is on the
  // poster now.
  const pathOf = () =>
    showNext.checked
      ? planPath({
          certs,
          nextSteps,
          plan: draft.plan,
          held: draft.held,
          shown: (slug: string) => {
            const tile = tileBySlug.get(slug);
            return Boolean(tile) && !tile!.hidden && !draft.hide.has(slug);
          },
        })
      : {
          sections: [] as { source: string; stages: NextGroup[] }[],
          suggested: new Set<string>(),
          edges: [] as PathEdge[],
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
    // One section per certification the steps follow from ("After Azure Administrator
    // Associate · AZ-104"); in it each stage of the roadmap: its name, its explanation and the
    // certifications, each finding its tile, with + to add it to the plan.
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
      list.append(
        ...[...group.slugs, ...(group.mentioned ?? [])]
          .filter((slug) => tileBySlug.has(slug))
          .map((slug) => {
            const tile = tileBySlug.get(slug)!;
            const item = document.createElement("li");
            const chip = locateChip(tile, true);
            // What the certification is to the visitor now (chipState in cert-map-plan.mjs).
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
          }),
      );
      wrap.append(list);
      return wrap;
    };
    nextBlock.querySelector("[data-draft-next-groups]")!.replaceChildren(
      ...path.sections.map((section) => {
        const block = document.createElement("div");
        block.className = "cert-next-section";
        const source = tileBySlug.get(section.source)!;
        const codes = [
          ...source.querySelectorAll<HTMLAnchorElement>(".cert-tile-bar a"),
        ]
          .map((link) => link.textContent?.trim())
          .filter(Boolean)
          .join(", ");
        const heading = document.createElement("p");
        heading.className = "cert-next-source";
        heading.textContent = `After ${nameOf(source)}${codes ? ` · ${codes}` : ""}`;
        block.append(heading, ...section.stages.map(renderStage));
        return block;
      }),
    );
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
        `Progress: ${progress.earned} of ${progress.total} certifications earned`;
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
            item.draggable = true;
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
    // The checklist shows while editing, or while an area is off so it can come back.
    const gone = new Set(
      editing ? [] : [...knownAreas].filter((id) => areaGone(id)),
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
      // "Show retiring" off takes the retiring certifications away, except those in the plan or
      // already earned.
      const gone =
        (Boolean(element.dataset.retired) && !retired.checked) ||
        (Boolean(element.dataset.retiring) &&
          !retiring.checked &&
          !draft.plan.has(slug) &&
          !draft.held.has(slug)) ||
        (draft.hide.has(slug) && !editing);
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
    for (const group of root.querySelectorAll<HTMLElement>(
      "[data-list-row], [data-list-column]",
    ))
      group.hidden = !group.querySelector("[data-list-item]:not([hidden])");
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
      Number(!retiring.checked) +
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
        ? `${found} certification${found === 1 ? "" : "s"} match${found === 1 ? "es" : ""}${words.length ? ". Press Enter to open the first." : "."}`
        : "No certification matches.";
    }
    const posterEmpty = root.querySelector<HTMLElement>("[data-poster-empty]");
    if (posterEmpty) posterEmpty.hidden = !searching || found > 0;
    placeBridges();
    renderDraft();
  };
  toolbar.addEventListener("input", filter);
  toolbar.addEventListener("change", filter);
  // Enter in the search box brings the first match into view and opens it.
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const first = narrow.matches
      ? listItems.find((item) => !item.hidden)
      : tiles.find(
          (tile) => !tile.hidden && !tile.classList.contains("is-dimmed"),
        );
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
    const origin = poster!.getBoundingClientRect();
    const scale = origin.width ? poster!.offsetWidth / origin.width : 1;
    for (const { edge, from, to } of pairs) {
      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      path.setAttribute("class", edge.next ? "cert-path is-next" : "cert-path");
      const fromBox = boxOf(from, origin, scale);
      const toBox = boxOf(to, origin, scale);
      const points = routePoints(
        fromBox,
        toBox,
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
      );
      path.setAttribute("d", roundedPath(points));
      path.setAttribute("marker-end", "url(#cert-path-arrow)");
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
      .map((tile) => tile.closest<HTMLElement>(".cert-poster-cell"))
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
  // The link of the visitor's poster (planToParams in cert-map-plan.mjs), with the target dates of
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
  planOnly.addEventListener("change", renderDraft);
  showNext.addEventListener("change", () => {
    try {
      localStorage.setItem(NEXT_STORE, showNext.checked ? "on" : "off");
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
  if (handed.some((name) => params.has(name))) {
    const previous = draft;
    // planFromParams (cert-map-plan.mjs) reads the plan; an older link's areas become hidden ones.
    const { areas, ...linked } = planFromParams(params, certs);
    draft = linked;
    for (const id of cleanAreas(areas)) setArea(id, true);
    for (const slug of [...draft.plan, ...draft.held]) draft.hide.delete(slug);
    planOnly.checked = draft.plan.size > 0;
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
  window.addEventListener("pointermove", (event) => {
    if (!pan) return;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 5) return;
    if (!pan.moved) {
      pan.moved = true;
      root.classList.add("is-panning");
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
  const EXPLAIN_STORE = "msfthub.certMap.explanations";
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
  try {
    showExplanations(localStorage.getItem(EXPLAIN_STORE) !== "hidden");
  } catch {
    showExplanations(true);
  }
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
    const copy = scroller!.cloneNode(true) as HTMLElement;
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
<p>Made with the Certification Map of the Microsoft Certification Hub on ${escape(day)}. <a href="${escape(link)}">Open it there again</a> to change it. For a PDF of all of it on one page, choose Save as PDF as the destination in the print dialog.</p>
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
          source: section.source,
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
      `<p class="meta">${escapeHtml(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))} · ${progress.earned} of ${progress.total} certifications earned</p>`,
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
                `<li><span class="sub">After ${name(stage.source)}${stage.label ? ` · ${escapeHtml(stage.label)}` : ""}</span>${stage.slugs
                  .map(
                    (slug) =>
                      `<span class="opt"><span class="box"></span>${name(slug)} (${escapeHtml((certs.get(slug)?.exams ?? []).join(", "))})</span>`,
                  )
                  .join("")}</li>`,
            )
            .join("")}</ul>`
        : "",
      `<p class="foot">Your plan on the Certification Map: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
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
    download.open = false;
    const theme =
      download.querySelector<HTMLInputElement>(
        '[name="download-theme"]:checked',
      )?.value === "dark"
        ? "dark"
        : "light";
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
    const blob = new Blob([posterHtml(theme, parts)], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "certification-poster.html";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  // What goes into the download: the poster, the plan and the next steps, each by choice (kept in
  // the browser). A part with nothing in it is shown as empty and left out.
  const PARTS_STORE = "msfthub.certMap.downloadParts";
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
}

for (const root of document.querySelectorAll<HTMLElement>("[data-cert-poster]"))
  setUpPoster(root);
