// The Certification Poster's page script (CertificationPoster.astro): filters, the poster's hover arrows,
// zoom and full screen, "Edit my poster" and its plan, and the downloads. The rules it applies to a
// plan are in src/utils/cert-poster-plan.mjs, where the tests reach them.
import {
  LONG_LINK,
  PLAN_PARAMS,
  chipState,
  dateToKeep,
  cleanOrder,
  cleanTargets,
  examBadges,
  FIRST_DATE,
  LAST_DATE,
  emptyNote,
  linkNotice,
  foldStages,
  listedSteps,
  orderWarnings,
  planProgress,
  hasEnglishLetters,
  pngScales,
  undoMessage,
  planCalendar,
  prerequisiteNote,
  stepContext,
  planExams,
  planFromParams,
  planPath,
  planToParams,
  roundedPath,
  routePoints,
  sectionKey,
  vouchersForPlan,
  emptyNextStepsText,
  searchRank,
  searchWords,
} from "@utils/cert-poster-plan.mjs";
import {
  dependentsOf,
  drawnSteps,
  foldForest,
  planForest,
} from "@utils/cert-poster-diagram.mjs";
import { posterScaler, sheetScale } from "@utils/cert-poster-scale.mjs";
import scaleSource from "@utils/cert-poster-scale.mjs?raw";
import { storedText, storeText } from "@utils/browser-storage.mjs";
import { ignoreStrayClicks } from "@utils/double-click.mjs";
import { setUpDiagram, type DiagramCell } from "./certification-diagram";
import { dragToScroll } from "./drag-to-scroll";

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

/** Whether a key press is meant for a field. An extension's may come without an element. */
const inField = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable]") !== null;

/** Saves a file the page has made. */
function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Not at once: a phone first asks whether to download, and reads the file only after the answer.
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}

function setUpPoster(root: HTMLElement) {
  // The browser shows nothing before this function is done, so the cover over the opening page can go.
  document.querySelector("[data-poster-cover]")?.setAttribute("hidden", "");
  const toolbar = root.querySelector<HTMLElement>("[data-poster-toolbar]");
  const poster = root.querySelector<HTMLElement>(".cert-poster");
  const dialog = root.querySelector<HTMLDialogElement>("[data-poster-dialog]");
  const fullscreen = root.querySelector<HTMLButtonElement>(
    "[data-poster-fullscreen]",
  );
  if (!toolbar || !poster || !dialog) return;
  ignoreStrayClicks(root);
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
    // The summary for one certification and the one for several (stageLead in cert-roadmap-nav.mjs).
    leads?: string[];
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
  // The "After ..." sections whose "More options" box the visitor opened, kept across redraws, and the
  // certifications whose box in the diagram they opened.
  const openMore = new Set<string>();
  const openBranches = new Set<string>();
  const nextSteps: Record<string, NextGroup[]> = JSON.parse(
    root.dataset.nextSteps ?? "{}",
  );
  const NEXT_STORE = "msfthub.certPoster.nextSteps";
  // How the panel shows the next steps: as lists by stage, or as a diagram (kept in the browser).
  const NEXT_VIEW_STORE = "msfthub.certPoster.nextView";
  let nextView: "list" | "diagram" =
    storedText(NEXT_VIEW_STORE) === "list" ? "list" : "diagram";
  const applyNextView = () => {
    const block = draftPanel.querySelector<HTMLElement>("[data-draft-next]");
    if (!block) return;
    block.querySelector<HTMLElement>("[data-draft-next-groups]")!.hidden =
      nextView !== "list";
    block.querySelector<HTMLElement>("[data-draft-next-tree]")!.hidden =
      nextView !== "diagram";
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
  // As they were left. They stay as they are when nothing is kept, which is also so while storage is blocked.
  const setSwitches = () => {
    for (const [box, key] of [
      [showNext, NEXT_STORE],
      [showMyPath, PATH_STORE],
    ] as const) {
      const kept = storedText(key);
      if (kept) box.checked = kept !== "off";
    }
  };
  setSwitches();
  // The simple view (the default) shows the poster, the search and the download; advanced mode adds the
  // filters, hiding, next steps, dates and the rest of the planning tools. Kept in the browser.
  const ADVANCED_STORE = "msfthub.certPoster.advanced";
  let advanced = storedText(ADVANCED_STORE) === "on";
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
  /** The name of a column of the poster, as its heading has it. */
  const columnName = (id: string) =>
    colheads.find((head) => head.dataset.column === id)?.textContent?.trim() ??
    id;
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
      const saved = JSON.parse(storedText(STORE) ?? "{}");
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
  // Whether the browser keeps the plan (it may block or run out of storage).
  let stored = true;
  const save = () => {
    record();
    stored = storeText(
      STORE,
      isEmpty(draft)
        ? null
        : JSON.stringify({
            plan: [...draft.plan],
            hide: [...draft.hide],
            held: [...draft.held],
            ...(draft.order.length ? { order: draft.order } : {}),
            ...(Object.keys(draft.targets).length
              ? { targets: draft.targets }
              : {}),
          }),
    );
  };
  // The certifications a list of exam codes earns: those whose exams are all in the list, or else
  // every certification that has the exam.
  // The path of the plan and its next steps (planPath in cert-poster-plan.mjs), with what is on the
  // poster now.
  // Two switches: "Show my path" draws the arrows from what the visitor holds through the plan,
  // "Show next steps" outlines what usually comes next, with its arrows and the panel's list. `marked`
  // says which of the next steps the poster marks (see markSteps).
  const pathOf = (marked?: (slug: string) => boolean) => {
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
      shown: onPoster,
      marked,
    });
    return {
      sections: showSteps ? path.sections : [],
      suggested: showSteps ? path.suggested : new Set<string>(),
      edges: showPath ? path.edges : path.edges.filter((edge) => edge.next),
    };
  };
  // Whether a certification is on the poster now.
  const onPoster = (slug: string) => {
    const tile = tileBySlug.get(slug);
    return Boolean(tile) && !tile!.hidden && !draft.hide.has(slug);
  };
  // A text whose exam codes stay whole: a narrow box does not break "SC-900" after its hyphen.
  const withCodes = (text: string) =>
    text.split(/([A-Z]{2}-\d{3})/).map((part, index) => {
      if (index % 2 === 0) return part;
      const code = document.createElement("span");
      code.className = "cert-code";
      code.textContent = part;
      return code;
    });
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
        span.append(...withCodes(` · ${list}`));
        chip.append(span);
      }
    }
    return chip;
  };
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
  // One next step's chip: its name and exams, what it is to the visitor now (chipState in
  // cert-poster-plan.mjs), and Show or + where it can be brought back or added.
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
  // --- The next steps as a diagram (cert-poster-diagram.mjs, certification-diagram.ts): what its boxes say
  const codesText = (slug: string) => (certs.get(slug)?.exams ?? []).join(", ");
  // The certifications one accepts as its prerequisite (retired ones left out), by name with their exams,
  // in alphabetical order.
  const prerequisiteLabels = (slug: string) =>
    (certs.get(slug)?.prerequisites ?? [])
      .filter((p) => tileBySlug.has(p) && !certs.get(p)?.retired)
      .map((p) => ({
        name: certs.get(p)?.name ?? codesText(p),
        codes: certs.get(p)?.exams ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  // "<CODE> is <what it is about>." A certification earned by collecting several exams is named by its
  // title, not by a list of codes.
  const aboutText = (slug: string) => {
    const cert = certs.get(slug);
    if (!cert?.focus) return "";
    const subject = cert.exams.length > 1 ? cert.name : codesText(slug);
    return `${subject} is ${cert.focus}.`;
  };
  // Why a next step hangs where it does: the text of its relationship with the certification above it. A
  // prerequisite that has no relationship of its own with the step (MB-330 and AB-100) leaves what the
  // step is about; what a step needs first is in its "Certification prerequisites", not in this text.
  const whyText = (step: NonNullable<DiagramCell["step"]>, from: string) => {
    const group = (nextSteps[from] ?? []).find(({ slugs }) =>
      slugs.includes(step.slug),
    );
    const interest = group?.interests?.[step.slug];
    return [
      interest ? `Interest: ${interest}.` : "",
      firstText(group, step.slug),
      group?.notes?.[step.slug] ??
        [
          aboutText(step.slug),
          step.relation === "requires"
            ? ""
            : stepContext({
                relation: step.relation,
                direct: group?.direct !== false,
                from,
                to: step.slug,
                certs,
                columnName,
              }),
        ]
          .filter(Boolean)
          .join(" "),
      step.also.length
        ? `It also follows ${step.also.map(codesText).join(" and ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  };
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
  const textLine = (text: string) => {
    const line = document.createElement("p");
    line.className = "cert-tree-why";
    line.append(...withCodes(text));
    return line;
  };
  // The "Certification prerequisites" of a box: each accepted certification by name, with its exam codes
  // linked to the hub, under the rule that one (or all) of them must be active.
  const prerequisiteDropdown = (slug: string) => {
    const accepted = prerequisiteLabels(slug);
    if (!accepted.length) return [];
    const details = document.createElement("details");
    details.className = "cert-tree-more";
    const summary = document.createElement("summary");
    summary.textContent = "Certification prerequisites";
    const note = document.createElement("p");
    note.textContent = prerequisiteNote(
      accepted.length,
      Boolean(certs.get(slug)?.prerequisitesAll),
    );
    const list = document.createElement("ul");
    list.append(
      ...accepted.map(({ name, codes }) => {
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
    return [details];
  };
  // What each certification of the plan is a prerequisite of, of the ones a line joins it to.
  let dependents = new Map<string, string[]>();
  // A certification of the plan: the box holds a button that finds it on the poster. Its colour says
  // whether it is planned or earned, so only "You have it" is written.
  const planBox = (slug: string) => {
    const box = document.createElement("div");
    box.className = `cert-tree-node ${draft.held.has(slug) ? "is-held" : "is-planned"}`;
    box.dataset.node = slug;
    const locate = document.createElement("button");
    locate.type = "button";
    locate.className = "cert-tree-locate";
    locate.dataset.locate = slug;
    locate.title = "Find it on the poster";
    const code = document.createElement("strong");
    code.textContent = codesText(slug) || (certs.get(slug)?.name ?? slug);
    const name = document.createElement("span");
    name.textContent = certs.get(slug)?.name ?? "";
    locate.append(code, name);
    const later = (dependents.get(slug) ?? []).map(codesText).sort();
    const facts = [
      draft.held.has(slug) ? "You have it" : "",
      later.length
        ? `${draft.held.has(slug) ? "a" : "A"} prerequisite for ${later.join(later.length > 2 ? ", " : " and ")}`
        : "",
    ].filter(Boolean);
    if (facts.length) {
      const meta = document.createElement("small");
      meta.append(...withCodes(facts.join(" · ")));
      locate.append(meta);
    }
    const about = aboutText(slug);
    box.append(
      locate,
      ...(about ? [textLine(about)] : []),
      ...prerequisiteDropdown(slug),
    );
    return box;
  };
  // A next step: its chip with +, why it follows, what it needs and what the hub knows of its exams.
  const stepBox = (
    slugs: string[],
    group: NextGroup,
    why: string,
    more: HTMLElement[] = [],
  ) => {
    const box = document.createElement("div");
    box.className = "cert-tree-step";
    if (group.summary) box.title = group.summary.replace(/:\s*$/, ".");
    const chips = document.createElement("ul");
    chips.append(...slugs.map((slug) => renderStep(slug, group)));
    box.append(
      chips,
      textLine(why),
      ...more,
      ...slugs.map(badgesFor).filter((badges) => badges.childElementCount),
    );
    return box;
  };
  // The weaker next steps of a certification: one box that names their exams. Opened, it stays, and they
  // follow it.
  const moreBox = ({ of, options, open }: NonNullable<DiagramCell["more"]>) => {
    const box = document.createElement("button");
    box.type = "button";
    box.className = "cert-tree-options";
    box.dataset.treeOptions = of;
    box.setAttribute("aria-expanded", String(open));
    const label = document.createElement("strong");
    label.textContent = `More options (${options.length})`;
    box.append(label);
    if (!open) {
      const codes = document.createElement("span");
      codes.append(...withCodes(options.map(codesText).join(", ")));
      box.append(codes);
    }
    return box;
  };
  const diagramBoxes = ({ node, step, more, parent, before }: DiagramCell) => {
    if (node) return [planBox(node.slug)];
    if (more) return [moreBox(more)];
    if (!step || !parent) return [];
    const code = codesText(step.slug);
    // A prerequisite still to get goes in front.
    const first =
      step.needs.length === 1
        ? `You need this before you can earn ${code}.`
        : certs.get(step.slug)?.prerequisitesAll
          ? `You need all of these before you can earn ${code}.`
          : `You need one of these before you can earn ${code}; any one is enough.`;
    return [
      ...(step.needs.length ? [stepBox(step.needs, step.group, first)] : []),
      stepBox(
        [step.slug],
        step.group,
        `${whyText(step, parent)}${before ? ` Recommended before ${codesText(before)}, but not required.` : ""}`,
        prerequisiteDropdown(step.slug),
      ),
    ];
  };
  const diagram = setUpDiagram(
    draftPanel.querySelector<HTMLElement>("[data-draft-next-tree]")!,
    {
      boxes: diagramBoxes,
      heading: ({ slug, next, steps, more }) =>
        next.length || steps.length || more
          ? `Starting from ${certs.get(slug)?.name ?? codesText(slug)}`
          : draft.held.has(slug)
            ? "Also earned"
            : "Also in your plan",
      codes: codesText,
    },
  );
  // Draws the diagram of the plan as it is now, and marks the next steps on the poster and in the phone's
  // list (both set by renderDraft).
  let showTree = () => {};
  let markSteps = () => {};
  // On while the exams of the plan are drawn anew (see keepDate).
  let redrawing = false;
  const renderDraft = () => {
    const planned = tiles.filter((tile) =>
      draft.plan.has(tile.dataset.slug ?? ""),
    );
    const path = pathOf();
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
                strong.append(...withCodes(first));
                why.append(strong, " ");
              }
              why.append(...withCodes(note));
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
          const key = sectionKey(section);
          const box = document.createElement("details");
          box.className = "cert-next-more";
          box.dataset.draftNextMore = key;
          box.open = openMore.has(key);
          box.addEventListener("toggle", () => {
            if (box.open) openMore.add(key);
            else openMore.delete(key);
            markSteps();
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
    // The same next steps as a diagram, once there is one to show.
    const forest = nextBlock.hidden
      ? []
      : planForest({
          certs,
          nextSteps,
          plan: draft.plan,
          held: draft.held,
          shown: onPoster,
        });
    let trees: ReturnType<typeof foldForest> = [];
    showTree = () => {
      trees = foldForest(forest, {
        sections: path.sections,
        opened: openBranches,
      });
      dependents = dependentsOf(trees, certs);
      diagram.show(trees);
    };
    // The poster marks the next steps the panel shows, so the weaker ones get their outline and arrows
    // while their "More options" box is open.
    markSteps = () => {
      const inPanel =
        nextView === "diagram"
          ? drawnSteps(trees)
          : listedSteps(path.sections, openMore);
      const { suggested, edges } = pathOf((slug) => inPanel.has(slug));
      for (const element of [...tiles, ...listItems])
        element.classList.toggle(
          "is-suggested",
          suggested.has(element.dataset.slug ?? ""),
        );
      pathEdges = edges;
      schedulePath();
    };
    showTree();
    applyNextView();
    markSteps();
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
    draftPanel.querySelector<HTMLElement>("[data-draft-order-reset]")!.hidden =
      draft.order.length === 0;
    showCalendar();
    redrawing = true;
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
              // Not `disabled`: the focus stays on it when the exam reaches the end of its path.
              button.setAttribute("aria-disabled", String(disabled));
              button.setAttribute("aria-label", `Move ${code} ${word}`);
              button.title = `Move ${word}`;
              moves.append(button);
            }
            const date = document.createElement("input");
            date.type = "date";
            date.className = "cert-plan-date";
            date.dataset.target = code;
            date.min = FIRST_DATE;
            date.max = LAST_DATE;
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
    redrawing = false;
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
  // Nothing is filtered by a control the simple view does not show.
  const clearFilters = () => {
    role.value = "";
    retired.checked = false;
    retiring.checked = false;
    planOnly.checked = false;
  };
  const setAdvanced = (on: boolean) => {
    advanced = on;
    storeText(ADVANCED_STORE, on ? "on" : null);
    showAdvanced();
    asked.clear();
    if (!on) clearFilters();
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
    // With few areas left the poster is narrow: a last track then gives its heading and legend the room they
    // need (--head-room).
    const isNarrow = colheads.some((head) => head.hidden);
    const widths = [
      "2.75rem",
      ...colheads.map((head) => (head.hidden ? "0px" : head.dataset.width)),
    ];
    const columns = `${widths.join(" ")}${isNarrow ? ` max(0px, var(--head-room) - (${widths.join(" + ")}))` : ""}`;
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
      storeText(NEXT_VIEW_STORE, nextView);
      applyNextView();
      markSteps();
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
    ?.addEventListener("click", () =>
      saveFile(
        new Blob([planCalendar(datedExams())], { type: "text/calendar" }),
        "certification-exams.ics",
      ),
    );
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
    item
      ?.querySelector<HTMLButtonElement>(`[data-move="${focus.move}"]`)
      ?.focus();
  };
  // A target date is kept as it is typed; the page is not redrawn, so the field keeps its focus. Once the
  // field is left, what stands in it counts: a year typed with two digits (0027 to the browser) is completed,
  // and an empty or impossible date takes the kept one away (the browser reports no change for a field that was
  // emptied part by part). A field that is redrawn loses its focus too, which is not the visitor leaving it.
  const keepDate = (event: Event) => {
    const input = (event.target as HTMLElement).closest<HTMLInputElement>(
      "input[data-target]",
    );
    if (!input || redrawing) return;
    const code = input.dataset.target ?? "";
    const left = event.type === "focusout";
    const date = dateToKeep(input.value, {
      incomplete: input.validity.badInput,
      left,
    });
    if (left && date && date !== input.value) input.value = date;
    if (date === null || date === (draft.targets[code] ?? "")) return;
    if (date) draft.targets[code] = date;
    else delete draft.targets[code];
    save();
    showCalendar();
  };
  for (const type of ["input", "change", "focusout"])
    examsBox.addEventListener(type, keepDate);
  examsBox.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-move]",
    );
    if (!button || button.getAttribute("aria-disabled") === "true") return;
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
  // without JavaScript). The script moves it into the row itself, to just under the taller of its two
  // columns: measured from the top of the row, which nothing about the tile or the row's height changes.
  const bridges = [
    ...poster.querySelectorAll<HTMLElement>(".cert-poster-bridge"),
  ].map((bridge) => {
    const columns = (bridge.dataset.columns ?? "").split(" ");
    const cells = [
      ...poster.querySelectorAll<HTMLElement>(
        `.cert-poster-cell[data-row="${bridge.dataset.row}"]`,
      ),
    ].filter((cell) => columns.includes(cell.dataset.columns ?? ""));
    bridge.style.gridRow = `${cells[0].style.gridRowStart} / span 2`;
    return { bridge, cells };
  });
  const placeBridges = () => {
    const scale =
      poster.getBoundingClientRect().width / (poster.offsetWidth || 1) || 1;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const boxOf = (element: Element) => element.getBoundingClientRect();
    const places = bridges.map(({ bridge, cells }) => {
      const shown = cells.filter((cell) => !cell.hidden);
      const tile = bridge.querySelector("[data-tile]:not([hidden])");
      if (!tile || !shown.length) return 0;
      const top = boxOf(shown[0]).top;
      const above = shown.flatMap((cell) =>
        [...cell.querySelectorAll("[data-tile]:not([hidden])")].map(
          (other) => boxOf(other).bottom,
        ),
      );
      // The gap between two tiles under it, or where the first tile of a column is.
      const from = above.length
        ? (Math.max(...above) - top) / scale + 0.65 * rem
        : 0.9 * rem + 2;
      return from - (boxOf(tile).top - boxOf(bridge).top) / scale;
    });
    bridges.forEach(({ bridge }, index) => {
      bridge.style.marginTop = places[index] ? `${places[index]}px` : "";
    });
  };
  // Retired and retiring certifications a link or a jump asked for, shown although their filter is off.
  const asked = new Set<string>();
  // Brings a certification that is off the poster back, to show it: one the visitor hid, or a retired or
  // retiring one. Advanced mode switches on its filter, which can be switched off again; the simple view has no
  // such switch, so it shows that certification only.
  const reveal = (tile: HTMLElement) => {
    const slug = tile.dataset.slug ?? "";
    if (draft.hide.delete(slug)) update();
    if (!tile.hidden) return;
    if (!advanced) asked.add(slug);
    else if (tile.dataset.retired) retired.checked = true;
    else retiring.checked = true;
    filter();
  };
  // What the filters and switches say, and what they said when the poster was drawn last.
  const fieldsNow = () =>
    [
      role.value,
      ...[retired, retiring, planOnly, showNext, showMyPath].map(
        (box) => box.checked,
      ),
    ].join("|");
  let fieldsDrawn = "";
  const filter = () => {
    fieldsDrawn = fieldsNow();
    const words = searchWords(search.value);
    const matches = (element: HTMLElement) =>
      words.every((word) => (element.dataset.search ?? "").includes(word)) &&
      (!role.value ||
        (element.dataset.roles ?? "").split("|").includes(role.value));
    const mark = (element: HTMLElement) => {
      const slug = element.dataset.slug ?? "";
      // "Show retiring" off (the default) takes the retiring certifications away, except those in the plan or
      // already earned.
      const gone =
        (!asked.has(slug) &&
          ((Boolean(element.dataset.retired) && !retired.checked) ||
            (Boolean(element.dataset.retiring) &&
              !retiring.checked &&
              !draft.plan.has(slug) &&
              !draft.held.has(slug)))) ||
        (draft.hide.has(slug) && !(editing && advanced));
      element.classList.toggle("is-removed", draft.hide.has(slug));
      element.classList.toggle("is-planned", draft.plan.has(slug));
      element.classList.toggle("is-earned", draft.held.has(slug));
      for (const [name, set] of [
        ["plan", draft.plan],
        ["held", draft.held],
      ] as const)
        element
          .querySelector(`[data-draft-${name}]`)
          ?.setAttribute("aria-pressed", String(set.has(slug)));
      const hider = element.querySelector<HTMLElement>("[data-draft-hide]");
      if (hider) {
        const hidden = draft.hide.has(slug);
        hider.setAttribute(
          "aria-label",
          `${hidden ? "Show" : "Hide"} ${certs.get(slug)?.name ?? slug}`,
        );
        hider.title = hidden ? "Put back on the poster" : "Take off the poster";
      }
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
    const listed = listItems.filter((item) => item.matches(shownItem));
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
        ? listed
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
    const nothingShown = tiles.every((tile) => tile.hidden);
    const note = emptyNote({
      nothingShown,
      hiddenMatches: tiles
        .filter((tile) => tile.hidden && matches(tile))
        .map((tile) => tile.dataset.slug ?? "")
        .filter((slug) => draft.hide.has(slug))
        .map((slug) => certs.get(slug)?.name ?? slug),
      advanced,
    });
    for (const [selector, isEmpty] of [
      ["[data-poster-empty]", nothingShown || (searching && found === 0)],
      ["[data-list-empty]", listed.length === 0],
    ] as const) {
      const box = root.querySelector<HTMLElement>(selector);
      if (!box) continue;
      box.hidden = !isEmpty;
      box.textContent = isEmpty ? note : "";
    }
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
      ? listItems.filter((item) => item.offsetParent !== null)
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
  // What the arrows on the poster were worked out from: they are drawn again only when it has changed
  // (every letter typed in the search and every zoom step asks for them).
  let pathDrawn = "";
  function drawPath() {
    const layer = poster!.querySelector<SVGGElement>("[data-poster-path]");
    if (!layer) return;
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
    // The dashed arrows to suggestions first, so where one shares a stretch with an arrow of the
    // plan, the plan's solid line is drawn over it and the trunk reads as one line.
    pairs.sort((a, b) => Number(b.edge.next) - Number(a.edge.next));
    const origin = poster!.getBoundingClientRect();
    const scale = origin.width ? poster!.offsetWidth / origin.width : 1;
    const boxes = new Map(
      tiles
        .filter((tile) => !tile.hidden && tile.offsetParent !== null)
        .map((tile) => [tile, boxOf(tile, origin, scale)]),
    );
    const wanted = !pairs.length
      ? ""
      : JSON.stringify([
          pairs.map(({ edge }) => [edge.from, edge.to, edge.next]),
          [...boxes].map(([tile, box]) => [
            tile.dataset.slug,
            tile.classList.contains("is-removed"),
            Object.values(box).map(Math.round),
          ]),
        ]);
    if (wanted === pathDrawn) return;
    pathDrawn = wanted;
    layer.replaceChildren();
    if (!pairs.length) return;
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
      [...boxes]
        .filter(
          ([other]) =>
            other !== pair.from &&
            other !== pair.to &&
            !other.classList.contains("is-removed"),
        )
        .map(([, box]) => box);
    const routeOne = (
      pair: (typeof pairs)[number],
      side: "left" | "right",
      lane: number,
    ) =>
      routePoints(
        boxes.get(pair.from)!,
        boxes.get(pair.to)!,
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
      const fromBox = boxes.get(from)!;
      const toBox = boxes.get(to)!;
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
  const scrolling = (): ScrollBehavior =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
  // Where a certification stands in the view that is open: its item in a phone's list, or its tile.
  const placeOf = (slug: string) =>
    [...listItems, ...tiles].find(
      (element) =>
        element.dataset.slug === slug && element.offsetParent !== null,
    );
  const locate = (slug: string) => {
    const target = placeOf(slug);
    if (!target) return;
    target.scrollIntoView({
      behavior: scrolling(),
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
  // A link to a certification, on this page or another: closing its details leaves the visitor where it stands.
  const openBySlug = (slug: string) => {
    const tile = tileBySlug.get(slug);
    if (!tile) return false;
    reveal(tile);
    placeOf(slug)?.scrollIntoView({ block: "center", inline: "center" });
    openTile(tile);
    return true;
  };

  // What the visitor looks at stays where it is on the screen when the panel above it grows or shrinks: the tile
  // or list item whose button was pressed or, after "Undo", the one nearest to the middle of the screen. Safari
  // moves the page instead, by more than a screen on a phone, and no browser holds a tile of the poster in place.
  const keepPlace = (change: () => void, pressed?: HTMLElement) => {
    const topOf = (element: HTMLElement) => element.getBoundingClientRect().top;
    const isShown = (element: HTMLElement) => element.offsetParent !== null;
    const at = pressed ? topOf(pressed) : window.innerHeight / 2;
    const hadFocus = pressed && document.activeElement === pressed;
    const panel = draftPanel.getBoundingClientRect();
    if (!pressed && panel.top < at && panel.bottom > at) return change();
    // The next one takes over when the change takes the first off the page.
    const near = [...(pressed ? [pressed] : []), ...tiles, ...listItems]
      .filter(isShown)
      .map((element) => ({ element, top: topOf(element) }))
      .sort((a, b) => Math.abs(a.top - at) - Math.abs(b.top - at));
    change();
    const still = near.find(({ element }) => isShown(element));
    if (still) {
      const top = topOf(still.element) - still.top;
      const box = root.classList.contains("is-fullscreen") ? root : window;
      if (Math.abs(top) >= 1) box.scrollBy({ top, behavior: "instant" });
    }
    // The item that left (the list shows only the plan) took the focus with it: the same button of the item that
    // took over gets it.
    if (!hadFocus || isShown(pressed)) return;
    const same = ["plan", "held", "hide"]
      .map((name) => `[data-draft-${name}]`)
      .find((button) => pressed.matches(button));
    const next = same
      ? still?.element.querySelector<HTMLElement>(same)
      : undefined;
    (next ?? draftToggle).focus({ preventScroll: true });
  };

  // "+" and "Show" among the next steps draw them again, so the button that was pressed is gone: the focus
  // goes to the same certification where it is now, which comes into view.
  const returnTo = (slug: string) => {
    const again = [
      ...draftPanel.querySelectorAll<HTMLElement>(
        `[data-draft-next] [data-locate="${CSS.escape(slug)}"]`,
      ),
    ].find((button) => button.offsetParent !== null);
    if (!again) return;
    again.focus({ preventScroll: true });
    (again.closest(".cert-tree-cell") ?? again).scrollIntoView({
      behavior: scrolling(),
      block: "nearest",
      inline: "nearest",
    });
  };
  // "More options" in the diagram opens and closes where it is: the new steps come after it. The first of
  // them comes into view, in case the box is at the edge.
  const toggleBranch = (slug: string) => {
    const find = () =>
      draftPanel.querySelector<HTMLElement>(
        `[data-tree-options="${CSS.escape(slug)}"]`,
      );
    const before = find()?.getBoundingClientRect();
    const opens = !openBranches.delete(slug);
    if (opens) openBranches.add(slug);
    showTree();
    markSteps();
    const box = find();
    if (!box || !before) return;
    box.focus({ preventScroll: true });
    const now = box.getBoundingClientRect();
    box
      .closest(".cert-tree-scroll")
      ?.scrollBy({ left: now.left - before.left, behavior: "instant" });
    (root.classList.contains("is-fullscreen") ? root : window).scrollBy({
      top: now.top - before.top,
      behavior: "instant",
    });
    if (opens)
      box.closest(".cert-tree-cell")?.nextElementSibling?.scrollIntoView({
        behavior: scrolling(),
        block: "nearest",
        inline: "nearest",
      });
  };
  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const options = target.closest<HTMLElement>("[data-tree-options]");
    if (options) {
      toggleBranch(options.dataset.treeOptions ?? "");
      return;
    }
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
      returnTo(shower.dataset.draftShow ?? "");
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
      if (control.closest("[data-draft-next]")) {
        update();
        returnTo(slug);
      } else keepPlace(update, control);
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
    if (jump && openBySlug(jump.dataset.tileJump ?? "")) event.preventDefault();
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
      storeText(key, box.checked ? "on" : "off");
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
  const copyStatus = draftPanel.querySelector("[data-copy-status]");
  let copyTimer = 0;
  copyButton?.addEventListener("click", async () => {
    const url = shareUrl();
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
    } catch {
      window.prompt("Copy this link", url.toString());
      return;
    }
    const done = long
      ? "Link copied (it is long: some apps may cut it off)"
      : "Link copied";
    if (copyLabel) copyLabel.textContent = done;
    if (copyStatus) copyStatus.textContent = done;
    clearTimeout(copyTimer);
    copyTimer = window.setTimeout(
      () => {
        if (copyLabel) copyLabel.textContent = copyWord();
        if (copyStatus) copyStatus.textContent = "";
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
    for (const id of cleanAreas(areas)) setArea(id, true, linked);
    // A link that was cut off, or that names only certifications the poster no longer has, takes nothing away.
    const usable = !isEmpty(linked);
    if (usable) draft = linked;
    planOnly.checked = usable && advanced && draft.plan.size > 0;
    const notice = draftPanel.querySelector<HTMLElement>(
      "[data-draft-notice]",
    )!;
    const text = notice.querySelector("[data-draft-notice-text]");
    if (text) text.textContent = linkNotice(linked);
    const undo = notice.querySelector<HTMLElement>("[data-draft-undo]")!;
    undo.hidden = !usable || isEmpty(previous);
    notice.hidden = false;
    undo.addEventListener("click", () => {
      draft = previous;
      planOnly.checked = false;
      notice.hidden = true;
      update();
    });
    if (usable) save();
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
  const room = root.querySelector<HTMLElement>("[data-poster-room]")!;
  const scaler = posterScaler(poster, room);
  root.classList.toggle("is-transformed", scaler.transforms);
  let level: number | null = null; // null: fitted
  let fitted = 1;
  // What scrolls the poster: the full-screen view itself, or the strip around the poster.
  const scrollBox = () =>
    root.classList.contains("is-fullscreen") ? root : (scroller ?? root);
  const fit = () => {
    clearHover();
    refit = fit;
    scaler.to(1);
    placeBridges();
    const width = root.classList.contains("is-fullscreen")
      ? root.clientWidth - 24
      : (scroller?.clientWidth ?? root.clientWidth);
    // Without a size while the list is shown instead (a phone): fitted when it comes back.
    fitted = Math.min(1, width / poster.scrollWidth) || 1;
    if (level !== null && level <= fitted + 0.01) level = null;
    const scale = level ?? fitted;
    scaler.to(scale);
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
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      dialog.open ||
      poster.offsetParent === null ||
      inField(event.target)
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
  dragToScroll(scroller ?? root, {
    box: scrollBox,
    can: () => root.classList.contains("can-pan"),
    moving: (on) => {
      root.classList.toggle("is-panning", on);
      if (on) clearHover();
    },
  });
  // What lies behind the full-screen poster is out of reach too: Tab would walk through the header and the
  // sidebar with nothing to see. The cookie banner, its settings and the site search open on top of it.
  const covered: HTMLElement[] = [];
  const cover = (on: boolean) => {
    for (const element of covered.splice(0)) element.inert = false;
    if (!on) return;
    for (
      let inner: HTMLElement = root;
      inner !== document.body && inner.parentElement;
      inner = inner.parentElement
    )
      for (const element of inner.parentElement.children) {
        if (
          element === inner ||
          !(element instanceof HTMLElement) ||
          element.inert ||
          element.matches(
            "script, style, dialog, cookie-consent-banner, #cookie-consent-modal",
          )
        )
          continue;
        element.inert = true;
        covered.push(element);
      }
  };
  // The page is shorter while the poster covers it, so the browser scrolls it up: put back afterwards.
  let pageTop = 0;
  const setFullscreen = (on: boolean) => {
    const was = root.classList.contains("is-fullscreen");
    if (on && !was) pageTop = window.scrollY;
    root.classList.toggle("is-fullscreen", on);
    cover(on);
    document.documentElement.style.overflow = on ? "hidden" : "";
    if (fullscreen) {
      fullscreen.setAttribute("aria-pressed", String(on));
      const label = fullscreen.querySelector("[data-label]");
      if (label) label.textContent = on ? "Exit full screen" : "Full screen";
    }
    fit();
    if (was && !on) window.scrollTo({ top: pageTop, behavior: "instant" });
  };
  fullscreen?.addEventListener("click", () =>
    setFullscreen(!root.classList.contains("is-fullscreen")),
  );
  // Esc closes what is open first: the Download menu, then the text of the search, then full screen.
  document.addEventListener("keydown", (event) => {
    // A dialog closes itself: the details, the site search and the cookie settings.
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      document.querySelector("dialog[open], #cookie-consent-modal.show")
    )
      return;
    if (download?.open) {
      download.open = false;
      download.querySelector("summary")?.focus();
    } else if (event.target === search && search.value) {
      event.preventDefault();
      search.value = "";
      filter();
    } else if (root.classList.contains("is-fullscreen")) setFullscreen(false);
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
  // Refit whenever the room for the poster changes (window, sidebar, full screen) or the fonts arrive. In the
  // next frame: fitting changes the size of what is observed, which a browser reports as an error in here.
  let refitFrame = 0;
  const sizes = new ResizeObserver(() => {
    refitFrame ||= requestAnimationFrame(() => {
      refitFrame = 0;
      fit();
    });
  });
  sizes.observe(scroller ?? root);
  // A transformed poster has a box of a set size around it, so its own changes are watched as well.
  if (scaler.transforms) sizes.observe(poster);
  // "About this poster" leaves full screen for the page around the poster (its introduction).
  root.querySelector("[data-poster-about]")?.addEventListener("click", () => {
    setFullscreen(false);
    window.scrollTo({ top: 0 });
    // The button is gone with the full screen: the page's title, now at the top, takes the focus.
    const title = document.querySelector("h1");
    if (!title) return;
    title.tabIndex = -1;
    title.style.outline = "none";
    title.focus({ preventScroll: true });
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
  const restoreExplanations = () =>
    showExplanations(!advanced || storedText(EXPLAIN_STORE) !== "hidden");
  restoreExplanations();
  explain?.addEventListener("click", () => {
    const on = explain.getAttribute("aria-pressed") !== "true";
    showExplanations(on);
    storeText(EXPLAIN_STORE, on ? null : "hidden");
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
    // Only to be read: labels in place of the buttons, which do nothing on paper or in a file.
    printPlan
      .querySelectorAll(
        ".cert-plan-move, .cert-plan-grip, [data-draft-add], [data-draft-show]",
      )
      .forEach((control) => control.remove());
    for (const button of printPlan.querySelectorAll("button")) {
      const label = document.createElement("span");
      label.className = button.className;
      label.append(...button.childNodes);
      button.replaceWith(label);
    }
    printPlan.hidden = !draft.plan.size && !draft.held.size;
  };
  // The page printed from the browser's own menu has the plan of this moment under the poster too. Where the
  // poster is transformed it goes on one sheet.
  window.addEventListener("beforeprint", () => {
    fillPrintPlan();
    if (!scaler.transforms) return;
    const listed = !root.classList.contains("show-poster");
    root.classList.add("show-poster");
    const { offsetWidth: width, offsetHeight: height } = poster;
    if (listed) root.classList.remove("show-poster");
    const scale = sheetScale(width, height);
    root.style.setProperty("--sheet-scale", String(scale));
    root.style.setProperty("--sheet-width", `${width * scale}px`);
    root.style.setProperty("--sheet-height", `${height * scale}px`);
  });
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
  // An icon's drawing (a <symbol>) is in the page once, where the page uses the icon first, which can be
  // outside the poster or in a part a copy leaves out: a copy gets the drawings it lacks.
  const bringIcons = (copy: HTMLElement) => {
    const has = new Set(
      [...copy.querySelectorAll("symbol")].map((symbol) => symbol.id),
    );
    const drawings = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    for (const use of copy.querySelectorAll("use")) {
      const id = use.getAttribute("href")?.replace(/^#/, "") ?? "";
      const symbol = has.has(id) ? null : document.getElementById(id);
      if (symbol) drawings.append(symbol.cloneNode(true));
      has.add(id);
    }
    if (!drawings.childElementCount) return;
    drawings.setAttribute("aria-hidden", "true");
    drawings.setAttribute("width", "0");
    drawings.setAttribute("height", "0");
    drawings.style.position = "absolute";
    copy.prepend(drawings);
  };
  const pageRules = () =>
    [...document.styleSheets].flatMap((sheet) => {
      try {
        return [...sheet.cssRules];
      } catch {
        return []; // A sheet from another site that the browser does not let the page read.
      }
    });
  const isFontFile = (rule: CSSRule): rule is CSSFontFaceRule =>
    rule instanceof CSSFontFaceRule &&
    rule.style.getPropertyValue("src").includes("url(");
  // The site's fonts, for a file that works offline and for a picture, which can load nothing. "" when they
  // cannot be fetched: the file then links them, and the picture has the browser's own font.
  const fontsForDownload = async () => {
    const faces = pageRules()
      .filter(isFontFile)
      .filter(({ style }) =>
        hasEnglishLetters(style.getPropertyValue("unicode-range")),
      );
    const inFull = async ({ style }: CSSFontFaceRule) => {
      const [, file = ""] =
        style.getPropertyValue("src").match(/url\(["']?([^"')]+)/) ?? [];
      const answer = await fetch(file);
      if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
      const blob = await answer.blob();
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      const rest = ["font-family", "font-style", "font-weight", "unicode-range"]
        .map((name) => `${name}: ${style.getPropertyValue(name)};`)
        .join(" ");
      return `@font-face { ${rest} src: url("${data}"); }`;
    };
    try {
      return (await Promise.all(faces.map(inFull))).join("\n");
    } catch {
      return "";
    }
  };
  // The downloaded page (and the PDF, which is printed from it): the visitor's poster without the
  // edit controls, hidden certifications and hidden areas, in the colours they picked, on one
  // page the size of the poster when printed.
  type Parts = { poster: boolean; plan: boolean; next: boolean };
  const posterHtml = (theme: "light" | "dark", parts: Parts, fonts: string) => {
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
    scaler.to(1);
    placeBridges();
    drawPath();
    const copy = scroller!.cloneNode(true) as HTMLElement;
    if (listed) root.classList.remove("show-poster");
    fit();
    // The details of the tiles (each in a template) stay behind too: nothing opens them in a file.
    copy
      .querySelectorAll(
        "[hidden], .is-removed, [data-poster-links-paths], template",
      )
      .forEach((element) => element.remove());
    copy
      .querySelectorAll(".cert-draft-controls")
      .forEach((element) => element.remove());
    for (const element of [copy, ...copy.querySelectorAll<HTMLElement>("*")])
      element.classList.remove(...CLEAN_CLASSES);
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
    bringIcons(wrap);
    // Every rule of the page, with the fonts in place of the site's font files. Without them the addresses are
    // made absolute, so that the file finds its fonts when it is opened elsewhere.
    const css = [
      fonts,
      ...pageRules()
        .filter((rule) => !fonts || !isFontFile(rule))
        .map((rule) => rule.cssText),
    ]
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
${scaleSource.replaceAll("export function", "function")}
const html = document.documentElement;
const poster = document.querySelector(".cert-poster");
const scaler = poster && posterScaler(poster, poster.parentElement);
const sheet = document.querySelector(".cert-poster-sheet");
const pageSize = document.getElementById("page-size");
const themeButton = document.querySelector("[data-theme-switch]");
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
// Safari does not always make the page as big as it is asked to. On ordinary paper, which is narrower than
// the sheet, the poster goes on one page of it.
const onPaper = (width) => {
  if (!scaler?.transforms) return "";
  const wide = poster.offsetWidth;
  const high = poster.offsetHeight;
  const scale = sheetScale(wide, high);
  return "@media print { body { container-type: inline-size; } @container (max-width: " + (width - 8) + "px) {" +
    " .cert-poster-sheet .cert-poster.cert-poster { transform: scale(" + scale + ") !important; }" +
    " .cert-poster-sheet .cert-poster-room { width: " + wide * scale + "px !important; height: " + high * scale + "px !important; contain: size; break-inside: avoid; }" +
    " .cert-poster-sheet .cert-print-plan { break-before: page; }" +
    " } }";
};
// One page as big as the poster (and the plan under it), so the PDF is the whole poster.
const size = () => {
  scaler?.to(1);
  relink();
  // The exact size, rounded up with a few pixels to spare: a page even a fraction of a pixel
  // shorter than the sheet sends its last line to a second page.
  const box = sheet.getBoundingClientRect();
  const width = Math.ceil(Math.max(sheet.scrollWidth, box.width)) + 4;
  const height = Math.ceil(Math.max(sheet.scrollHeight, box.height)) + 4;
  pageSize.textContent = "@page { size: " + width + "px " + height + "px; margin: 0; }" + onPaper(width);
};
const fit = () => {
  if (!poster) return;
  scaler.to(1);
  scaler.to(Math.max(0.1, Math.min(1, (html.clientWidth - 48) / poster.scrollWidth)));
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
.cert-download-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0 0 16px; font: 14px/1.5 var(--site-font); }
.cert-download-head h1 { margin: 0; font-family: inherit; font-size: 20px; font-weight: 600; }
.cert-download-head p { flex: 1 1 24rem; margin: 0; }
.cert-download-head a { color: inherit; }
.cert-download-head button { padding: 6px 12px; border: 1px solid currentColor; border-radius: 8px; background: none; color: inherit; font: inherit; cursor: pointer; }
.cert-poster-sheet { width: fit-content; }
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
  .cert-poster-sheet .cert-poster.cert-poster { zoom: 1 !important; transform: none !important; border-radius: 0 !important; }
  .cert-poster-sheet .cert-poster-room { width: auto !important; height: auto !important; }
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
  // Prints a page of its own from a hidden frame, so that the dialog shows only that page.
  let printed: HTMLIFrameElement | null = null;
  const printPage = (page: string) => {
    printed?.remove();
    const frame = document.createElement("iframe");
    printed = frame;
    frame.className = "cert-print-frame";
    frame.setAttribute("aria-hidden", "true");
    frame.addEventListener("load", () => {
      const view = frame.contentWindow;
      if (!view) return;
      const from = document.activeElement as HTMLElement | null;
      view.addEventListener("afterprint", () =>
        setTimeout(() => {
          // The frame took the focus for the dialog: it goes back to where it was.
          const hadFocus = document.activeElement === frame;
          frame.remove();
          if (hadFocus) from?.focus({ preventScroll: true });
        }, 100),
      );
      // Give the fonts a moment, then print.
      void (view.document.fonts?.ready ?? Promise.resolve()).then(() => {
        view.focus();
        view.print();
      });
    });
    frame.srcdoc = page;
    document.body.append(frame);
  };
  const printChecklist = () => printPage(checklistHtml());
  draftPanel
    .querySelector("[data-draft-checklist]")
    ?.addEventListener("click", printChecklist);
  // The poster as a picture: the downloaded page laid out in a hidden frame, then drawn through an SVG
  // image, which loads nothing from the network.
  const posterPng = async (theme: "light" | "dark", parts: Parts) => {
    const frame = document.createElement("iframe");
    frame.className = "cert-print-frame";
    frame.setAttribute("aria-hidden", "true");
    // As wide as a big screen, so a phone gets the same picture.
    frame.style.width = "2800px";
    frame.style.height = "2000px";
    try {
      const fonts = await fontsForDownload();
      await new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
        frame.srcdoc = posterHtml(theme, parts, fonts);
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
      const edges = page.createElement("style");
      // The tiles' thin edge as a border: Safari misplaces a shadow with a spread in an enlarged picture.
      edges.textContent = `.cert-poster .cert-tile.cert-tile { box-shadow: 0 1px 2px rgb(0 0 0 / 0.12); }
.cert-poster .cert-tile.cert-tile::after { content: ""; position: absolute; inset: -1px; z-index: -1; border: 1px solid var(--tile-edge, transparent); border-radius: 4px; }`;
      page.head.prepend(edges);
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
        // Enlarged with CSS, not by the SVG's viewBox: Safari draws positioned and see-through parts
        // of a page inside an SVG without the SVG's own scaling.
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}"><foreignObject width="${canvas.width}" height="${canvas.height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width: ${width}px; height: ${height}px; transform: scale(${scale}); transform-origin: 0 0">${markup}</div></foreignObject></svg>`,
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
  // A choice closes the menu and takes the button that was pressed off the page: the focus goes to the menu.
  const closeDownload = () => {
    if (!download?.open) return;
    const hadFocus = download.contains(document.activeElement);
    download.open = false;
    if (hadFocus) download.querySelector("summary")?.focus();
  };
  const pngStatus = download?.querySelector<HTMLElement>("[data-png-status]");
  let makingPng = false;
  const savePng = async (theme: "light" | "dark", parts: Parts) => {
    if (makingPng) return;
    makingPng = true;
    // The menu stays open to say what is happening: a big picture takes a few seconds.
    if (pngStatus) pngStatus.textContent = "Making the picture...";
    try {
      const picture = await posterPng(theme, parts);
      if (pngStatus) pngStatus.textContent = "";
      closeDownload();
      saveFile(picture, "certification-poster.png");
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
      closeDownload();
      printChecklist();
      return;
    }
    const parts = chosenParts();
    if (!parts.poster && !parts.plan && !parts.next) return;
    if (button.dataset.download !== "png") closeDownload();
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
    void fontsForDownload().then((fonts) => {
      const page = posterHtml(theme, parts, fonts);
      if (button.dataset.download === "pdf") printPage(page);
      else
        saveFile(
          new Blob([page], { type: "text/html" }),
          "certification-poster.html",
        );
    });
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
    const saved = JSON.parse(storedText(PARTS_STORE) ?? "null");
    if (saved)
      for (const box of partBoxes)
        if (typeof saved[box.value] === "boolean")
          box.checked = saved[box.value];
  } catch {
    // Not what the page wrote: everything is included.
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
      storeText(
        PARTS_STORE,
        JSON.stringify(
          Object.fromEntries(partBoxes.map((b) => [b.value, b.checked])),
        ),
      );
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
  // A phone turned upright, or a window made narrow, goes from the full-screen poster to the list, which has
  // no "Exit full screen".
  wide.addEventListener("change", () => {
    if (!wide.matches && !root.classList.contains("show-poster"))
      setFullscreen(false);
  });

  const undo = () => {
    const previous = undoStack.pop();
    if (previous === undefined) return false;
    draft = parseDraft(previous);
    lastSaved = previous;
    showUndo(null);
    keepPlace(update);
    return true;
  };
  toast
    ?.querySelector("[data-undo]")
    ?.addEventListener("click", () => void undo());
  document.addEventListener("keydown", (event) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z" &&
      !inField(event.target) &&
      undo()
    )
      event.preventDefault();
  });

  // The plan may have changed in another tab, or on a later visit when the Back button brings this page back
  // as it was: it takes over what is saved, so its next change does not undo the other one.
  const takeOver = () => {
    const saved = readStored();
    if (!stored || serialize(saved) === serialize(draft)) return;
    draft = saved;
    forgetHistory();
    update();
  };
  window.addEventListener("storage", (event) => {
    if (event.key === STORE || event.key === null) takeOver();
  });

  // A link to a certification (#azure-administrator) opens it.
  const hashSlug = () => {
    try {
      return decodeURIComponent(location.hash.slice(1));
    } catch {
      return ""; // Not a well-formed address: it names nothing here.
    }
  };
  const openHash = () => openBySlug(hashSlug());
  window.addEventListener("hashchange", openHash);
  // The filters as the visitor left them: after "Back" the browser fills the fields in again.
  const applyFilters = () => {
    if (!advanced) clearFilters();
    filter();
  };
  applyFilters();
  openHash();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) return takeOver();
    // Chrome fills them in once this script has run, and says nothing. The switches keep the last choice, which
    // may have been made in another tab.
    setSwitches();
    if (fieldsNow() === fieldsDrawn) return;
    applyFilters();
    // The certification that the address opened stays on the poster.
    const linked = tileBySlug.get(hashSlug());
    if (linked) reveal(linked);
  });
  // On a small screen a link with a plan opens on that plan: it would otherwise sit folded under the
  // page's introduction. (A wide screen opens on the poster in full screen.)
  if (arrivedWithPlan && !wide.matches && !location.hash) {
    setFolded(false);
    draftPanel.scrollIntoView({ block: "start" });
  }
}

for (const root of document.querySelectorAll<HTMLElement>("[data-cert-poster]"))
  setUpPoster(root);
