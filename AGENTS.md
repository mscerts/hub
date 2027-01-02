# Agent Instructions — Microsoft Certification Hub

> For AI coding agents working on this repository.
> This file is loaded into every session, so it holds only what every task needs. The rules for one kind of work are in the files listed under "Read Before You Start".

---

## Identity

You are working on **msfthub.com** — a community site providing free study-material collections for Microsoft certification exams. Be direct, efficient, and preserve the existing code style.

Maintainers plan work on a private task board. If `.tasks.local.json` exists in the repository root, follow the Task Board section below; otherwise ignore it.

---

## Project Context

- **Repo:** https://github.com/mscerts/hub
- **Site:** https://msfthub.com
- **Stack:** Astro 7, native MDX content collections, Tailwind
- **Package manager:** pnpm (do not use npm or yarn)
- **Build:** `pnpm build` = Astro checks, static build, and Pagefind indexing with `astro build --force` → output in `dist/`
- **Preview:** `pnpm dev` for local development

---

## Content Rules

- **No exam dumps.** Ever.
- **No inventing** URLs, IDs, dates, names, or course titles. Verify against Microsoft Learn.
- Use the Microsoft Learn MCP tools (`microsoft_docs_search`, `microsoft_docs_fetch`, `microsoft_code_sample_search`) for that verification when they are available. If you could not verify something, say so instead of guessing.
- Preserve all tracking params (`?WT.mc_id=studentamb_165290`, `#u44`).
- Prefer official Microsoft resources and Microsoft-maintained GitHub repositories. Third-party resources must be reputable and directly relevant.
- Verify exact resource titles and destination URLs before adding them. Never infer labs, courses, assessment IDs, release dates, voucher details, or MeasureUp products from URL patterns alone.
- Keep rendered output identical when refactoring — don't redesign pages.
- Edit with the editor, not terminal redirection. Re-read files right before editing.

---

## Read Before You Start

The rules for one kind of work are in a file of their own. **Read that file before you touch such a page or such code, also for a small change.** Its rules count as much as the ones here, and the tests check many of them.

| Your task | Read first |
| --- | --- |
| The page of a beta exam: its banner, its timeline note, the days after it leaves beta | `docs/pages/beta-exams.md` |
| An exam that Microsoft is only considering, or one that may change or be replaced | `docs/pages/potential-and-at-risk-exams.md` |
| A lab page, or hands-on material for an exam | `docs/pages/labs.md` |
| A voucher page: a new, upcoming, paused, recurring or ended offer, and beta vouchers | `docs/pages/vouchers.md` |
| The Certification Roadmap, or what comes after a certification (`cert-roadmap.json`, `cert-relations.json`) | `docs/pages/roadmap.md` |
| The certification poster, or the map of all certifications behind it (`cert-poster*.mjs`) | `docs/pages/certification-poster.md` |
| The Mega Diagram (`tools/mega-diagram/`): its page, its filters, its descriptions | `docs/pages/mega-diagram.md` |
| A course page (`courses/`), its data or its tools | `docs/courses.md` |
| The Study Guide Changes pages, and the banner about a change | `docs/study-guide-changes.md` |
| Resources that exam pages lack | `docs/missing-resources.md` |
| How pages are rendered: layout, tabs, search, pictures, Markdown copies, the archive, styles, fonts | `docs/site.md` |
| A file in `.github/workflows/`, or how the MCP server is deployed | `docs/workflows.md` |
| A monitor (a scheduled check that opens issues): its script, its tracker or one of its issues | its runbook, listed in `docs/monitors/README.md` |

- Code, tests and these files change together. A new monitor comes with its runbook and a row in `docs/monitors/README.md`.
- New guidance goes into the file it belongs to, and into this one only when every task needs it. `tests/scripts/agent-docs.test.mjs` fails when this file grows past its limit, and when a text names a section that does not exist.
- This repository is public, so "Board content stays private" (under Task Board) applies unchanged to these files, to the issues the monitors write, and to code comments and commit messages.

---

## Task Board (private)

The board is a private GitHub Projects board. It is the source of truth for what to work on and for handoffs between sessions, agents, and people. Use it only through the helper, run from the repository root:

```bash
node scripts/tasks.mjs <command>
```

| Command                                                                            | Purpose                                                                |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `list`                                                                             | Open items (`--all` includes Done, `--mine` shows only yours)          |
| `show <ref>`                                                                       | Title, status, priority, due date, owner, link, and the item's Log     |
| `start <ref>`                                                                      | Claim the item: sets you as assignee                                   |
| `note <ref> "<text>"`                                                              | Append a timestamped line to the item's Log                            |
| `add "<title>" --body "<text>"`                                                    | Create a new item (default Status, or `--status`/`--priority`/`--due`) |
| `link <ref> <pr-url>`                                                              | Record the pull request on the item                                    |
| `status <ref> "<option>"` / `priority <ref> "<P0\|P1\|P2>"` / `due <ref> "<date>"` | Set the item's category, urgency, or due date                          |
| `done <ref>`                                                                       | Move the item to Done                                                  |
| `unclaim <ref>`                                                                    | Release your claim: clears the assignee                                |
| `archive <ref>`                                                                    | Archive the item (hides it from `list`)                                |

`<ref>` is the REF column from `list`. Run `node scripts/tasks.mjs help` for all options.

### Workflow

1. At the start of a session, run `list`. If the user named a task, `show` it and read its Log; otherwise ask which item to take instead of picking one yourself.
2. Before editing files for an item, run `start <ref>`. If it reports the item is claimed by someone else, stop and tell the user. Historical task prompts under `.github/prompts/` were removed; use current source code and the maintained runbooks under `docs/` instead.
3. Run `note` when you make a decision, hit a blocker, or end a session: what changed, what is left, and what the next agent needs to know. The Log is the only handoff between sessions and tools, so write it for a reader with no other context. If you can't finish it and won't be returning to it, also run `unclaim` so someone else can pick it up.
4. After opening a pull request, run `link <ref> <pr-url>` and `note` that it's ready for review. Run `done` only when the user confirms the work is finished.
5. If you notice something worth doing outside the current task, don't add it to the board immediately — see "Surfacing things you notice" below.

If a board command fails (not configured, authentication, missing option), stop and report the error. Don't edit `.tasks.local.json`, change `gh` authentication, or modify `scripts/tasks.mjs` to work around it.

### Surfacing things you notice

While working on anything else, if you find room for improvement or an issue unrelated to the task at hand, present it to the user before continuing — describe what you found and why it matters — instead of silently fixing it or filing it away.

- If the user approves or rejects it, that's the end of it either way. Don't create a board item.
- If the user ignores it (moves on without addressing it, changes topic, ends the session), gather as much context as you can — what you found, where, why it matters, and how you noticed it — and file it on the board yourself. See `.tasks.lifecycle.md` for which column and exact command to use.

### Column lifecycle and priority

Items follow an intended path as they go from idea to done, and once structured, each needs a priority (how urgent) alongside its column (what kind of work) — some moves need the user's confirmation first. This is documented in `.tasks.lifecycle.md` in the repository root — a local, gitignored file, not part of this public repository, since it names the board's private column structure and priority scheme. Read it before creating or moving any board item, or before setting a priority. If it doesn't exist on your machine, ask the user for the column names and rules instead of guessing. These rules describe normal operation — an explicit instruction from the user overrides any of them.

### Board content stays private

This repository is public. Never copy task titles, bodies, Log notes, plans, or refs/IDs into anything that reaches this repository or its GitHub pages: commit messages, branch names, pull request titles and descriptions, code comments, content pages, issues, or review comments. Describe public changes by what they do (for example, "Fix broken lab links on the SC-300 page"), not by the plan behind them. Links go one way: the board may point to public pull requests; public content never points to the board.

---

## Build & Verify

```bash
pnpm install --frozen-lockfile  # Install deps
pnpm build                      # astro check + astro build --force + Pagefind index
pnpm dev                        # Local preview
```

- Build must pass with 0 errors before committing.
- **Run what CI runs before you call work done** (any agent, any change; CI is `.github/workflows/ci.yml`, and a red CI on `main` is the one thing the maintainers do not want to find after pushing): `pnpm format:check`, `pnpm lint`, the **whole** `pnpm test:scripts` (not only the tests of the files you touched: a change can break a test of another area, such as a doc or a route baseline), and `pnpm build`. The only failures you may leave are ones that already fail on `main`, and the report says which (none today: the three `tasks-helper` tests that use a shell-script `gh` are skipped on Windows, which cannot start one, and run on CI's Linux). Compare with `git stash` or the CI log before calling a failure "old". A script or workflow you add comes with offline tests that CI runs too. `pnpm check:all` (`scripts/check-all.mjs`) runs all of them side by side with CI's other commands (the MCP worker's check and build; shellcheck and actionlint when installed) and prints one summary with the failing tests' names: about 2.5 minutes instead of about 5 one after the other. It runs the type check once, in the build (CI's `pnpm lint` ends with it too), `--only`/`--skip` pick steps, and the logs go to a temporary folder. `tests/scripts/check-all.test.mjs` fails when `ci.yml` runs a command it does not.
- **A test that passes on Windows can fail on the Linux runner.** Before pushing a new test, check it for: a clock used as a cache key or an ordering (`Date.now()` repeats within a millisecond on a fast machine; Node caches an imported module by its address, so a second `import()` of a rewritten file needs a unique address), path separators and drive letters, case-sensitive file names, CRLF in files read back (the repository is LF), and temp paths. Run a new test file several times in a row (`for i in 1 2 3 4 5; do node --test <file>; done`) to catch flakiness, and read a failing CI log (`gh run view <id> --log-failed`) instead of guessing. After the maintainer pushes, `gh run list --workflow CI --limit 3` shows whether the run is green; a red one that your change caused is yours to fix first.
- Anything that adds, moves or removes a public route needs its baseline refreshed in the same change (`pnpm exec astro build --force`, then `node scripts/verify-route-manifest.mjs --update`), and a changed `.mjs`, `.yml` or `.ts` file in the `format` globs needs `pnpm exec prettier --write` on it, because CI runs `pnpm format:check` (the script tests are a CI job of their own, so a formatting mistake does not hide a failing test). Content pages are not formatted: Prettier rewrites most of a page and breaks its commented-out tabs (`{/*` becomes `{/\*`), so `.prettierignore` names them and the contributor workspace (`.devcontainer`) leaves them alone on save.
- `pnpm build` runs `scripts/verify-public-routes.mjs` to guard the exam index, sitemap exclusions, critical legacy routes, the script behind every menu, the copies of the pictures, the Cloudflare redirect count, and every link to a section of a page (`#id`) or to a view of the mega diagram (`#open=AZ-104`, read by the diagram's own rules). `scripts/verify-route-manifest.mjs` checks the complete public-route baseline in `src/data_files/public-routes.json`, follows redirect chains, and verifies that configured GA4/GTM IDs are present in built HTML/JS. When deliberately adding/removing routes, first build with `pnpm exec astro build --force`, then run `node scripts/verify-route-manifest.mjs --update` and review/commit the baseline diff alongside the route change. The review copy of a course page (`courses/<name>-review`, `docs/courses.md`) is left out of the baseline, so generating or deleting one needs no update. The build also generates and verifies `dist/pagefind/pagefind.js`; use `pnpm preview` to test site search locally.
- Plain `pnpm dev` does not generate a Pagefind index, so search requires a completed production build.
- `astro build --force` clears the content-layer data store (`node_modules/.astro/data-store.json`) on every build. Cloudflare Pages restores that directory from its build cache, and the incremental loader keys entries on ID + content digest, so a file whose path changed but whose content did not (e.g. a case-only rename) would otherwise keep a stale `filePath` and fail with `Rolldown failed to resolve import "astro:content-layer-deferred-module?...fileName=<old path>"`. The full resync costs about one second on this site; do not remove the flag.
- `astro check` currently prints a few hints and no errors or warnings (mostly unused declarations, plus one deprecated `document.execCommand`). Do not introduce new unused-declaration hints.
- The build validates frontmatter/schema types, MDX syntax, TypeScript, collection uniqueness, and static rendering.
- The build does **not** validate external link availability, tracking parameters, assessment IDs, exam names, voucher accuracy, or duplicate content. Verify these manually against authoritative sources.
- When redirects change, test the old route against the dev server.
- Use `pnpm install --frozen-lockfile` for reproducible installs; commit `pnpm-lock.yaml` when dependencies change.
- No environment variables or secrets are required to build the site. Public analytics IDs live in `src/data_files/constants.ts` (`ANALYTICS`); `MainLayout.astro` loads Google Analytics, Clarity, and GTM only after analytics consent.

---

## CI/CD

- **Platform:** Cloudflare Pages
- **Build command:** `pnpm build`
- **Output directory:** `dist`
- **Node version:** 24 (current LTS)
- **Workflows and the MCP server:** `docs/workflows.md`

---

## Directory Structure

```
src/
├── components/
│   ├── sections/              # Landing, navbar/footer and misc sections; retained feature/testimonial templates
│   ├── docs/                  # Docs shell, navigation, templates and MDX components
│   ├── ui/                    # Shared site UI
│   ├── CourseVersions.astro   # Two versions of a course page: current and upcoming, or current and previous (docs/course-next.md)
│   ├── WikiList.astro         # Exam cards by directory prefix
│   ├── LabList.astro          # Lab index cards from labs/<area>/ pages
│   ├── VoucherList.astro      # Voucher cards by voucherCategory frontmatter
│   └── PartnerBadge.astro
├── content/
│   ├── docs/                  # Exam pages in aibusiness | azure | dynamics | github | microsoft365 | office | power | security,
│   │                          # plus guide/ (with roadmap.mdx and certification-poster.mdx, docs/pages/), prepare/, vouchers/, courses/, labs/<area>/ (one lab page per exam), labs.mdx (uses LabList),
│   │                          # studyguides/ (the hub's own study guide of a POTENTIAL exam, docs/pages/potential-and-at-risk-exams.md)
│   ├── archive/               # Retired exams, their lab pages and expired offers (docs/site.md)
│   └── blog/                  # Blog collection (authors, pubDate, cardImage, readTime, tags)
├── layouts/MainLayout.astro   # Global document shell, metadata, consent-gated analytics, full-page component initialization
├── pages/certs/               # Canonical wiki index, docs renderer and Markdown endpoint
│   ├── changelog/[code].astro # Study Guide Changes page of every exam page (docs/study-guide-changes.md)
│   └── mega-diagram.astro     # The Mega Diagram page, built from tools/mega-diagram (docs/pages/mega-diagram.md)
├── data_files/
│   ├── constants.ts           # Site metadata (title, description, SEO, OG)
│   ├── docs-sidebar.ts, exam-status.mjs, related-certs.ts, public-routes.json, resource-favicons.json
│   ├── faqs.json, features.json, mega_link.ts
│   ├── beta-exams.json, retiring-exams.json   # Beta and retirement trackers (docs/monitors/beta-and-retiring-exams.md)
│   ├── lab-repos-ignore.json, watched-sources.json, watched-channels.json   # Edited by hand (lab-repo-check.md, source-watch.md, channel-watch.md)
│   ├── news-notes.json        # Edited by hand: our own sentences under Microsoft's posts on the News page (rss-publish.md)
│   ├── cert-roadmap.json, cert-relations.json, cert-poster-overlay.mjs   # Edited by hand: the questions of the roadmap, what comes after each certification,
│   │                          # and the few facts Learn's data lacks (docs/pages/roadmap.md, docs/pages/certification-poster.md)
│   ├── learn-courses.json     # Written by the Learn Course Tracker; the maintainer's decisions are in it
│   ├── study-guide-history/   # <CODE>.json: every version of each covered study guide, written by the New Exam Monitor
│   ├── courses/               # <CODE>.json: the course of an exam, <CODE>.next.json its upcoming and <CODE>.previous.json its former version (docs/courses.md)
│   ├── course-decisions/      # <CODE>.json: what the maintainer decided about the pages of a course; every rebuild applies it (docs/course-gates.md)
│   ├── course-audience/       # <CODE>.json: the resources chosen for the audience profile of a course (docs/course-audience.md)
│   ├── blueprint-surveys/     # <CODE>.json: the skills of a Microsoft blueprint survey, for the course of a POTENTIAL exam (docs/courses.md)
│   └── *.json                 # Every other tracker is written by its monitor script and described in that monitor's runbook:
│                              # applied-skills-cache, channel-videos, course-videos, lab-registry, lab-repos, learn-content-watch, learn-exams,
│                              # learn-url-check, link-failures, measureup-products, missing-resources (the audit script,
│                              # docs/missing-resources.md), partner-designations, retirement-schedule, rss-publications, skills-hub-posts, skills-hub-surveys,
│                              # data-days-watch, source-watch, voucher-challenges, voucher-review
│                              # (course-changes is written by scripts/course-promote.mjs, see docs/course-next.md)
├── utils/voucher-fields.ts    # Schema of the optional voucher fields (voucherEnds, reviewBy, linkedExam, voucherStarts)
├── utils/content-pictures.mjs # Smaller copies of the pictures on the content pages (docs/site.md > Pictures)
├── utils/voucher-upcoming.mjs # isUpcomingVoucher() and the frontmatter reader behind the UPCOMING voucher tag
├── utils/guide-changes/       # Study Guide Changes: diff, state, render, codes, load (docs/study-guide-changes.md)
├── utils/guide-change.mjs, guide-change-date.mjs   # What an exam page needs (card, banner) and the 30-day window
├── utils/cert-*.mjs, assets/scripts/   # The rules of the roadmap and the poster, and the poster's browser scripts (docs/pages/roadmap.md, docs/pages/certification-poster.md)
├── utils/early-scripts.mjs    # The build step that starts the scripts of the roadmap, the poster and the mega diagram with the page on the live site (docs/site.md)
├── utils/browser-storage.mjs, double-click.mjs   # The browser's storage, which can be blocked or full; a double click presses nothing on the screen after it
├── content.config.ts          # Content schemas (docs, archive + blog collections)
astro.config.mjs               # Redirects and Astro integrations
public/
├── _headers                   # Cloudflare Pages HTTP headers: security, robots, how long browsers keep a file
└── resource-favicons/         # Cached normalized 32px grayscale external favicons
assets-reference/microsoft-cloud-icons/ # Non-deployed Microsoft Cloud product icon library
mcp-worker/
├── scripts/bundle.ts          # Builds content-bundle.json from src/content/: the text of the Markdown copies (serializeMdx), with safety checks
│                              # (course.ts cuts a course into its skill groups, former.ts describes retired and renamed exams and closed offers)
├── src/                       # Cloudflare Worker MCP server (Hono, Streamable HTTP JSON-RPC, read-only tools; search.ts: the exam search; course-sections.ts: the outline
│                              # of a course and its parts; skills-change.ts: a coming change of an exam's skills;
│                              # tools/certifications.ts: the certifications and the path after one, from the map of the poster)
└── tests/                     # Worker protocol, security, HTTP, and tool unit tests (pnpm test:mcp)
scripts/
├── lib/                       # Shared plumbing of the monitor scripts (docs/monitors/README.md > Shared plumbing)
├── archive-retired-exams.mjs  # Moves the page and lab page of every RETIRED exam into the archive (docs/monitors/archive-retired-exams.md)
├── beta-note.mjs              # Prints the :::note timeline of a beta exam page (docs/pages/beta-exams.md)
├── course-*.mjs               # The course tooling (study guide scope, candidates, proposals, search, judging, gates, builder, rebuild check, labs,
│                              # placement); start from docs/courses.md and the docs/course-*.md it links. course-next.mjs and
│                              # course-promote.mjs make and promote the upcoming course of an exam, keeping the one it replaced as <CODE>.previous.json (docs/course-next.md)
└── *.mjs, *.sh                # One dependency-free script per monitor, plus new-exam.mjs, tasks.mjs and the audits
tools/mega-diagram/            # The diagram of every certification and relationship: the parts of its page, and the same page as one file (docs/pages/mega-diagram.md)
tests/
├── scripts/                   # Offline tests of the scripts, the workflows and the docs claims (pnpm test:scripts)
│   └── helpers/               # Shared helpers (scratch git remote for the commit steps, workflow file reader, concurrent-tests.mjs, cert-sample.mjs: frozen data for the examples of the roadmap and poster tests)
└── fixtures/                  # Trimmed real pages, feeds and API answers that only the tests read
.github/
├── workflows/                 # CI and the monitors' schedules (docs/workflows.md)
└── dependabot.yml             # Weekly update of the pinned GitHub Actions and the npm packages
docs/
├── courses.md, course-*.md     # The course file and its pipeline; course-next.md: the two versions of a course
├── study-guide-changes.md     # Runbook of the Study Guide Changes pages: data, version rules, views, banner
├── pages/                     # The rules for one kind of page: beta-exams, potential-and-at-risk-exams, labs, vouchers, roadmap, certification-poster, mega-diagram
├── missing-resources.md       # The audit of resources that exam pages lack
├── site.md, workflows.md      # How the site is built; the rules for .github/workflows/
└── monitors/                  # Runbook of each monitor and an index (README.md)
```

## Content Collections

### `docs` collection

Uses the local schema in `src/content.config.ts`, including:

```ts
voucherCategory: z.enum(["100%", "50%", "Special"]).optional();
voucherEnds: voucherDate.optional(); // last day of the offer, YYYY-MM-DD
reviewBy: voucherDate.optional(); // day to re-check the offer, YYYY-MM-DD
linkedExam: examCode.optional(); // exam code the offer is tied to, e.g. AB-650
voucherStarts: voucherDate.optional(); // first day of an offer that has not started, YYYY-MM-DD
```

`voucherCategory` is used by `VoucherList.astro` to auto-categorize voucher pages. `voucherEnds`, `reviewBy` and `linkedExam` are defined in `src/utils/voucher-fields.ts`, are read by the Voucher Review Monitor (`docs/monitors/voucher-review.md`) and are all optional (see `docs/pages/vouchers.md`). The News page uses two of them (`docs/site.md` > "News Page"): `voucherEnds` for the calendar of exam dates and `linkedExam` for the news about that exam. `voucherStarts` changes the voucher pages themselves: the site reads it (`src/utils/voucher-upcoming.mjs`) to tag an offer UPCOMING, and the monitor lists a page that still carries it on or after that day. A date may be written bare (`2026-10-31`, which YAML turns into a Date at UTC midnight), as an unquoted midnight timestamp (`2026-10-31T00:00:00Z`, the very same Date) or quoted (`"2026-10-31"`); all of them come out as a Date. A quoted timestamp, an unquoted date with any other time of day, or a day that does not exist (`2026-02-31`) fails the build.

### `blog` collection

Schema: `title`, `description`, `authors` (array with name/image), `pubDate`, `updatedDate?`, `cardImage`, `cardImageAlt?`, `readTime`, `tags?`, `draft?`

---

## Conventions

### Exam Pages

- One MDX file per exam at `src/content/docs/<area>/<CODE>.mdx`
- Canonical routes are lowercase under `/certs/`: `/certs/azure/az-800/`, `/certs/power/pl-300/`
- Filenames are uppercase: `AZ-800.mdx`, `PL-300.mdx`
- `<area>` ∈ `aibusiness | azure | dynamics | github | microsoft365 | office | power | security`
- Area mapping: `azure` = AZ-_, AI-_, DP-_; `aibusiness` = AB-_; `dynamics` = MB-_; `github` = GH-_; `microsoft365` = MS-* and MD-_; `office` = MO-_ (the Microsoft Office Specialist exams for Microsoft 365 Apps: MO-110, MO-111, MO-210, MO-211, MO-220, MO-230, MO-240, MO-310); `power` = PL-_; `security` = SC-*.
- **Microsoft Office Specialist (MOS) pages** (`office/`, back since 2026-12-10 after the Office pages were phased out on 2025-04-26; `/certs/office/` itself redirects to `/certs/`). Certiport delivers these exams, and a note at the top of each page says so. Learn has no study guide for them: the `<CODE> Study Guide` card links the exam skills outline PDF that the exam's Learn page links ("Download exam skills outline" or "Exam <CODE> skills outline"; MO-210's file is named `microsoft-certified-security-operations-analyst-skills-measured.pdf` but is the MO-210 outline). The New Exam Monitor reads that outline like a study guide (`scripts/lib/skills-outline.mjs`), so the Study Guide Changes card and page work as for any exam. The exceptions are MO-220, MO-230 and MO-240 (Excel for accounting, business finance and operational management, added 2026-12-27): their outlines have a layout that the reader does not know, so they have neither the card nor the change page (`UNREAD_OUTLINES` in `src/utils/guide-changes/codes.mjs`). The Office 2019 MOS exams (MO-100, MO-101, MO-200, MO-201, MO-300, MO-400, MO-500) are not covered: they are in `IGNORED_CODES` of `scripts/new-exam-check.mjs`, so they stay tracked without an alert. Their prepare card is the Business one.
- Astro collection IDs are lowercase regardless of filename case (`AZ-800.mdx` -> id `azure/az-800`), and the canonical renderer exposes them at `/certs/azure/az-800/`. Changing only a filename's case never changes its URL and needs no redirect. It does, however, poison Astro's incremental content-layer cache; `pnpm build` passes `--force` to clear that cache, which makes such renames safe.
- Frontmatter title is `<CODE> Study Materials`. The page shows it as its heading; the title in search results and browser tabs is made from the shared-link title, which has the exam name (`AZ-104: Microsoft Azure Administrator Study Materials | MSFTHub`, `pageTitle` in `src/utils/page-title.mjs`, also for the lab, course and Study Guide Changes page). A build fails when an exam page's title lacks the name.
- Store the verified official exam name in `examName` frontmatter. Write a concise, page-specific `description` using the exam code, relevant topics and resources actually present. Aim for about 140-160 characters where practical; do not reuse a fixed resource-list template or add em dashes. Index cards and monitors read `examName`, with legacy description parsing retained for older pages.
- Use the official exam name, not the certification name. Verify it against Microsoft Learn; these names often differ.
- Exam pages do not use `voucherCategory`.
- After creating a new exam page (or adding resource links to an existing one), run `node scripts/audit-missing-resources.mjs` and commit the regenerated `src/data_files/missing-resources.json` (`docs/missing-resources.md`).

### URL Formats (normalized — preserve these)

- **Exam (preferred when published):** `https://learn.microsoft.com/credentials/certifications/exams/<code>?WT.mc_id=studentamb_165290`
- Some beta/new exams use a certification slug instead of `/exams/<code>`; use Microsoft's verified current destination rather than forcing a URL pattern.
- **Study guide:** `https://learn.microsoft.com/credentials/certifications/resources/study-guides/<code>?WT.mc_id=studentamb_165290`
- **Practice assessment:** `https://learn.microsoft.com/credentials/certifications/exams/<code>/practice/assessment?assessment-type=practice&assessmentId=<ID>&WT.mc_id=studentamb_165290`
- **No `/en-us/`** locale segments, on Learn and on AI Skills Navigator: without one, both open in the visitor's language. Keep `?WT.mc_id=studentamb_165290` tracking params (Learn only; AI Skills Navigator links have none).
- **MeasureUp links** keep `#u44` fragment (code **MSFTHUB**).
- **Training course:** `https://learn.microsoft.com/training/courses/<code>t00?WT.mc_id=studentamb_165290` only after verifying that the course exists.
- **Internal links:** canonical docs paths start with `/certs/`, use lowercase, and normally have a trailing slash, for example `/certs/labs/azure/az-800/`.
- Third-party links such as GitHub and YouTube do not receive Microsoft tracking parameters.
- Practice assessment IDs are exam-specific and have no reliable public registry; obtain and verify each ID from Microsoft Learn.

### Exam Page Anatomy (canonical structure)

1. Frontmatter: `title: "<CODE> Study Materials"`, `description`
2. Imports from `@components/docs`: `LinkCard`, `CardGrid`, `Card`, `Tabs`, `TabItem`, `Aside`
3. Optional status banner: `:::tip` for beta/resource scarcity (every beta exam page also gets a separate `:::note` box with the beta timeline, see `docs/pages/beta-exams.md`); `:::caution` for retirement, replacement details, or an unconfirmed at-risk change
4. `<Card title="Get Started" icon="star">` -> Exam link, Study Guide link, the `<CODE> Study Guide Changes` card directly under it (see "Study Guide Changes card" below), optional Exam Labs/Case Studies link, and the matching How to Prepare LinkCard as the final resource
5. `<Tabs>` with `TabItem`s: Text, Videos, Tests, Paid, Misc
6. Closing `</Card>`, then a bare `<MeasureUpCard />` for an exam MeasureUp has products for: the card reads the exam code from the page's address and lists the exam's assessment and practice test (titles `MeasureUp Assessment` and `MeasureUp Practice Test`, `#u44` kept) from the MeasureUp Monitor's baseline, so a new, renamed or retired product reaches the page when the monitor commits the baseline and the site is built, and nobody writes an address into it. A page that shows another exam's products (a predecessor: AB-330, AB-400, AB-410, AI-200, AZ-401, AZ-802, SC-500) keeps the old form, `<MeasureUpCard>` with the verified LinkCards in a `<CardGrid slot="products">` (the `MB-330: MeasureUp Assessment` titles) and its `:::note` slots; once the predecessor is retired its cards and the note say so and a link that opens another product goes (`docs/monitors/measureup.md` > "Working the list"); the Tests-tab pair and the Paid-tab Certkit are still written by hand. The component owns subscription/discount copy; optional slots preserve page-specific wording and predecessor notes. If no products exist, keep the unavailable-material tip instead of adding an empty card. The card lists the MeasureUp bundles that include the exam by itself (from the MeasureUp Monitor's baseline, `docs/monitors/measureup.md`): do not write bundle links by hand.

Resource placement:

- **Text:** Official Learn courses/paths, documentation, and reputable written guides. The Learn page of the exam's own course is titled `Microsoft Learn`; a course that is no exam's own (`AI-3026`, `SC-5009`) is titled `Microsoft Learn <CODE> Course` with the course title as its description, and the Learn Course Tracker (see Videos) says which pages need it.
- **Study Guide Course card (Text tab):** an exam that has a course page (`src/content/docs/courses/<code>.mdx`, `docs/courses.md`) links it with `<LinkCard title="<CODE> Study Guide Course" href="/certs/courses/<code>/" description="A collection of Microsoft Learn modules and documentation pages, based on the study guide."/>` directly under the exam's own `Microsoft Learn` course card, or as the first card of the Text tab when the page has no such card yet (a beta exam). No `target="_blank"`. `node scripts/course-cards.mjs` adds missing cards and `--check` lists problems; `tests/scripts/course-cards.test.mjs` fails a course page that its exam page does not link, a misplaced card and a card without a course page. The course page's opening note names the same How to Prepare page as the exam page's own card (it is read from that card when the page is rendered). The course of a `POTENTIAL` exam follows Microsoft's blueprint survey instead of a study guide, and its card says so ("... based on the skills in Microsoft's blueprint survey."); the script picks the text.
- **Videos:** Verified video courses, exam reviews, and directly relevant technical sessions. Microsoft's instructor-led recordings are on YouTube (Microsoft Learn's channel) and are titled `Microsoft Learn <CODE> Course on YouTube` (`AZ-400: ` in front for a predecessor's, as elsewhere); link the short link `https://aka.ms/<CODE>onYouTube` (for example `https://aka.ms/AZ-104onYouTube`; Microsoft keeps it pointed at the current playlist, so the card survives a re-recording), and a `youtube.com/playlist` address only for a course whose short link does not resolve to a playlist (check where it leads before linking: an unknown code redirects to a Bing page). A series whose playlist is named after another course keeps that course's code in the title (`Microsoft Learn AZ-2008 Course on YouTube` on AZ-400, whose playlist is AZ-2008: DevOps Foundations). The Learn Course Tracker (`docs/monitors/learn-courses.md`) decides which exam pages a course belongs on (an exam course only on its exam's page, or temporarily its replacement's; any other course by relevancy, always confirmed by the maintainer) and reports a course card that is missing or whose course Learn removed. The Course Videos Monitor (`docs/monitors/course-videos.md`) opens an issue when a short link starts resolving, and flags the cards that link a playlist directly or whose short link leads to a deleted playlist or another course. Microsoft's exam prep videos ("Exam <CODE> prep videos" on the exam's Learn page) are titled `Microsoft Learn Exam Prep Videos` and link the short link without the hyphen of the code (`https://aka.ms/AB730-ExamPrep`); the description says so when it is a series. The same monitor reports new ones. A page with the older `Microsoft Learn Exam Readiness Zone` card keeps that one and gets no second card. The Learn "On Demand Instructor-led Training Series" (`learn.microsoft.com/shows/on-demand-instructor-led-training-series/...` and its `learn.microsoft.com/collections/...` lists) was retired by Microsoft and the maintainers had every such card removed on 2026-10-19: do not add one back and do not give a YouTube card that title.
- **Tests:** Free practice assessments and legitimate free tests. An exam whose assessment has moved to AI Skills Navigator has two cards at the top: `Microsoft Learn Practice Assessment (AI Skills Navigator)`, and below it the older Learn version as `Microsoft Learn Practice Assessment (Legacy)`; the Learn Content Watch compares the cards with Microsoft's list every day, and asks Microsoft's short links (`https://aka.ms/<CODE without the hyphen>-PA`) for the exams that the list does not name. Where the two differ, the list counts: the short links of GH-100, GH-200, GH-500 and GH-900 open AI Skills Navigator, but GH-100's shows no practice assessment there (maintainer, 2026-12-30), so those pages keep the Learn version alone. A BETA or newly launched exam whose own Learn practice assessment is not published yet opens its Tests tab with a `:::note` saying that Microsoft usually publishes it within 60 to 90 days after the exam leaves beta and reaches general availability, but that it can take longer (Microsoft says 60 days on its [list of practice assessments](https://learn.microsoft.com/credentials/certifications/practice-assessments-for-microsoft-certifications), which the note links, and 90 days in its December 2026 post; GH-600 had none after 97 days; the wording is in the pages of AB-330 and GH-700, and the NEW exams' variant, for example on AZ-401, leaves out "leaves beta and"). When the exam gets its own card, remove the note: `tests/scripts/practice-assessment-note.test.mjs` fails for a page that has both. The News page then announces the assessment by itself. An exam page that only links the predecessor's assessment (`AZ-400: Microsoft Learn Practice Assessment`) has no assessment of its own yet, so the note stays. Some study guides say the Practice Assessment is on AI Skills Navigator but link an address that opens another certification (seen for AB-210, AB-250, AB-400, AB-410, AB-620 and AZ-802, each settled once the Learn certification page, exam page and study guide agreed on an address labelled with the exam's own certification). AI Skills Navigator needs a sign-in, so the tooling cannot open such an address: the maintainer checks it signed in. Never add a wrong address as a card; until an address is confirmed, use a note saying that the exam "says that the Practice Assessment is on AI Skills Navigator, on the page of ..." the certification. AB-400 has its own card (its Learn exam page links an address labelled Microsoft Certified: Power Platform Developer Associate, the certification PL-400 was renamed from) while its study guide still links the PL-400 assessment, so the PL-400 card stays next to it.
- **Paid:** Paid courses, assessments, and practice-test products.
- **Misc:** Repositories, tools, communities, reference implementations, and supporting standards. Microsoft Agent Academy (`https://microsoft.github.io/agent-academy/`) belongs here only on exam pages where Copilot Studio / Copilot-and-agent building or administration is a core, named topic (not an incidental mention, and not a different Copilot product like GitHub Copilot) — currently AB-410, AB-620, AB-650, AB-730, AB-900.
- **GitHub Skills** (`https://github.com/skills/<course>`, the interactive courses listed at `https://learn.github.com/skills`; titled `GitHub Skills: <course title>`, no tracking parameter) go on the Microsoft GitHub tab of the GH lab pages (`docs/pages/labs.md`), not on the exam pages' Misc tab. GH-700's lab page holds only such courses, the ones that fit its study guide: the exam has no Applied Skill, and its Learn course (`gh-700t00`, from January 8, 2027) is classroom training without modules of its own. Its Microsoft Learn and Applied Skills tabs are commented-out placeholders until Microsoft publishes exercises or a skill for them.
- Keep all five exam tabs, even if some are empty. Sparse beta pages are expected.
- If an announced official course is future-dated, include its verified availability date in the description.
- Retiring pages retain valid existing resources and link to the verified replacement exam.

### Study Guide Changes card (all exam pages)

- Every exam page has `<LinkCard title="<CODE> Study Guide Changes" href="/certs/changelog/<code>/" .../>` on the line directly under its Study Guide card, with the Study Guide card's indentation and no `target="_blank"`. The change page it points to exists for every exam page and is built from `src/data_files/study-guide-history/<CODE>.json`; see `docs/study-guide-changes.md`.
- `scripts/new-exam.mjs` writes the card into every new page. `node scripts/study-guide-changes-cards.mjs` adds missing cards and `--check` lists problems; `tests/scripts/study-guide-changes-cards.test.mjs` fails an exam page without its card. The exceptions are a `POTENTIAL` exam, which has no study guide yet, and an exam whose skills outline cannot be read (`UNREAD_OUTLINES`, MO-220, MO-230 and MO-240): no card and no change page (see `docs/pages/potential-and-at-risk-exams.md`, and the MOS pages under Exam Pages).
- The history files are written only by the New Exam Monitor (and the one-off backfill, retired-guide, re-date and Internet Archive import scripts; `scripts/study-guide-history-archived.mjs` adds the version a guide had before our record from a saved copy of Microsoft's page, see "Older versions from the Internet Archive" in `docs/study-guide-changes.md`); do not edit them by hand. A version's date is a day, or a month for the GitHub guides that name only that ("The date of a version" there). Never link Microsoft's own change log table: it only rates skill areas "Minor" or "Major", our page shows the changed skills. The card is the only change an exam page needs: the banner under the exam tagline appears by itself while a change is upcoming or recent.

### How to Prepare LinkCard (all exam pages)

- Every exam page's "Get Started" card ends with a `LinkCard` to the matching `/certs/prepare/` guide: the last `LinkCard`-type resource (after Exam Labs/Exam Case Studies/GitHub Case Studies if present, otherwise right after Study Guide) and before any `RelatedCerts` component.
- Classification (verify against Microsoft Learn for any new exam before assuming):
  - **Fundamentals** -> `/certs/prepare/fundamentals/`: exam name contains "Fundamentals" (AI-901, AZ-900, DP-900, PL-900, SC-900), GitHub's "Foundations" tier (GH-900), and AB-900.
  - **Business** -> `/certs/prepare/business/`: AB-730, AB-731 (non-technical AI Business Professional/Leader tier) and the Microsoft Office Specialist exams (MO-*, Learn's role "Business User"). GH-700 is not one of them: Learn names business roles for it, but it is a fairly technical exam between GH-900 and GH-300, and like every GitHub role-based certification it is Specialty on the poster (decided 2026-12-21), so its card is the Role-based one.
  - **Role-based** -> `/certs/prepare/role-based/`: everything else (Associate/Expert/Specialty, all areas) — one page covers all three tiers.
- Wording:
  - Fundamentals: `title="How to Prepare for Fundamentals Exams" href="/certs/prepare/fundamentals/" description="Guidance on study time, resources, and readiness for Microsoft Fundamentals exams."`
  - Business: `title="How to Prepare for Business Exams" href="/certs/prepare/business/" description="Guidance on study time, resources, and readiness for Microsoft Business exams."`
  - Role-based: `title="How to Prepare for Role-Based Exams" href="/certs/prepare/role-based/" description="Guidance on hands-on practice, documentation, and readiness for Microsoft role-based exams."`
- No `target="_blank"` (internal link). Add this LinkCard, with the correct classification, to any new exam page.

### Components

- `RelatedCerts.astro` renders inside a closed dropdown (a native `<details>` whose trigger, "Related certifications", looks like the secondary button) and shows only official Expert certification requirements from `src/data_files/related-certs.ts`, with exactly two labels: `Prerequisite` and the reverse `Qualifies toward`. Each requirement records its Microsoft source. Alternative prerequisites mean at least one, not all; requirements apply to earning the certification, not sitting the exam. Every Expert's prerequisite is a certification the candidate must hold and keep active (`kind: "certification"`), AZ-401 included: its announcement says to pass AZ-104 or GH-300 and Learn's page lists no prerequisite, but the maintainers decided on 2026-12-12 that passing is not enough once the certification has expired and that prerequisites follow certifications, which change less often than exams. PL-400's prerequisite certification is now earned through AB-400; do not assume a replacement exam earns the same certification. Missing hub pages link to the explicitly recorded Microsoft certification pages. Preserve retirement/beta context, and do not add sibling or suggested-progression links. `src/utils/related-certs.mjs` works the cards out: it links exam pages only (an exam's course carries the same code), leaves out an Expert certification once its exam is retired, and marks a retired prerequisite, which still counts for people who hold it. Every exam page that a requirement names carries the component; `tests/scripts/related-certs.test.mjs` checks that, the names on the cards, and that each Expert certification Learn lists for one of our exam pages is recorded.
- Microsoft Learn (`learn.microsoft.com` and its subdomains) deliberately keeps the monochrome `simple-icons:microsoft` Windows mark in LinkCard, even when a cached favicon exists. Other external hosts prefer their cached icons. The DClouds cache entry is a manually extracted Digital China mark from its official event banner, not a published favicon; preserve it if refresh cannot retrieve a replacement.
- LinkCard uses local grayscale favicons from `src/data_files/resource-favicons.json` for known external hosts, falling back to the platform icon mapping. Internal links keep the book icon. Run `node scripts/resource-favicons-sync.mjs` to fetch missing icons, or add `--refresh` to refresh existing ones; `--list` previews discovered hosts and `--google-fallbacks` retries unavailable host favicons via Google's favicon cache. Commit the manifest and matching `public/resource-favicons/*.png` assets together. Downloads run separately from builds, use declared site icons with `/favicon.ico` fallback, and are normalized to 32px grayscale PNGs. Existing cached icons survive refresh failures; visitors never request a third-party favicon service.
- `Dropdown` (`src/components/docs/preline/Dropdown.astro`, from `@components/docs`) hides text until the reader opens it: a native `<details>` whose trigger looks like a LinkCard, with `title`, an optional one-line `description` that stays visible (put the most important fact there) and an optional Phosphor `icon` (`ph:...`). The Related certifications and MeasureUp bundles dropdowns are built on it. Use it for rules and reference lists that not every reader needs, for example the exam rules in `guide/schedulingexam.mdx`, where every rule that is on a screenshot is also written as text (maintainer, 2026-12-25: the screenshots stay). Leave a blank line after the opening tag and before the closing one. The Markdown copy (`serializeMdx`) writes the title as a heading, followed by the description and the text.
- Local components live in `src/components/*.astro`
- MDX can import `.astro` components directly
- Use the `@components/docs` barrel for docs components.
- Do not nest `Card` components inside other cards.
- Headings go down one level at a time, because people who use a screen reader move from heading to heading. The title of a `Card` and the names of `Tabs` (which only show without JavaScript and on paper) are headings too: `src/utils/markdown/remark-heading-levels.mjs` gives them the level below the heading they stand under, so do not write one into a page. `scripts/verify-public-routes.mjs` fails a build in which an exam, lab, course, change or contact page skips a level.
- Use `CardGrid` for groups of `LinkCard`s. Empty grids are tolerated on canonical exam tabs but should not be introduced on lab tabs.
- When adding a new resource `LinkCard` to an existing `CardGrid`, place it last unless it is an official Microsoft resource — a Microsoft resource goes after any other Microsoft resources already in that grid, or first if it would be the only resource in the grid.
- External `LinkCard` and `LinkButton` targets use `target="_blank"`; internal links generally do not need it.
- `LinkCard` requires `title` and `href`; `description` is optional and should stay concise. `tone="review"` (orange) is only for the generated review copy of a course page (`docs/courses.md`); never use it on an exam page. `change` (`added`, `removed` or `moved`) with `tag` marks a card that differs between the two versions of a course page (green: only the newer version has it; red: only the older, on a page with a previous course; grey `ending`: only the course in force while the change is only upcoming; yellow: both have it under different tasks, and the tag names the task on the other side), with the tag as text; only the generated page with two versions uses it (`docs/course-next.md`).
- For new exam tab blocks, prefer two-space increments (`TabItem` 2, `CardGrid` 4, `LinkCard` 6) without reformatting unrelated legacy content.

### Sidebar

- Groups use native details/summary controls, with their initial open state rendered on the server. JavaScript enhances them with session-scoped group and scroll persistence; opening and closing still works without scripts.
- Guide, preparation, voucher, and top-level area groups are hand-maintained in `src/data_files/docs-sidebar.ts`. Do not add top-level sidebar entries for Labs, Study Guide Courses, the hub's own study guides, or Study Guide Changes — those pages are accessed from their respective exam pages only.
- Exam entries are generated from the matching `src/content/docs/<area>/` directory by `buildExamItems()`; new exam pages appear automatically.
- Exam status badges are maintained in `src/data_files/exam-status.mjs`: `NEW`, `RETIRED`, `RETIRING`, `BETA`, `UPCOMING`, `POTENTIAL`, and `AT RISK`. The same file names each status (`examStatusNames`, e.g. "Retired") and gives the landing page its colours (`examStatusStyles`); the landing page's "Recent status changes" list (`QuickLinksCenter.astro`, which has its own `getStatusClass` switch: a new badge text needs a `case` there) shows every exam that carries one, except that a RETIRED exam is only listed for 90 days after its retirement date (below). The list keeps the order of `examStatuses` (by area, then by exam as written in the file); it is not sorted by date and has no cap. Under a BETA exam the list shows when it is expected to go live (`betaGoLiveLabel` in `src/utils/beta-go-live.mjs`, from the exam's `betaStart` in `beta-exams.json`: Microsoft's usual 10-12 weeks, the window of the beta notes; after its last day "Due to go live", and "Now live on Learn" once the Beta Exam Monitor has set `flaggedGA`); `tests/scripts/beta-go-live.test.mjs` fails when a BETA exam has no `betaStart` for it. Under a RETIRING or RETIRED exam it shows the day from `retiring-exams.json` ("Retires Feb 1, 2027"); all these lines come from `statusNote` in `src/utils/status-note.mjs`. The sidebar reads the statuses through `visibleExamStatuses()` and that list through `recentExamStatuses()`, not `examStatuses` directly.
- Keep exam entries in code order. GA exams have no badge, except NEW (below); beta uses `{ text: "BETA", variant: "tip" }`; retiring uses `{ text: "RETIRING", variant: "danger" }`; retired uses `{ text: "RETIRED", variant: "note" }`.
- **NEW** marks an exam that left beta (or launched straight to GA) less than 90 days ago: `{ text: "NEW", variant: "success", since: "YYYY-MM-DD" }`, shown green. Add it when an exam goes GA, in place of the BETA badge (the Beta Exam Monitor's GA issue says so). `since` is the day Microsoft launched the exam as generally available when that is known, otherwise the day the hub recorded it as GA (the day the monitor flagged it, or the day BETA was removed). It expires by itself: `visibleExamStatuses()` leaves it out from the 90th day on (`NEW_BADGE_DAYS`; the `since` day is day 0, so the last day shown is `since` + 89), at the next build, and a NEW without a real `since` is never shown. The News page keeps the launch, under the `since` day. Write `since` as your own calendar day: the checks count in UTC, so a `since` one day ahead of the UTC day (`NEW_BADGE_SKEW_DAYS`) still counts as today, which keeps a push made after your local midnight but before UTC's from failing CI; two days ahead does not. Nothing has to remove the entry afterwards. An exam that came out of beta also carries `leftBeta: true`: see "When the exam has left beta" in `docs/pages/beta-exams.md`. `tests/scripts/exam-status.test.mjs` keeps the entries valid (real `since` day, at most a day ahead of the UTC day, an existing exam page, no `since` on any other status except `POTENTIAL`). Its examples read a fixed sample, not the file, so an exam that leaves beta or retires fails a test only when its entry breaks a rule; keep it that way, because the Archive Retired Exams workflow runs these tests before it commits.
- **RETIRING becomes RETIRED once the retirement date has passed**: the date in `retiring-exams.json` is before today (UTC), the same cut-off as the `RetirementBanner` and as the badges of the poster and the mega diagram (`lastDayOver` in `cert-poster-plan.mjs`), which all flip to the past tense by themselves, and as the Retiring Exam Monitor's follow-up after the date (`docs/monitors/beta-and-retiring-exams.md`). On the retirement day itself the exam is still RETIRING. RETIRED is gray in the sidebar (`DocsSidebar.astro` styles the text `RETIRED` itself) and on the landing page, apart from the red RETIRING. The sidebar badge stays for good, but the landing page's "Recent status changes" list drops a RETIRED exam once `RETIRED_LISTED_DAYS` (90) days have passed since its `retirementDate` in `retiring-exams.json` (the retirement day is day 0, so the last day listed is the date + 89; counted at the next build, like NEW). That is why a RETIRED badge needs its tracker entry: `QuickLinksCenter.astro` passes the entries' `retirementDate`s to `recentExamStatuses()`, and a RETIRED exam without a real date there is left out of the list. `tests/scripts/exam-status.test.mjs` checks this and that every exam with a status has its page, live in `src/content/docs/` or archived in `src/content/archive/` (the landing list links the archive route when the live page is gone); if a retired page is deleted from both places, remove its badge too. The `retiring-exams.json` entry stays as history (the monitor sets `notified` itself and never notifies again), and the exam page and its resources are kept but do not stay live: the Archive Retired Exams workflow moves the page and its lab page into the archive (`docs/site.md`) and redirects the old addresses, so only the `RETIRED` badge has to be set by hand and nothing is deleted. AZ-800 and AZ-801 are RETIRED (retired September 30, 2026, per Microsoft Learn's "Recently retired exams" table, `https://learn.microsoft.com/credentials/support/retired-certification-exams`).
- Wiki pages are separate from the sidebar: `WikiList.astro` auto-discovers exam pages by area prefix, sorts collection IDs, and reads the official `examName`; description parsing is only a fallback for legacy pages.
- `VoucherList.astro` filters docs by `voucherCategory`, sorts by title, and constructs `/certs/${voucher.id}/` routes. Its entries, with the short summary and chips of each card, come from `voucherEntries()` in `src/utils/content-lists.mjs`, and `LabList.astro`'s from `labEntries()` there; the Markdown copies of the two pages are written from the same entries.

### Redirects

- Defined in `astro.config.mjs` under `redirects: { ... }`
- `src/utils/deployment-redirects.mjs` generates `dist/_redirects` from those definitions and built docs routes, including legacy HTML and Markdown addresses. Do not maintain a second `public/_redirects` file. Exact rename rules override generated aliases; static HTML redirect stubs remain a fallback. Cloudflare HTTP status behavior must be verified after deployment, not with plain Astro preview.
- Add redirects when exams are renamed/moved or certification structures change; retain legacy routes to avoid broken inbound links. The same goes for a page that is deleted: 35 addresses that had been public in 2026 were error pages until 2026-12-26. A deleted lab page of a retired exam leads to the labs of the successor, or to the exam's archived page when it has none; a deleted offer leads to `/certs/vouchers/`.
- An address that stops at a folder (`/certs/azure/`, `/labs/azure/`, `/certs/courses/`) gets its rule from `folderPage` in `deployment-redirects.mjs`: the exam and the lab index open the area's tab (`/certs/#azure`; `WikiList.astro` and `LabList.astro` carry the area as their anchor). A rule may end in an anchor; the build checks that the page has it.
- Addresses are in small letters and Cloudflare tells capitals apart, so `src/pages/404.astro` opens an address with capitals (`/certs/azure/AZ-104/`) again in small letters.
- Cloudflare allows 2,000 rules (1,522 on 2026-12-26; the build fails above the limit). A page that never had an address without `/certs/` needs no aliases: leave its folder out in `redirectRules`, as the courses are.
- When Microsoft renames an exam in place (PL-400 became AB-400 on 2026-10-16, same certification, an updated exam), move the exam page and its lab page to the new code and area (`git mv`, so the history follows), redirect the canonical and legacy addresses of both in `astro.config.mjs` (the build generates Cloudflare 301 rules), update internal links, put a note at the top saying what happened, mark the new exam NEW, and keep resources made for the old exam with its code in their titles until equivalents exist. An exam that is only retired, with a replacement page of its own, keeps its page and gets the retirement treatment instead.

---

## Repository Memory

- Merge durable guidance from every `/memories/repo/` file into the file it belongs to: the one for that kind of work ("Read Before You Start"), or this `AGENTS.md` when every task needs it.
- When adding or changing repository memory, update that file in the same task and consolidate overlapping guidance instead of duplicating it.
- If a memory file conflicts with `AGENTS.md`, a file under `docs/` or another memory file, ask the user which rule should take precedence before merging.
- Do not merge temporary `/memories/session/` notes unless the user explicitly promotes them to durable repository guidance.
