# The two versions of a course: the upcoming course

_Runbook of `scripts/course-next.mjs`, `scripts/lib/course-next.mjs`, `scripts/lib/course-version.mjs` and `scripts/course-versions-backfill.mjs`. Repo-wide rules live in [AGENTS.md](../AGENTS.md). The course file is described in [courses.md](courses.md), the versions of a study guide in [study-guide-changes.md](study-guide-changes.md), the watch that tells a person a course is behind in [monitors/course-guide-watch.md](monitors/course-guide-watch.md)._

When Microsoft announces other skills for an exam, the guide's page carries the new version while the old one is still what the exam measures. A course page that follows one version is then wrong for someone: for people who sit the exam before the day, or after it. The goal is a course page with two tabs while a change is upcoming: the course for the skills measured today, and the course for the skills measured from the announced day.

**It is all built** (seven slices of the plan on the board): the data and the tooling that produce the second course, the page with two tabs and its switch on the day, what serves the version in force (the Markdown copy, Ask AI and search), the Course Guide Watch's part, the promote script and the exam page banner's link. No exam has an upcoming course yet: none of the 43 courses was behind its guide on 2026-11-16, so the tools have run on replays of real history and on test fixtures, not on a real change. "Known limits" at the end lists what to watch for the first time.

## The files

| File                                          | What it is                                                                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/data_files/courses/<CODE>.json`          | The course in force. Unchanged format; its `inputs.guideVersion` names the guide version it follows.                    |
| `src/data_files/courses/<CODE>.next.json`     | The upcoming course. The same format, plus `pending` while it is not complete.                                         |
| `src/data_files/courses/<CODE>.previous.json` | The course the one in force replaced, kept by `course-promote.mjs`. The same format. See "The previous course".      |

The tools that list the courses (`course-status.mjs --all`) only read `<CODE>.json`: a `.next.json` file is not a course of the list. The Course Guide Watch reads it beside its course and says where it stands (see below).

### `inputs.guideVersion`

A course names the version of its study guide it follows, as in the guide's history file (`src/data_files/study-guide-history/<CODE>.json`): `{ "n": 2, "asOf": null, "firstSeen": "2026-11-02" }` (`asOf` is a day, or a month such as `2027-03` when the guide names no day: the upcoming course then takes over on the 1st, and the tabs read "before March 2027" and "from March 2027"). It matters because the live guide page may already carry an upcoming version: a course is checked against the version it names (`node scripts/course-file.mjs validate <CODE>`), not against the page. With `guideVersion` the `guideHash` may be left out (an upcoming course has none: the history keeps no hash of a version).

- The builder (`scripts/course-build.mjs`) writes it: the newest version of the history with the course's tasks that the hub had already seen on the day the course was built.
- `node scripts/course-versions-backfill.mjs [--write]` named the version of every course that existed on 2026-11-16 the same way (43 of 43 matched). Run it again after a course was added by hand; it leaves a course that names a version alone, and reports a course no version matches (it is out of date).
- The validator checks the shape and, with the history, that the version exists and says the same `asOf` and `firstSeen`. `validate CODE.next` also requires it.

## Carrying a course forward

`node scripts/course-next.mjs build <CODE>` (add `--write` to write the file) takes the course in force and the upcoming version of the guide, the newest version of the history when it is dated ahead (`--version N` names one), and pairs the tasks with the same rules as the Study Guide Changes page (`src/utils/guide-changes/diff.mjs`):

| Pair       | Rule                                                                                             | The upcoming course                                                         |
| ---------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| same       | the same task key and the same words                                                             | picks and their decisions carry over untouched                              |
| moved      | the same words under another key                                                                 | the picks carry over under the new key                                      |
| reworded   | other words under the same key, or with at least 55% of the words shared (`CONFIRM_SIMILARITY`) | the picks carry over; below 80% (`CARRY_SIMILARITY`) a person confirms them |
| added      | no counterpart                                                                                   | no picks, listed in `pending.added`                                         |
| removed    | no counterpart in the new guide                                                                  | gone, with its picks                                                        |

**A key is not the whole task.** Each part of a task key is cut at 60 characters, so a change at the end of a long task leaves the key as it was. Until 2026-12-22 such a task counted as `same` and its rewording was not marked (six tasks of AB-100, AB-210, DP-750, DP-800 and SC-200). Case, punctuation and a plural s are not a change of words. Tasks of one group whose first 60 characters are equal have keys that end in `-2`, `-3` by their order, so equal words are paired before equal keys: when the first of them leaves, the second one keeps its own picks and decisions under the key it takes over.

**Renames the words miss.** After the pairing above, a skill group that kept most of its tasks under a **new title** and has as many tasks left over on each side as the old group (at least one) pairs them by position, as `reworded`, when every pair shares at least one word (2026-11-26: AB-620's "Create an agent flow" became "Create a workflow" and "Monitor agent flows" became "Monitor workflow runs", which the word-share rule alone counted as two tasks leaving and two new). Their similarity is low (below `CARRY_SIMILARITY`), so a person confirms them (`confirm` or `reject`, below) before their picks are trusted. A group that kept its title is never paired this way (a removed and an added task in it are as likely two different tasks), nor is a group whose leftovers differ in number, nor a pair with no word in common. This is `pairTasks`; the Study Guide Changes page has its own pairing and is not affected.

Weights, domain and task titles come from the new guide. A skill group that continues a group of the course keeps its fundamentals; a new one gets `pending.foundations`. The title decides (the same title, in the same domain first), and a group Microsoft **renamed** is found by its tasks: it continues the group that at least half of its tasks come from, unless another group of the guide already continues that one (`continuedGroups`, 2026-12-25; before that AB-250's "Deploy Dynamics 365 Contact Center" lost eight Learn modules when it became "Administer Dynamics 365 Contact Center" with the same four tasks). A renamed group is therefore no reason for a rewrite, and the decisions about its fundamentals move with it. The audience profile is the new version's (the validator compares it with the guide version the course names); the build says when it differs from the course in force, so a person can look at the prerequisite concepts. `rejected` entries follow their tasks. Nothing is read from the network.

**A rewrite is not patched.** When more than half of the tasks are new or reworded (`MAJOR_SHARE`, the "largely rewritten" rule of the Changes page), or a domain or a skill group appeared or went, `build` stops and says why: build the course with the whole pipeline ([course-build.md](course-build.md)) from the upcoming version. `--force` patches anyway.

### `pending`

```json
"pending": {
  "added": ["<task key>"],
  "confirm": [{ "key": "<task key>", "was": "<old wording>", "similarity": 0.6 }],
  "foundations": ["<domain>/<group>"]
}
```

The upcoming course is **complete** when there is no `pending` (`isComplete`). Only a complete one is shown as a tab (see "The page with two versions").

- `node scripts/course-next.mjs status <CODE>` lists what is left and validates the file against its version.
- `confirm <CODE> (--all | TASKKEY...)`: the carried picks of a reworded task still fit.
- `reject <CODE> TASKKEY`: they do not; they go and the task is built like an added one.
- `follow <CODE>`: Microsoft put out another version of the guide with the same tasks, usually with another day. The upcoming course names that version from now on; its picks, and what is left to do, stay as they are. It refuses a version with other tasks (build the course again with `build <CODE> --write --force`, or delete the file when the change is off).
- For a task in `pending.added`, `node scripts/course-search.mjs <CODE> --gaps --course src/data_files/courses/<CODE>.next.json` finds the pages ([course-search.md](course-search.md)): `--print` lists them for a person to choose from, without it they go to the judge.
- `merge <CODE> --from FILE`: the picks of the tasks in `pending.added` and the fundamentals of the groups in `pending.foundations` are taken from a course file the pipeline built from the same version (a built course with only those tasks judged is enough), and cleared from `pending`. A build that judged only some groups does not see the picks the upcoming course carried over, so a page it picked may already be shown elsewhere: the merge keeps the carried one, drops the merged pick, and a task left without a module (or documentation page) of its own gets the same pointer to the task that shows it as the builder writes (`overlaps`, `docOverlaps`, never pointing to a group's fundamentals; the pointers the build wrote are followed to where the page is shown now). The modules the merged picks use are added to `inputs.picked` (unused ones are pruned), and `rejected` entries for the merged tasks and group fundamentals are carried too.

Every command that writes validates first and writes nothing when the file would not be valid.

### The decisions

The decisions file (`src/data_files/course-decisions/<CODE>.json`) is keyed by task, and a moved or reworded task has a new key (a long task whose end was reworded keeps its key). Nothing is written to it while the course in force still uses the old keys. `rekeyDecisions` (`scripts/lib/course-next.mjs`) moves the decisions to the new keys and drops those of removed tasks; it is for the moment the upcoming course takes over (`course-promote.mjs`, below). The picks of the upcoming file carry their own `decision`, so nothing is lost meanwhile.

## The page with two versions

`node scripts/course-file.mjs render <CODE> --out <page>` writes the page of the course in force, as always; when `<CODE>.next.json` exists beside it, is valid against the version it names and is **complete**, it writes the page with two versions instead (`renderCourseVersions`, `scripts/lib/course-render.mjs`). An upcoming course that is not complete, or whose version states no day, leaves the page as it was and the command says why; a broken one stops the render. A page that was rendered this way has `<CourseVersions>` (`src/components/CourseVersions.astro`) around the two courses.

- **Tabs, only when the content differs.** "Current, until <day before>" (first, the default) and "Upcoming, from <day>". Each holds a whole course, with its own audience profile. When the two courses differ only in wording (every difference is a reworded task: no task is new or leaves, no card is added, removed or moves; `versionsDiffer`), there are no tabs: the page is **one course** (`renderCourseSingle`, `<CourseVersions single>`), the newer one, with each reworded task marked "Reworded from <day>" in a neutral badge and one line saying the modules and documentation pages are the same; each reworded task also has the old wording under it ("Was: ..."), so the reader need not open the Changes page. The Changes page still shows the wording word for word. The page has the ids of an ordinary page, no day and no script, and the exam page's banner then links the course page without `#upcoming`.
- **What the page says above the tabs.** One box, the study guide banner above the page (see "The notice on the course page"): it says how big the change is, which tab is yours ("Taking the exam before <day>? Use the Current tab. On <day> or later? Use the Upcoming tab.") and what the course gained and lost. The page itself has no caution box: each tab opens with one line (what the tab is for and what the colours mean) and a strip of what it marks, counted ("8 tasks reworded", "12 tasks new", "46 cards ending", "3 cards moving"; `sideCounts`), so the numbers can be checked against the cards. A switch above the tabs, "Show only the tasks that changed", hides every task, skill group and domain without a mark, and "On this page" then lists only the others (worked out in the browser, `CourseVersions.astro`, which sets an attribute on what did not change and never a class: the docs shell styles only the headings without one). A link to a task that the switch hides (a note "It is listed once, under ...") turns the switch off and goes there. A changed audience profile is marked on its heading ("Updated from <day>", `diffAudience`, both versions) so the switch keeps it; the profile is not compared line by line.
- **Headings are plain HTML** with ids that start with `current-` or `upcoming-`, so Astro does not list every domain twice; the links between the tasks of one version use those ids. "On this page" is read from the page's source instead (`courseHeadings`, `src/utils/guide-changes/course-headings.mjs`): the page is built with the first tab's headings, without the marks, and in the browser the list follows the open tab (`setTocHeadings`, `src/components/docs/client/toc.ts`): opening the other tab, by hand or by a link into it, exchanges the list. The two version tabs carry `data-course-strip`, and the script and the styles go by that mark: on a page without them (one course, or after the day) the "Learning | Documentation" tabs of the tasks stand in the same place. From the effective day the list is the upcoming course's, also on a page built before the day.
- **Marks** come from the difference between the two courses (`versionMarks`, the same pairing as the build): a new task (green, underlined, badge "New from <day>"), a reworded task (green and underlined in the upcoming tab with a line "Was: <old wording>" under it, its old wording with "Reworded from <day>" and a line "Now: <new wording>" in the current tab; `versionMarks` keeps the other side's wording in `was`), a task that leaves (**grey** while the change is upcoming, badge "Ends <day before>", because the course in force is what the exam measures until then; **red** on the page with a previous course, badge "Left <day>", because it is gone), and the cards that differ: `LinkCard`'s `change` and `tag` give a tint and a text label. A page only one version links is **green** ("New from <day>") or, in the course in force, **grey** (`change="ending"`, "Ends <day before>"); on the page with a previous course the old course's cards are **red** ("Until <day before>"), because red means gone; a page that both versions link but in different places is **yellow** and the tag names the task on the other side, or "Fundamentals of <skill group>" ("Moves to: <task>" on the old side, "Moves here from: <task>" on the new one; "Moved to" and "Moved here from" on the page with a previous course; a long task name is cut at 70 characters). Every card of a new or leaving task is marked like any other, so a heading marked new never has unmarked cards: its cards are green, or yellow when the page was under another task before (decision of the maintainer, 2026-12-19). A page is listed once per course, so "moved" is a statement about where the page is, not about how often. The fundamentals of a skill group are compared like a task, with those of the group it continues, so that the marks add up to the numbers in the banner (decision of the maintainer, 2026-12-30: until then the banner of AB-620 counted 20 new and 52 dropped pages and only 17 and 48 were marked). Colour is never the only cue, the same rule as the Changes page. There is no limit: a course that is mostly new or reworded is marked like any other (decision of the maintainers, 2026-11-26: the page exists to show what differs, and a page with no marks shows nothing). `MAJOR_SHARE` only decides whether `course-next build` patches the course or asks for the whole pipeline.
- **The switch on the day.** From the effective day (UTC, the day itself counts) the component renders only the upcoming course, with no tab strip, no marks and no notes (until `course-promote.mjs` has made it the course in force, whose page then has the Current and Previous tabs, see "The previous course"). The build decides, and a script decides again in the browser (the same `daysUntil` as the exam page's banner), so a page built before the day is right on it. The next build after the day renders the same, and `course-promote.mjs` (below) replaces the course in force by the upcoming one and renders the single page again.
- **`#upcoming`** opens the upcoming tab (the exam page's banner links it, see below).
- A page that is not rendered this way is byte for byte what `render` wrote before: `render` of all 43 courses was compared with their committed pages.
- `node scripts/course-source.mjs <CODE> --check <page>` reads markdown headings; do not point it at a page with two versions (check the course files with `course-file.mjs validate` instead).

### What serves the version in force

- **The Markdown copy** (`/certs/courses/<code>.md`, `serializeMdx` in `src/utils/markdown/serializeMdx.ts`) of a page with two versions is the course in force on the day the site is built: the first tab's course until the effective day, the upcoming course from it, as ordinary Markdown headings, without the marks, their badges, the other version's wording ("Was: ...", "Now: ...") or the notes about them. While the change is upcoming or recent the copy opens with the page's banner in words, which says when the skills change and which version the copy follows (`changeMarkdown`, [study-guide-changes.md](study-guide-changes.md)). A page that is one course (`<CourseVersions single>`, the versions differ only in wording) is copied whole, with the newer wording, the version its opening note names. (From 2026-12-19 to 2026-12-22 those pages had only their opening note in the copy, and the copies of the others had the "Was: ..." text in their headings; `tests/scripts/serialize-mdx.test.mjs` now compares the copy of every such page with the tasks of its course.) The text of the MCP server is made by the same program (`mcp-worker/scripts/bundle.ts`), for the day it is deployed. The copy is static, so after the effective day it changes at the next build, not at midnight; the page itself flips in the browser.
- **Ask AI** (the page actions, `DocsPageActions.astro`) points an assistant at that Markdown copy on every course page (`/certs/courses/...`), not at the HTML with both tabs. Exam pages are unchanged.
- **Search** (Pagefind) does not index the upcoming tab while it is a tab (`data-pagefind-ignore` around it in `CourseVersions.astro`), so a search finds the course in force; from the effective day the page is rendered without the tab and the upcoming course is indexed. The wrapper is in the built HTML; the index itself was not queried for it.

### Taking over: `course-promote.mjs`

`node scripts/course-promote.mjs <CODE>` says what it would do; `--write` does it, once the day the upcoming skills count from has come (`--force` skips the day, for a version that states none). It refuses an upcoming course that is not valid against the version it names, one that is not complete, or one whose day has not come; and, with `--force` as well, one whose version Microsoft replaced before its day, or whose tasks are not what the exam measures any more. It then:

1. keeps the course in force as `<CODE>.previous.json` (see "The previous course"), writes `<CODE>.next.json` as `<CODE>.json` and deletes the upcoming file;
2. moves the decision list to the new task keys with `rekeyDecisions` and drops the decisions of tasks and groups that are gone (the keys come from `rekeyBetween`, computed from the two courses on the day);
3. renders `src/content/docs/courses/<code>.mdx` again, now with the new course in the first tab and the course it replaced in the second.

The page needs no promotion to be right on the day (it flips by itself); the script keeps the files in step. The Course Guide Watch's "take over" issue points at it. The decisions are the part that cannot be undone by the page: run it before the next rebuild of the course.

### When Microsoft moves the day, or takes the change back

The day is written into the page (`<CourseVersions effective="...">`), so a page that nobody renders again would switch on the old day. The Course Guide Watch opens its issue for these cases the next morning:

- **The day moved, the tasks are the same** (`moved`): `node scripts/course-next.mjs follow <CODE>`, then `render`. Until then the exam page does not link the Upcoming tab.
- **Other tasks were announced instead** (`stale`): build the upcoming course again (`build <CODE> --write --force`) and finish it as usual.
- **The change is off** (`leftover`): the course in force has the skills of the newest version, and an upcoming course is still beside it. Delete `<CODE>.next.json` and render the page. The same status finds an upcoming course that is left when Microsoft goes back to the old skills after the new ones had counted for some days.

- **Microsoft's page shows an older guide for a while**: nothing to do. The announced version stands, and so do the upcoming course and its tab; when the page has the announced version again under another number, the course made for it is still the one for it (`firstRecorded` of `state.mjs`).

`render` leaves out an upcoming course whose version was replaced before its day, and says why. Which version counted is decided in one place, `neverCounted` of `src/utils/guide-changes/state.mjs` ([study-guide-changes.md](study-guide-changes.md#tabs)); `replacedBeforeItsDay` of `scripts/lib/course-version.mjs` asks it for the version a course names.

### The link from the exam page

While the change is upcoming and the upcoming course is complete, the exam page's study guide banner has a second link, "See the course for the upcoming skills", to the course page with `#upcoming` (the tab opens). It is in `GuideChangeBanner.astro`, fed by `guideChangeFor` (`src/utils/guide-change.mjs`, which loads the `.next.json` files at build time; the rule is `src/utils/guide-changes/course-link.mjs`). The banner's script hides the link when the change is in effect, because the tab no longer exists then.

### The previous course

Once an upcoming course has taken over, the page of the course has two tabs, like the Changes page of a study guide: **Current, from <day>** (the course in force, the default) and **Previous, until <day before>**. The same marks as in the upcoming view show what differs: new and reworded tasks and new cards in green in the first tab, tasks that left and cards the current course no longer has in red in the second (`renderCoursePrevious`, `previousLabels`; the pairing is `versionMarks`, so the two tabs always agree with each other and with the Study Guide Changes page). When the two courses differ only in wording the page is one course with the reworded tasks marked, as for an upcoming change (see above), and has no Previous tab.

- **The rotation is the promotion.** `course-promote.mjs --write` writes the course in force as `<CODE>.previous.json` (the previous course of before is gone: only one is kept) and the upcoming course as `<CODE>.json`. Then it renders the page, which finds the previous file beside the course. Nobody maintains the previous file by hand. A course that never changed has none, and its page is the plain one.
- **The page needs no day.** The day in the tab labels is `inputs.guideVersion.asOf` of the course in force; there is no script. The page is the plain one when the previous course follows the same or a newer version, or the course in force names no day.
- **An upcoming course comes first.** While an upcoming course is shown (the page with the Current and Upcoming tabs), the previous course is not: the page has two tabs at most. The page returns to Current and Previous when the upcoming course has taken over. Only one previous course is kept: the next promotion replaces it with the course then in force.
- **What serves the version in force** is unchanged: the Markdown copy, Ask AI and the first tab are the course in force, and `CourseVersions.astro` keeps the previous tab out of search (`data-pagefind-ignore`).
- **Checking.** `node scripts/course-file.mjs validate <CODE>.previous` checks a previous course against the guide version it names. It is not checked against live Learn pages (`--live`): a module or page that Microsoft has since removed is part of what the old course was. The tools that list the courses (`course-status.mjs --all`, the Course Guide Watch, the version backfill) read only `<CODE>.json`.
- **Old links.** The previous tab links the old course's Learn pages. If Microsoft removes one, the Learn URL Check and the Link Checker report it like any other card on a page; take the card out of `<CODE>.previous.json` and render the page again.

### The notice on the course page

The course page has the same study guide banner as the exam page, while the change is upcoming or recent (30 days): how big the change is (the colour and the first words: grey "MINOR CHANGE", amber "MODERATE CHANGE", red "MAJOR CHANGE"; `changeSize` in `src/utils/guide-changes/state.mjs`, the same tiers as the plain-language sentence, so a rewrite is always major), what Microsoft changed in plain words, a link to the change page, and a line about the course that tells the reader which tab is theirs (see `courseNote` in `course-link.mjs`; the page's view, tabs or one course, is decided by `courseView` in `src/utils/guide-change.mjs` from the same two courses `course-file.mjs` renders). After the 30 days the box goes and the tab labels and the one line above each tab remain. It needs no step: promoting the upcoming course (`course-promote.mjs`) updates `inputs.guideVersion`, and the line follows.

The banner also says what the change did to the content of the course, in words: "Compared with the previous course, the course adds 3 Microsoft Learn modules and 8 documentation pages and drops 1 Microsoft Learn module and 5 documentation pages." (it compares the two courses and does not say the guide caused each page: a course edit made between the two versions is in the numbers too) (or that none were added or removed). While the upcoming course is complete the numbers are worked out from the two courses (`courseContentChanges` in `src/utils/guide-changes/course-content.mjs`: the pages each course links once, fundamentals included, so a page that only moved to another task counts for nothing). Promotion deletes the old course, so `course-promote.mjs --write` records the numbers in `src/data_files/course-changes.json` (`{ "<CODE>": { "<guide version>": { from, asOf, modules, docs, other } } }`), and the banner reads them from there for as long as it shows. The file is written by the script and committed with the promotion; do not edit it by hand. `tests/scripts/course-link.test.mjs` covers the wording; the runbook of the banner is in [study-guide-changes.md](study-guide-changes.md#the-banner-and-the-30-day-window).

### The Course Guide Watch

The watch ([monitors/course-guide-watch.md](monitors/course-guide-watch.md)) reads `<CODE>.next.json` beside the course and compares it with the upcoming version: with no file it asks for `course-next build` (or, for a rewrite, the whole pipeline); with a file that is not complete it lists what is left; with one that is out of date it lists the differences; with a complete one it **closes** the issue (the page shows both versions until the day). On the day, with the course in force behind and the upcoming course complete, it raises a "take over" issue that points at `course-promote.mjs`. When Microsoft moves the day or takes the change back, it asks for the steps above.

## Decisions of the maintainers (2026-11-16)

- Two files per exam, not a list of versions inside one file: the whole course toolchain assumes one course per exam, and the switch becomes a file move.
- The upcoming tab is shown only when the upcoming course is complete.
- A change of weights alone gets no second tab (the Course Guide Watch already ignores it).
- The Markdown copy of a course page, Ask AI and the search index serve the version in force today.
- Headings inside tabs are plain HTML, so Astro's "On this page" list does not repeat both versions; the list is read from the page's source and follows the open tab in the browser (see above).
- The page switches on the effective day at build time (and in the browser), like the NEW badge and the banner on the exam page, so nobody has to act on the day; a script then promotes the upcoming file.

## Known limits

Things to watch the first time a real change comes:

- **The browser-side switch** (a page built before the effective day, opened on or after it) uses the same `daysUntil` as the exam page's banner and was tried only in its build-time form; the first real change is its first real test.
- **The Markdown copy is static**: after the effective day it changes at the next build, not at midnight.
- **Ask AI** points at the Markdown copy on every course page, not only on pages with two versions (the page actions cannot tell which have versions).
- **Decisions are moved at promotion**, not before; a full rebuild of the course in force during the window still uses the old keys, which is right.
- **`course-status.mjs`** still compares a course with the live guide page; the Course Guide Watch is the check that knows about versions.
- **Replays, not a real change**: the page, the marks and the commands were checked on DP-700's real history replayed as an upcoming change (one direction of it) and on fixtures.

## Tests

`tests/scripts/course-next.test.mjs` (the pairing, the update and rewrite rules, the carried picks, the pending list and its commands, the decision keys, the marks and labels of the page with two versions, its rendering, and the command lines on the example course) `course-version.test.mjs` (the version of a course, the validator's new checks and the backfill), `course-promote.test.mjs` (the take-over, its refusals, the decision keys and `follow`), `course-link.test.mjs` (the banner's link) and `serialize-mdx.test.mjs` (the Markdown copy of a page with two versions, before and from the effective day, and of an ordinary page). Offline; no network and no learnsync.
