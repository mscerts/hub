# Mega Diagram

_The rules for `/certs/mega-diagram/` and its parts in `tools/mega-diagram/`. The relationships it draws are the ones of the roadmap: see "What comes after an exam" in [roadmap.md](roadmap.md). Repo-wide rules live in [AGENTS.md](../../AGENTS.md)._

`/certs/mega-diagram/` (`src/pages/certs/mega-diagram.astro`) shows every certification of the map with every relationship of `cert-relations.json`, the prerequisites, the replacements and the exams that share study material. It is there for people who want to **dig in and read**: a click on a tile opens its details, and everything there is to know about a certification stands there. The drawing is raw and complete on purpose.

- It is not a guide page (decided 2026-12-23): it does not live under `/certs/guide/` and has no entry in the sidebar; the pages of the roadmap and the poster link it.
- It fills the whole window, so it has no navbar, no cookie banner and no analytics, and it has no Markdown copy and no legacy aliases (`src/utils/deployment-redirects.mjs`).
- The site's search knows it by its name and its description, a hidden text in the page (`data-pagefind-body`).

## Building it

- The site builds the page from the data of the day (`sitePage` in `page.mjs`; its links to the hub stay in the same tab).
- `node tools/mega-diagram/build.mjs` writes the same page as one file that also works straight from the disk, `tools/mega-diagram/mega-diagram.html`, with its data (`model.json`). Both are committed: run it after a change to one of the parts or to the relationships (`tests/scripts/mega-diagram.test.mjs` fails until you do). Statuses and dates in this copy are as old as the last build. It also names the certifications that have no long description yet.

## The parts

`page.mjs` puts them together:

- `build-model.mjs` collects the data.
  - An exam's study guide is its newest recorded version, but never an older guide that Microsoft's page showed by mistake for a while (`newestGuide`, with the rule of the Study Guide Changes pages).
  - The level, the exam time and the validity in Full mode are the exam page's (`examFacts`, `docs/site.md`).
  - An address from a monitor's data goes through `hubLink`, which adds the hub's code (`#u44`, `WT.mc_id`). A course that Learn removed is not linked, and the announcement in `beta-exams.json` takes the place of the links the New Exam Monitor found.
- `descriptions.json`, written by hand: the long description of each certification. It is written from the skill lines of its recorded study guide, never from its title or its audience profile, which often promise something else: count the verbs of the skills first, and say so where the skills do not back the profile up. A certification without a long description shows its `focus` sentence.
- `products.json`, written by hand: the products and technologies a study guide can name, and under `examProducts` the app of each Office exam, whose outline names it only in passing or is not recorded.
- `template.html` is the page: the drawing, the details, the filters, the search and the keys.
- `read.mjs` lays out a long description to be read: what it is about, "Who it is for" (from "The audience ..."), "What it covers" (every part written as `Name (20-25%, 7 skills): ...`, or `Name (7 skills): ...` for an outline without weights, as a list where it is written as `topic (what is in it), topic (...) and topic (...)`) and "Good to know" (the rest). No word may be lost, and a test checks that for all of them, so keep to this way of writing.
- `view.mjs` holds the rules: what a set of filters shows, the number behind every value, the search, the reading order, the filters in words and in the address, the places of the tiles and the paths of the lines. A change to a rule goes there or into `read.mjs`, with its test. Neither imports anything or touches the page, because their text is copied into it.
- `help.html` is the help: one short window over the diagram, opened by the Help button (or the ? key), that says in a line each what the filters do. It replaced a help page of thirteen parts, which the maintainers found far too long, and it is about the filters, not about the mouse and the keyboard (both decided 2026-12-23). So it stays brief: what a line, a level or a badge means is said where it stands on the diagram. A test fails when it grows past 140 words, or does not name every filter as the page does.
- `welcome.html` is the message that opens over the diagram at every launch until the visitor ticks "Don't show this again"; a changed message opens again for everybody. It needs a title (`<h2 id="welcomeTitle">`) and a text. Both are placeholders until the maintainers write them.
- `social.mjs` draws the picture of a shared link, the diagram in miniature as it opens (`/certs/mega-diagram/social.png`, `src/pages/certs/mega-diagram/social.png.ts`, made from the data of the day). Its colours are copied from `template.html`, and a test fails when they differ. The page is no docs entry, so its social card is written by hand in `src/utils/social/cards.mjs`.

## The filters

**They choose what is on the diagram, and nothing else** (decided 2026-12-23): no filter, preset or count that answers a question, such as what replaces what or which steps come most recommended. The details, the roadmap and the poster do that.

- In a ticked group (area, type, status, kinds of line) everything is ticked at the start; in the others (product or technology, job role) nothing is, and a tick keeps what has at least one of the ticked values. A certification has to fit every group.
- A tick in "One by one" and the certification in focus win over the other filters.
- A line shows when both of its ends do. The diagram opens without the prerequisite and shared content lines; Full mode adds the prerequisite lines and everything else the hub knows.

## Reading

- Every exam a text names links to its own details, and the browser's Back returns to the place where the visitor was reading (`sessionStorage`).
- `‹` and `›` go through the shown certifications area by area.
- Opening the details never moves the diagram unless they would cover the tile.
- From afar a tile shows its exam code, nearer its name, and close up the card (`data-zoom` on `#stage`).

## The address

It is the view: `#area=security`, `#focus=AZ-104&steps=2`, `#lines=1,2&status=-retired` (a list that starts with a minus says what is left out) and `#open=AZ-104` for the details, which every certification's details on the poster link by slug ("Read about it on the Mega Diagram"). A name the diagram does not know is said and changes nothing. Links that people keep use these words, so do not rename one.
