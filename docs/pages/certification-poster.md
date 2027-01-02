# Certification Poster

_The rules for `/certs/guide/certification-poster/`, and for the map of all certifications behind it, which the Certification Roadmap, the Mega Diagram and the MCP server use too. The relationships it shows are the ones of the roadmap: see "What comes after an exam" in [roadmap.md](roadmap.md). Repo-wide rules live in [AGENTS.md](../../AGENTS.md)._

The page is Microsoft's certification poster (`aka.ms/TrainCertPoster`), rebuilt at build time from the hub's own data, with a plan that visitors can make on it.

## Files

| File | What it holds |
| --- | --- |
| `src/components/CertificationPoster.astro`, `CertDraftControls.astro` | The page's markup and styles, and the three buttons that edit a certification |
| `src/assets/scripts/certification-poster.ts` | The page's browser script, with `certification-diagram.ts` (draws the diagram) and `drag-to-scroll.ts` |
| `src/utils/cert-poster.mjs` | The map: every certification with a hub exam, by area and tier, and its layout (`tests/scripts/cert-poster.test.mjs`) |
| `src/utils/cert-poster-data.mjs` | The same map from the files, for code that runs in Node (`loadCertPoster`, used by the tests and the Certification Roadmap) |
| `src/utils/cert-poster-plan.mjs` | The rules of the page: path, next steps, exam order, share link, arrows, badges, vouchers, calendar (`tests/scripts/cert-poster-plan.test.mjs`) |
| `src/utils/cert-poster-scale.mjs` | How the poster is made smaller in every browser, on its page and in the downloaded file (`tests/scripts/cert-poster-scale.test.mjs`) |
| `src/utils/cert-poster-diagram.mjs` | The next steps as a diagram: what hangs from what, places and lines (`tests/scripts/cert-poster-diagram.test.mjs`) |
| `src/utils/cert-poster-social.mjs` | The picture of a shared link, the poster in miniature (`tests/scripts/cert-poster-social.test.mjs`) |
| `src/data_files/cert-poster-overlay.mjs` | Edited by hand: the few facts that Learn's data cannot give |

The rules are pure functions in the modules, so a change to a rule goes there with its test, not into the browser script.

## Simple view and advanced mode

The page opens in a simple view, and "Advanced mode" brings back everything else (decided 2026-12-22, because the full set of controls was too much for most visitors).

- **The simple view** has the search, zoom, full screen, the List / Poster switch, the PDF, PNG and HTML downloads, the tiles with their details and hover arrows, "Edit my poster" with the plan and "I have it" buttons on each certification (in the simple view since the same day, at the maintainer's request), and, when there is a plan (made here, or handed over by the roadmap or a shared link), its list of exams with its path on the poster and Clear.
- **Advanced only** are the job role and retired filters, hiding certifications, areas, order, target dates, calendar, checklist, vouchers, next steps, Copy link, the choice of download parts and "Hide explanations".
- A new control is advanced (`data-advanced` in the markup) unless most visitors need it. Text only for the simple view is `data-simple`, legend entries about retired certifications are `data-legend-advanced`.
- The choice is kept in the browser (`msfthub.certPoster.advanced`). Switching back to the simple view resets the filters but keeps the plan.

The rest of this file describes the page with advanced mode on.

## The map

Columns and rows:

- Microsoft's solution areas run across, split into one column per product family. Cloud & AI Platforms has Azure Infrastructure, Azure AI and Azure Data (by exam prefix); AI Business Solutions has Microsoft 365, AI Business, Power Platform and Dynamics 365 (by hub area, with the AB certifications that certify one product family placed in that family's column by the overlay; AB-100, AB-620, AB-730 and AB-731 stay in AI Business). Then come Security, GitHub (a column of its own, where Microsoft's poster spreads it over Specialty and Security) and Microsoft Office Specialist (which Microsoft's poster leaves out).
- Fundamentals, Associate, Expert, Specialty and Business run down. Microsoft's poster has one Role-based row for Associate and Expert. The MOS certifications are all in Business.
- A certification that belongs to two neighbouring columns has its tile across the line between them, in a lane under the row (`posterBridges` in the overlay): AZ-401 between Azure Infrastructure and Azure AI, DP-420 and DP-800 between Azure AI and Azure Data, AB-650 between Microsoft 365 and AI Business.
- A column takes a second stack of tiles when a row would be more than six tiles high (`STACK_HEIGHT`).
- **The one tier classifier of the hub** is `posterRowsByExam` in `cert-poster.mjs`: it gives each exam the row it is shown in (its first live certification's). The test fails when an exam page's How to Prepare card disagrees with it (a Business row needs the Business card, Fundamentals the Fundamentals card, every other row the Role-based card).

Where the facts come from:

- Nothing on the poster is written by hand. A certification appears when the New Exam Monitor records it in `learn-exams.json` and the hub has a page for one of its exams. It takes its badges from `exam-status.mjs` and its prerequisites from `related-certs.ts`.
- **Retired** certifications come from Learn's "Recently retired" tables, which the Retiring Exam Monitor stores in `retirement-schedule.json` (Learn keeps a row for 12 months). One that Learn retired is on the map, greyed and behind "Show retired", when the hub has a page (live or archived) for one of its exams. A retired exam whose certification went on with another exam (AI-900, AZ-800, AZ-801) is listed in that certification's details as an earlier exam.
- **Retiring** certifications (every exam is RETIRING) are off the poster until "Show retiring", off by default, is switched on, except planned or earned ones, which always show.
- **A replacement** comes from `retiring-exams.json`, or from the overlay's `replacements` for the retirements that file does not cover, each with its Microsoft source.
- **A handshake icon** marks a certification that counts toward a Microsoft AI Cloud Partner Program designation, and its details name the designations. They are read at build time from the designation tabs of the hub's partner guide (`src/content/docs/guide/partneremployees.mdx`, `partnerDesignations` in `cert-poster.mjs`), by the exam pages it links or by the certification's name, so editing the guide updates the poster.
- **The overlay** (`src/data_files/cert-poster-overlay.mjs`) holds the few facts Learn's data cannot give:
  - the exams of the two combined MOS certifications, whose Learn pages the monitor reads as one exam each, and the certifications they are earned by collecting (`prerequisiteCertifications`, all of them needed: drawn as prerequisites with the lock icon, the hover arrows and the plan's missing list). Each level of the MOS certifications is a group that ends with its combined certification, and those that count toward neither, the Excel exams for a job, are a group of their own under them;
  - the Specialty tier of the GitHub role-based certifications;
  - the column of the AB certifications that certify Microsoft 365, Power Platform or Dynamics 365, and the certifications between two columns;
  - a certification placed right after another in its cell, AI-200 after AZ-104 (`posterAfter`);
  - what each certification is about, in one sentence (`focus`, see "The next steps as a diagram").
- `tests/scripts/cert-poster.test.mjs` fails when the map reports a problem, a live exam page is on no certification, or a certification lands in the wrong cell.

Tiles, legend and hover arrows:

- The exam bar of a business, GitHub or Microsoft Office Specialist certification carries a mark of its type (a briefcase, GitHub's mark, the Office mark), so the types still differ when the poster is printed in grayscale. Planned and earned certifications have their badges for the same reason.
- The legend explains the certification types, every exam status (AT RISK and UPCOMING included), a tile's parts (on Azure Solutions Architect Expert, or the first live Expert with a prerequisite) and the prerequisite arrow (with that certification's prerequisite).
- Hovering or keyboard-focusing a tile draws arrows from each prerequisite to it and from it to each Expert it counts toward (never a retired one, as in the Related certifications dropdown; the tile's `data-prerequisites` and `data-toward`), plus a dashed amber arrow from a retiring or retired certification to the certification of its replacement exam (`replacedBy`). A retired certification draws only this arrow, no prerequisite arrows.
- The arrows are routed along the gutters with rounded corners and behind the other tiles, which fade. A selected certification keeps its arrows until the poster's background is clicked, and a hovered tile's path wins over the selection's fading.

## The visitor's plan

"Edit my poster" turns on draft mode, with three buttons on each certification:

- **a flag** adds the certification to the plan (outlined blue);
- **a check** marks it as already earned (outlined green; an earned certification counts as a met prerequisite);
- **an eye** takes it off the poster. The Areas chips of the panel hide every certification of a column at once, the same as its eye buttons (a solution area's name does all of its columns; planned and earned certifications are kept, and a tile across two columns goes with the second of them), so single certifications can be brought back. Once editing is done, a column whose certifications are all hidden leaves the poster and the poster refits.

The "My poster" panel shows the plan:

- Its exams are listed in one path for each poster column, from Fundamentals to Expert, with any missing prerequisite. The visitor can reorder a path by dragging or with the arrow buttons. An exam moved before its prerequisite's exam in the same path is flagged "You should take ... first", and "Reset order" restores the default.
- Under each exam it shows what the hub knows about it (`examBadges`: retiring with its date and replacement, at risk, upcoming, "In beta" with Microsoft's usual 10-12 week go-live window from `beta-exams.json`, and an upcoming or recent study guide change linking its changes page) and a target date. "Add the dates to my calendar" downloads an iCalendar file (`planCalendar`) with an all-day event per dated exam.
- "Voucher offers for your exams" lists the live voucher pages (with a `voucherCategory`, not ended) whose `linkedExam` or links name a planned exam, and the Beta Exams page for a beta one (`vouchersForPlan`).
- It shows its progress ("Progress: X of Y planned certifications earned", counting the earned ones as planned), overall and per path (`planProgress`).
- Every change to the plan can be undone: an "Undo" notice says what a change took away, Clear included, and Ctrl+Z works too (`undoMessage`).
- The choices are kept in the browser (localStorage).

## Next steps and the path

A plan also shows what usually comes next after each planned or earned certification.

- The next steps come from the relationships of `cert-relations.json` (by level, each with its own text; levels 1 and 2 are direct steps), turned into certifications at build time (`certNextSteps` in `cert-poster.mjs`). An exam stands for its most specific live certification, and a combined certification gathers the steps of its exams without its own parts.
- They are outlined with dashes on the poster and listed under "Next steps" in the panel, under the certification they follow from ("After Azure Administrator Associate · AZ-104"). Certifications on one path, where each is a direct next step of the one before, share a section ("After AZ-900 + AZ-104") with their stages as one list (`mergeStages`: each certification once, in the strongest stage that names it and with the text of that relationship, so AZ-305 is AZ-104's next step there and not also "too early" after AZ-900).
- Each stage is a level with its name and lead sentence as the explanation, and each certification of it has the text of its relationship (`notes`).
- A stage shows a button for every certification it lists and every other one its explanation names (`mentioned`, such as a prerequisite, marked "needed to earn it" unless another of the Expert's alternative prerequisites is held or planned, since one is enough). A button says "in your plan", "you have it" or "hidden on your poster" when that is so. The text never names an exam without a button: the test of `certNextSteps` fails when an explanation names an exam that has none.
- "+" adds a certification to the plan, and selecting one scrolls the poster to its tile. A next step hidden on the poster has a "Show" button next to its "+".
- A stage whose next steps are all planned or earned is left out. When nothing is left the panel says so: where a path ends (AB-100, GH-500) that nothing usually comes after it, otherwise that everything that usually comes next is planned or earned.
- **Folding.** The stages of an "After ..." section from level 3 on fold into a closed "More options (N)" box (`foldStages` in `cert-poster-plan.mjs`), unless the section has no level 1 or 2 stage, which keeps all of it open. A box the visitor opened stays open when the panel redraws, and the print and download copies show the boxes open. The diagram folds the same next steps, and the roadmap's results do too.
- "Show my path" (the arrows from what the visitor holds through the plan) and "Show next steps" (the dashed outlines, their arrows and the panel's next steps, shown as a list by stage or as a diagram) switch the two parts off on their own, each kept in the browser.
- The poster, and the list a phone shows, mark only the next steps that the panel shows in the view that is open (`listedSteps` for the list, `drawnSteps` for the diagram, handed to `planPath` as `marked`): the weaker ones behind a closed "More options" box get their outline and their arrows while that box is open (`markSteps`). A download keeps the marks of the screen, and the next steps under its plan are all there.

The path's arrows:

- They run from what the visitor holds, through the plan, to those next steps, only up a level or across, solid into the plan and dashed into a suggestion, and are hidden while a tile is hovered. A suggested certification passes the path on upwards and to its Experts through their prerequisites, so a beginner's path runs AZ-900, AZ-104, AZ-305.
- Earned certifications are green, planned ones blue and recommended next steps purple.
- The plan's own arrows run down the right of the tiles and the suggestions down the left, except that the arrows of a Fundamentals certification, and of a certification with two or more plan arrows down its column (AZ-104), all leave its left side as one trunk down the gutter that splits off into each target. A suggestion from the same certification takes the lane outside that trunk (AZ-900: AZ-104 by the tiles, AI-200 outside it).
- Arrows of different certifications never share a lane, an arrow comes into a tile above where one leaves it, and a route that would cross a tile goes round it.
- A certification the plan reaches through a certification of its own at the first level above Fundamentals takes its arrow from that one, not also from the Fundamentals certification that leads to both (AZ-305, AZ-802 and AZ-140 from AZ-104, not from AZ-900).

## Addresses

- "Copy link" shares the plan as `?plan=<slugs>&hide=<slugs>&earned=<slugs>`, with `&order=<codes>` for the order of the exams and `&targets=CODE:YYYY-MM-DD` for their dates. An older link's `&areas=<column ids>`, and areas saved by the older version, become hidden certifications. It warns when the link is longer than 2,000 characters; on a phone with a share sheet it is "Share link" and opens it.
- `?exams=<CODE>,<CODE>` plans the certifications those exams earn, and `?held=<CODE>,<CODE>` marks the certifications those exams earn as earned. That is how the Certification Roadmap hands its result to the poster.
- `#<slug>` opens the details of a certification.

## Downloads and print

- "Download" saves the visitor's poster: without the edit buttons, hidden certifications and hidden areas, with their plan under it. It comes in light or dark colours and opens on the colours of the site.
- The menu's "Include" switches choose the poster, the plan and the next steps (kept in the browser), so a file can hold only the steps. A part with nothing in it is disabled, and with nothing chosen the download buttons are.
- **HTML:** a file that works offline, has its own light/dark switch and prints the same way as the PDF.
- **PDF:** printed from that same page in a hidden frame. Both print the whole poster on one page the size of the poster (`@page` sized by the page's script) and keep its colours (`print-color-adjust: exact`), so the browser's Save as PDF gives the poster at full size.
- **PNG:** drawn in the browser from the downloaded page through an SVG image, with the fonts put into it (`posterPng`, sizes by `pngScales`).
- The downloads keep the dashed outlines, the arrows (each point is tied to its start or end tile, and the downloaded page redraws them after its own layout) and the next steps under the plan.
- "Print a checklist" (also "Checklist" in the Download menu) prints the plan as a list to tick off on ordinary paper, with each next step once.
- "Hide explanations" takes the introduction and the legend off the poster, on the page, in print and in the downloads, and the browser remembers it.

## Size, full screen and phones

- On a wide screen the page opens with the poster in full screen (Esc, "Exit full screen" or "About this poster" shows the page around it). While the cookie banner is up the full-screen poster keeps room under it.
- The poster is scaled to fit the window, or the page column outside full screen. The zoom buttons, + and - enlarge it in steps up to its real size, 0 fits, and Ctrl with the wheel (or a touchpad pinch) zooms around the pointer. Beyond the fitted size it scrolls sideways and can be dragged with the mouse.
- Below 48rem the page shows a list instead (each column, row by row, with the same search, filters and draft buttons) and a List / Poster switch. The list tags next steps "Next step", and the Poster view opens at 50% rather than fitted.
- On a phone:
  - the job role and the two Show switches fold behind a Filters button (with a count of the filters that are changed);
  - a sticky bar of area links jumps through the list and marks the area being read;
  - "My poster" folds to its title until edited ("Show details"), and a link that carries a plan (`?plan=`, `?exams=`, `?held=`) opens scrolled to it with its details shown;
  - the list's draft buttons carry their words (Plan, I have it, Hide / Show), buttons and exam codes are at least 2.25rem high, a certification's details slide up from the bottom, and the drag grip is left out on touch screens (the arrows reorder).

## Search

It says how many certifications match, Enter opens the best match (`searchRank`: exam code or name before job roles), and the poster says so when none does.

## Where else the map shows

- **The page's Markdown copy**, which "Ask AI" hands over, is the phone's list with the exams and the prerequisite of each certification (`posterList` and `posterOutline` in `cert-poster.mjs`).
- **The picture of a shared link** (`socialImage` in its frontmatter, a field any docs page may set) is `/certs/guide/certification-poster/social.png`, drawn at build time from the poster's layout.
- **The MCP worker** serves the same map: its bundle has `certifications` (`buildCertifications` in `mcp-worker/scripts/bundle.ts`), and `msfthub_list_certifications` and `msfthub_get_certification_path` answer from it. An exam code counts in any spelling, "AZ104" or "Exam AZ-104", and a name that fits several certifications is answered with those instead of a guess (`matchCertifications` in `mcp-worker/src/tools/certifications.ts`).
- **Links between the pages:** the poster links the Certification Roadmap once `src/content/docs/guide/roadmap.mdx` exists, its footer links its own page, and the details of a certification link the Mega Diagram's.

## What the page has to keep doing

Each point was a fault found by testing it in Chrome, Firefox and WebKit, the engine of Safari, in December 2026.

- **Scaling.** Only `posterScaler` (`cert-poster-scale.mjs`) makes the poster smaller. It uses CSS `zoom` where that shrinks everything alike and otherwise (Safari, or a visitor's own smallest text size) a transform inside `[data-poster-room]`, which then takes the size the poster is drawn at. The downloaded file carries the module's own text, so it imports nothing. On paper the poster is scaled to one sheet (`sheetScale`), by the page when it is printed and by the downloaded file in a browser that ignores the file's own page size; the plan starts on a page of its own.
- **Tiles between two columns** (`placeBridges`) are placed from the top of their row, under the lowest tile of their two columns, after every change of what is shown and before the arrows are drawn.
- **Downloads.** The copy leaves the details of the tiles out, because nothing opens them in a file, and brings the drawings of its icons (`bringIcons`): an icon on the page is a `<use>` of a `<symbol>` that may sit anywhere else on it. The PNG is enlarged with CSS inside the SVG, not with a `viewBox`, which WebKit draws wrongly. Look at a picture before calling it right. The site's own fonts are put into every download (`fontsForDownload`), so that the HTML file works offline and the PNG, which can load nothing, has them at all: a font that it does not find is replaced by the browser's own without an error, so when the fonts of the site change (`global.css`), make a file and a picture and look at them. The plan in print and in the downloads has labels in place of the buttons, which would do nothing there, and is written when printing starts (`fillPrintPlan`).
- **Icons in a `<template>`** are not `Icon` components, `is:inline` or not: astro-icon draws an icon where the page uses it first and points at that drawing everywhere else, and a first use in a template (or an inline one) leaves the rest of the page, such as the Ask AI and Share menus, without it. They are an `<svg>` with `<use href="#ai:...">`, and their drawings sit in a hidden element at the top of the component.
- **Storage.** The page reads and writes it only through `browser-storage.mjs` and works without it. Two open tabs keep the same plan (`takeOver`, on the `storage` event), and so does a page the browser's Back brings back. When Back loads the page again, Chrome fills in the job role and the boxes once the script has run, and says nothing: the page applies them on `pageshow` (`applyFilters`), and the simple view, which has no filters, clears them.
- **Links.** A link that names no certification of the poster leaves the visitor's own plan alone and says so. A certification may be both earned and hidden. `#<slug>` opens the details also when the certification is hidden by a switch (retired, retiring), and closing them leaves the visitor where it stands (`placeOf`: its tile, or its item in a phone's list). The browser jumps to that tile by itself after the script has, which is what the tiles' `scroll-margin-block` is for.
- **Opening.** The page never opens at its top on a wide screen (full screen), nor on a phone when the address names a plan or a certification, so a cover (`[data-poster-cover]`, with the words "Opening the poster…" after a moment) hides it from the first paint until `setUpPoster` starts. It needs the script beside it, goes at `load` whatever happens, and is never in a download.
- **Keyboard.** Everything behind the full-screen poster is `inert`, the cookie banner and the cookie settings excepted. Esc closes one thing at a time: a dialog, the Download menu, the text of the search, full screen; leaving full screen puts the page back where it was scrolled. The order buttons are switched off with `aria-disabled`, so that they keep the focus, and the name of each edit button starts with its visible words ("Hide ..." turns into "Show ..." instead of being pressed). No press loses the focus: when a control goes away with it (an item that leaves the list, the Download menu, "About this poster", a print dialog), the focus goes to the next one of its kind, the menu or the page's title.
- **What was pressed stays where it is.** The panel above the poster and the list grows and shrinks with the plan, and Safari does not hold the page in place: `keepPlace` keeps the pressed tile or item (after "Undo" the one in the middle of the screen) at its height, on the page and in full screen.
- **Double clicks.** `ignoreStrayClicks` (the roadmap has it too) drops a click that follows another one at once and at the same place but lands on something else, because the first one changed the page: otherwise it answers a question or follows a link the visitor has not seen. It goes by place and time, not only by the browser's click count, which phones do not always give, and a click without a place (the keyboard) always counts.
- **Files** are saved by `saveFile` alone. It keeps the file's address for minutes: a phone asks first and reads the file after the answer.
- **Search** finds an exam code with or without its hyphen ("az104").
- **Few areas left, or none.** The poster then has a last track that gives its heading and legend the room they need (`--head-room`), the same in every browser: a track sized by its content comes out differently in each. `emptyNote` (`cert-poster-plan.mjs`) says why nothing is shown: everything is hidden, the search only finds certifications the visitor hid, or it finds none.
- **Target dates** lie between 2000 and 2099. Nothing is kept while a year is half typed. When the field is left, what stands in it counts: a two-digit year is completed, and an empty or impossible date takes the kept one away. The page reads the field on `input`, because Safari reports a `change` only when the field is left.
- **An exam that two planned certifications share** is listed once, under the one that needs the fewest exams.
- **High contrast.** Borders carry the outlines (`--ring`), because the browser takes shadows and backgrounds away.

## The next steps as a diagram

"Next steps" in the "My poster" panel, List / Diagram, advanced mode only. `src/utils/cert-poster-diagram.mjs` works out what hangs from what (`planForest`), what folds (`foldForest`), the place of every box (`diagramPlaces`) and the lines (`diagramRoutes`, `diagramLines`); `src/assets/scripts/certification-diagram.ts` puts the boxes on the page and draws the lines; what a box says is in `certification-poster.ts`. `tests/scripts/cert-poster-diagram.test.mjs` checks the rules below over every certification, every pair and 2,500 random plans.

- Every certification held or planned is in it once, and so is every next step of the list. A line is always a relationship of `cert-relations.json` or a prerequisite.
- It folds the same next steps as the list (`foldStages`): those stand behind one dashed "More options (N)" box under the certification they hang from, which names their exams. Opened, the box stays where it is and its next steps follow it (AZ-104 opens with AZ-305, AZ-401 and SC-500; the other seven are in its box). A step stays when it brings a prerequisite that the list shows.
- A certification of the plan hangs from its prerequisite (AZ-305 from AZ-104), otherwise from the strongest relationship to it that is a direct step (level 1 or 2) or within one poster column (AZ-700, AZ-802, AZ-120 and AZ-140 from AZ-104, not from AZ-900). Without one it starts a tree of its own ("Starting from ...").
- A next step hangs from its prerequisite (SC-100 from SC-200), otherwise from the nearest level that leads to it. One that several trees lead to is drawn once, in the tree of its own poster column, with a line from each of the others (SC-500 under SC-200, with a line from AZ-104); those trees sit side by side.
- A prerequisite still to get stands in front of its step (AI-103, then AI-500), but only when none that counts is held, planned or a next step in its own right (AB-410 stays the level 1 step of PL-900 and does not move in front of AB-100, its level 5 step). Holding a certification with a single prerequisite counts as holding that one (AI-500 for AI-103). Of more than three alternatives only those of the poster column it hangs in (otherwise its own) are shown, and none when those are still more than three: the dropdown lists them all.
- A retiring certification is a next step only when its replacement is held or planned.
- A step recommended before the next certification of the plan, but not required (GH-700 between GH-900 and GH-300), sits beside the first with a dashed line into the second.
- All trees share one grid of columns and rows with one box to a cell. The next certification of the plan is under the one it follows, with one or two next steps on its left and more on its right. Lines run only in the free strips between the boxes, each certification's in a lane of its own, so they may cross but never run together or through a box. The plan's lines have the plan's colours, the others are grey.
- Below 48rem the same trees are an outline: one box under the other, indented under the one it follows.
- The lines are drawn again whenever a box changes its size (prerequisites opened, fonts loaded, the panel shown, the window resized). The scroll position stays on every change, "+" and "Show" keep the focus on their certification and bring it into view, and the mouse can drag the diagram (`src/assets/scripts/drag-to-scroll.ts`, which the poster uses too).
- A box says what the certification is about (the overlay's `focus`, one for every certification on the map that can still be earned, written from Learn's audience profile and, for the Microsoft Office Specialist exams, from the skills outline; `cert-poster.test.mjs` fails for a certification without one). A next step says why it follows: the text of its relationship with the certification it hangs from or, without one, its `focus` and what `stepContext` in `cert-poster-plan.mjs` can say from the data ("Builds on ...", "Related to ..., but not a direct next step", "Takes you from <area> across to <area>"), never a level or a roadmap label. Below that come the status of its exams and, for a certification with prerequisites, a "Certification prerequisites" dropdown that lists them by name with their exam codes linked, under the rule that at least one of them (all of them for a certification earned by collecting) must be active (`prerequisiteNote`).
