# Agent Instructions — Microsoft Certification Hub

> For AI coding agents working on this repository.
> Keep this file updated as the project evolves.

---

## Identity

You are working on **msfthub.com** — a community site providing free study-material collections for Microsoft certification exams. Be direct, efficient, and preserve the existing code style.

Maintainers plan work on a private task board. If `.tasks.local.json` exists in the repository root, follow the Task Board section below; otherwise ignore it.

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

## Project Context

- **Repo:** https://github.com/mscerts/hub
- **Site:** https://msfthub.com
- **Stack:** Astro 7, native MDX content collections, Tailwind
- **Package manager:** pnpm (do not use npm or yarn)
- **Build:** `pnpm build` = Astro checks, static build, and Pagefind indexing with `astro build --force` → output in `dist/`
- **Preview:** `pnpm dev` for local development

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
│   │                          # plus guide/ (8 pages), prepare/ (5), vouchers/, courses/, labs/<area>/ (one lab page per exam), labs.mdx (uses LabList),
│   │                          # studyguides/ (the hub's own study guide of a POTENTIAL exam, see Potential Exam Treatment)
│   ├── archive/               # Retired exams, their lab pages and expired offers (see Docs Rendering)
│   └── blog/                  # Blog collection (authors, pubDate, cardImage, readTime, tags)
├── layouts/MainLayout.astro   # Global document shell, metadata, consent-gated analytics, full-page component initialization
├── pages/certs/               # Canonical wiki index, docs renderer and Markdown endpoint
│   └── changelog/[code].astro # Study Guide Changes page of every exam page (docs/study-guide-changes.md)
├── data_files/
│   ├── constants.ts           # Site metadata (title, description, SEO, OG)
│   ├── docs-sidebar.ts, exam-status.mjs, related-certs.ts, public-routes.json, resource-favicons.json
│   ├── faqs.json, features.json, mega_link.ts
│   ├── beta-exams.json, retiring-exams.json   # Beta and retirement trackers (docs/monitors/beta-and-retiring-exams.md)
│   ├── lab-repos-ignore.json, watched-sources.json, watched-channels.json   # Edited by hand (lab-repo-check.md, source-watch.md, channel-watch.md)
│   ├── learn-courses.json     # Written by the Learn Course Tracker; the maintainer's decisions are in it
│   ├── study-guide-history/   # <CODE>.json: every version of each covered study guide, written by the New Exam Monitor
│   ├── blueprint-surveys/     # <CODE>.json: the skills of a Microsoft blueprint survey, for the course of a POTENTIAL exam (docs/courses.md)
│   └── *.json                 # Every other tracker is written by its monitor script and described in that monitor's runbook:
│                              # applied-skills-cache, channel-videos, course-videos, lab-registry, lab-repos, learn-content-watch, learn-exams,
│                              # learn-url-check, link-failures, measureup-products, missing-resources (the audit script, see
│                              # Missing Resources Audit), partner-designations, retirement-schedule, skills-hub-posts, skills-hub-surveys,
│                              # data-days-watch, source-watch, voucher-challenges, voucher-review
│                              # (course-changes is written by scripts/course-promote.mjs, see docs/course-next.md)
├── utils/voucher-fields.ts    # Schema of the optional voucher fields (voucherEnds, reviewBy, linkedExam, voucherStarts)
├── utils/voucher-upcoming.mjs # isUpcomingVoucher() and the frontmatter reader behind the UPCOMING voucher tag
├── utils/guide-changes/       # Study Guide Changes: diff, state, render, codes, load (docs/study-guide-changes.md)
├── utils/guide-change.mjs, guide-change-date.mjs   # What an exam page needs (card, banner) and the 30-day window
├── content.config.ts          # Content schemas (docs, archive + blog collections)
astro.config.mjs               # Redirects and Astro integrations
public/
├── _headers                   # Cloudflare Pages HTTP security headers
└── resource-favicons/         # Cached normalized 32px grayscale external favicons
assets-reference/microsoft-cloud-icons/ # Non-deployed Microsoft Cloud product icon library
mcp-worker/
├── scripts/bundle.ts          # Builds content-bundle.json from src/content/ with safety checks
├── src/                       # Cloudflare Worker MCP server (Hono, Streamable HTTP JSON-RPC, read-only tools)
└── tests/                     # Worker protocol, security, HTTP, and tool unit tests (pnpm test:mcp)
scripts/
├── lib/                       # Shared plumbing of the monitor scripts (docs/monitors/README.md > Shared plumbing)
├── archive-retired-exams.mjs  # Moves the page and lab page of every RETIRED exam into the archive (docs/monitors/archive-retired-exams.md)
├── beta-note.mjs              # Prints the :::note timeline of a beta exam page (see Beta Exam Pages)
├── course-*.mjs               # The course tooling (study guide scope, candidates, proposals, search, judging, gates, builder, rebuild check, labs,
│                              # placement); start from docs/courses.md and the docs/course-*.md it links. course-next.mjs and
│                              # course-promote.mjs make and promote the upcoming course of an exam, keeping the one it replaced as <CODE>.previous.json (docs/course-next.md)
└── *.mjs, *.sh                # One dependency-free script per monitor, plus new-exam.mjs, tasks.mjs and the audits
tests/
├── scripts/                   # Offline tests of the scripts, the workflows and the docs claims (pnpm test:scripts)
│   └── helpers/               # Shared helpers (scratch git remote for the commit steps, workflow file reader)
└── fixtures/                  # Trimmed real pages, feeds and API answers that only the tests read
.github/
├── workflows/                 # CI and the monitors' schedules (see CI/CD)
└── dependabot.yml             # Weekly update of the pinned GitHub Actions and the npm packages
docs/
├── courses.md, course-*.md     # The course file and its pipeline; course-next.md: the two versions of a course
├── study-guide-changes.md     # Runbook of the Study Guide Changes pages: data, version rules, views, banner
└── monitors/                  # Runbook of each monitor and an index (README.md); see Monitors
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

`voucherCategory` is used by `VoucherList.astro` to auto-categorize voucher pages. `voucherEnds`, `reviewBy` and `linkedExam` are defined in `src/utils/voucher-fields.ts`, are read only by the Voucher Review Monitor (`docs/monitors/voucher-review.md`; nothing on the site renders them) and are all optional (see "Voucher Pages"). `voucherStarts` is the exception: the site reads it (`src/utils/voucher-upcoming.mjs`) to tag an offer UPCOMING, and the monitor lists a page that still carries it on or after that day. A date may be written bare (`2026-10-31`, which YAML turns into a Date at UTC midnight), as an unquoted midnight timestamp (`2026-10-31T00:00:00Z`, the very same Date) or quoted (`"2026-10-31"`); all of them come out as a Date. A quoted timestamp, an unquoted date with any other time of day, or a day that does not exist (`2026-02-31`) fails the build.

### `blog` collection

Schema: `title`, `description`, `authors` (array with name/image), `pubDate`, `updatedDate?`, `cardImage`, `cardImageAlt?`, `readTime`, `tags?`, `draft?`

---

## Conventions

### Exam Pages

- One MDX file per exam at `src/content/docs/<area>/<CODE>.mdx`
- Canonical routes are lowercase under `/certs/`: `/certs/azure/az-800/`, `/certs/power/pl-300/`
- Filenames are uppercase: `AZ-800.mdx`, `PL-300.mdx`
- `<area>` ∈ `aibusiness | azure | dynamics | github | microsoft365 | office | power | security`
- Area mapping: `azure` = AZ-_, AI-_, DP-_; `aibusiness` = AB-_; `dynamics` = MB-_; `github` = GH-_; `microsoft365` = MS-* and MD-_; `office` = MO-_ (the Microsoft Office Specialist exams for Microsoft 365 Apps: MO-110, MO-111, MO-210, MO-211, MO-310); `power` = PL-_; `security` = SC-*.
- **Microsoft Office Specialist (MOS) pages** (`office/`, back since 2026-12-10 after the Office pages were phased out on 2025-04-26; `/certs/office/` itself redirects to `/certs/`). Certiport delivers these exams, and a note at the top of each page says so. Learn has no study guide for them: the `<CODE> Study Guide` card links the exam skills outline PDF that the exam's Learn page links ("Download exam skills outline" or "Exam <CODE> skills outline"; MO-210's file is named `microsoft-certified-security-operations-analyst-skills-measured.pdf` but is the MO-210 outline). The New Exam Monitor reads that outline like a study guide (`scripts/lib/skills-outline.mjs`), so the Study Guide Changes card and page work as for any exam. The Office 2019 MOS exams (MO-100, MO-101, MO-200, MO-201, MO-300, MO-400, MO-500) are not covered: they are in `IGNORED_CODES` of `scripts/new-exam-check.mjs`, so they stay tracked without an alert. Their prepare card is the Business one.
- Astro collection IDs are lowercase regardless of filename case (`AZ-800.mdx` -> id `azure/az-800`), and the canonical renderer exposes them at `/certs/azure/az-800/`. Changing only a filename's case never changes its URL and needs no redirect. It does, however, poison Astro's incremental content-layer cache; `pnpm build` passes `--force` to clear that cache, which makes such renames safe.
- Frontmatter title is `<CODE> Study Materials`.
- Store the verified official exam name in `examName` frontmatter. Write a concise, page-specific `description` using the exam code, relevant topics and resources actually present. Aim for about 140-160 characters where practical; do not reuse a fixed resource-list template or add em dashes. Index cards and monitors read `examName`, with legacy description parsing retained for older pages.
- Use the official exam name, not the certification name. Verify it against Microsoft Learn; these names often differ.
- Exam pages do not use `voucherCategory`.
- After creating a new exam page (or adding resource links to an existing one), run `node scripts/audit-missing-resources.mjs` and commit the regenerated `src/data_files/missing-resources.json` (see Missing Resources Audit).

### URL Formats (normalized — preserve these)

- **Exam (preferred when published):** `https://learn.microsoft.com/credentials/certifications/exams/<code>?WT.mc_id=studentamb_165290`
- Some beta/new exams use a certification slug instead of `/exams/<code>`; use Microsoft's verified current destination rather than forcing a URL pattern.
- **Study guide:** `https://learn.microsoft.com/credentials/certifications/resources/study-guides/<code>?WT.mc_id=studentamb_165290`
- **Practice assessment:** `https://learn.microsoft.com/credentials/certifications/exams/<code>/practice/assessment?assessment-type=practice&assessmentId=<ID>&WT.mc_id=studentamb_165290`
- **No `/en-us/`** locale segments. Keep `?WT.mc_id=studentamb_165290` tracking params.
- **MeasureUp links** keep `#u44` fragment (code **MSFTHUB**).
- **Training course:** `https://learn.microsoft.com/training/courses/<code>t00?WT.mc_id=studentamb_165290` only after verifying that the course exists.
- **Internal links:** canonical docs paths start with `/certs/`, use lowercase, and normally have a trailing slash, for example `/certs/labs/azure/az-800/`.
- Third-party links such as GitHub and YouTube do not receive Microsoft tracking parameters.
- Practice assessment IDs are exam-specific and have no reliable public registry; obtain and verify each ID from Microsoft Learn.

### Exam Page Anatomy (canonical structure)

1. Frontmatter: `title: "<CODE> Study Materials"`, `description`
2. Imports from `@components/docs`: `LinkCard`, `CardGrid`, `Card`, `Tabs`, `TabItem`, `Aside`
3. Optional status banner: `:::tip` for beta/resource scarcity (every beta exam page also gets a separate `:::note` box with the beta timeline, see "Beta Exam Pages" below); `:::caution` for retirement, replacement details, or an unconfirmed at-risk change
4. `<Card title="Get Started" icon="star">` -> Exam link, Study Guide link, the `<CODE> Study Guide Changes` card directly under it (see "Study Guide Changes card" below), optional Exam Labs/Case Studies link, and the matching How to Prepare LinkCard as the final resource
5. `<Tabs>` with `TabItem`s: Text, Videos, Tests, Paid, Misc
6. Closing `</Card>`, then a bare `<MeasureUpCard />` for an exam MeasureUp has products for: the card reads the exam code from the page's address and lists the exam's assessment and practice test (titles `MeasureUp Assessment` and `MeasureUp Practice Test`, `#u44` kept) from the MeasureUp Monitor's baseline, so a new, renamed or retired product reaches the page when the monitor commits the baseline and the site is built, and nobody writes an address into it. A page that shows another exam's products (a predecessor: AB-330, AB-400, AB-410, AI-200, AZ-401, AZ-802, SC-500) keeps the old form, `<MeasureUpCard>` with the verified LinkCards in a `<CardGrid slot="products">` (the `MB-330: MeasureUp Assessment` titles) and its `:::note` slots; once the predecessor is retired its cards and the note say so and a link that opens another product goes (`docs/monitors/measureup.md` > "Working the list"); the Tests-tab pair and the Paid-tab Certkit are still written by hand. The component owns subscription/discount copy; optional slots preserve page-specific wording and predecessor notes. If no products exist, keep the unavailable-material tip instead of adding an empty card. The card lists the MeasureUp bundles that include the exam by itself (from the MeasureUp Monitor's baseline, `docs/monitors/measureup.md`): do not write bundle links by hand.

Resource placement:

- **Text:** Official Learn courses/paths, documentation, and reputable written guides. The Learn page of the exam's own course is titled `Microsoft Learn`; a course that is no exam's own (`AI-3026`, `SC-5009`) is titled `Microsoft Learn <CODE> Course` with the course title as its description, and the Learn Course Tracker (see Videos) says which pages need it.
- **Study Guide Course card (Text tab):** an exam that has a course page (`src/content/docs/courses/<code>.mdx`, `docs/courses.md`) links it with `<LinkCard title="<CODE> Study Guide Course" href="/certs/courses/<code>/" description="A collection of Microsoft Learn modules and documentation pages, based on the study guide."/>` directly under the exam's own `Microsoft Learn` course card, or as the first card of the Text tab when the page has no such card yet (a beta exam). No `target="_blank"`. `node scripts/course-cards.mjs` adds missing cards and `--check` lists problems; `tests/scripts/course-cards.test.mjs` fails a course page that its exam page does not link, a misplaced card and a card without a course page. The course page's opening note names the same How to Prepare page as the exam page's own card (it is read from that card when the page is rendered). The course of a `POTENTIAL` exam follows Microsoft's blueprint survey instead of a study guide, and its card says so ("... based on the skills in Microsoft's blueprint survey."); the script picks the text.
- **Videos:** Verified video courses, exam reviews, and directly relevant technical sessions. Microsoft's instructor-led recordings are on YouTube (Microsoft Learn's channel) and are titled `Microsoft Learn <CODE> Course on YouTube` (`AZ-400: ` in front for a predecessor's, as elsewhere); link the short link `https://aka.ms/<CODE>onYouTube` (for example `https://aka.ms/AZ-104onYouTube`; Microsoft keeps it pointed at the current playlist, so the card survives a re-recording), and a `youtube.com/playlist` address only for a course whose short link does not resolve to a playlist (check where it leads before linking: an unknown code redirects to a Bing page). A series whose playlist is named after another course keeps that course's code in the title (`Microsoft Learn AZ-2008 Course on YouTube` on AZ-400, whose playlist is AZ-2008: DevOps Foundations). The Learn Course Tracker (`docs/monitors/learn-courses.md`) decides which exam pages a course belongs on (an exam course only on its exam's page, or temporarily its replacement's; any other course by relevancy, always confirmed by the maintainer) and reports a course card that is missing or whose course Learn removed. The Course Videos Monitor (`docs/monitors/course-videos.md`) opens an issue when a short link starts resolving and flags the cards that link a playlist directly. The Learn "On Demand Instructor-led Training Series" (`learn.microsoft.com/shows/on-demand-instructor-led-training-series/...` and its `learn.microsoft.com/collections/...` lists) was retired by Microsoft and the maintainers had every such card removed on 2026-10-19: do not add one back and do not give a YouTube card that title.
- **Tests:** Free practice assessments and legitimate free tests. A BETA or newly launched exam whose own Learn practice assessment is not published yet opens its Tests tab with a `:::note` saying that Microsoft usually publishes it about 8 weeks after the exam leaves beta and reaches general availability (the Learn Content Watch uses the same rule of thumb; the wording is in the pages of AB-330, GH-700 and AZ-401, and the NEW exams' variant leaves out "leaves beta and"). When the exam gets its own card, remove the note: `tests/scripts/practice-assessment-note.test.mjs` fails for a page that has both. An exam page that only links the predecessor's assessment (`AZ-400: Microsoft Learn Practice Assessment`) has no assessment of its own yet, so the note stays. Some study guides say the Practice Assessment is on AI Skills Navigator but link an address that opens another certification (seen for AB-210, AB-250, AB-400, AB-410, AB-620 and AZ-802, each settled once the Learn certification page, exam page and study guide agreed on an address labelled with the exam's own certification). AI Skills Navigator needs a sign-in, so the tooling cannot open such an address: the maintainer checks it signed in. Never add a wrong address as a card; until an address is confirmed, use a note saying that the exam "says that the Practice Assessment is on AI Skills Navigator, on the page of ..." the certification. AB-400 has its own card (its Learn exam page links an address labelled Microsoft Certified: Power Platform Developer Associate, the certification PL-400 was renamed from) while its study guide still links the PL-400 assessment, so the PL-400 card stays next to it.
- **Paid:** Paid courses, assessments, and practice-test products.
- **Misc:** Repositories, tools, communities, reference implementations, and supporting standards. Microsoft Agent Academy (`https://microsoft.github.io/agent-academy/`) belongs here only on exam pages where Copilot Studio / Copilot-and-agent building or administration is a core, named topic (not an incidental mention, and not a different Copilot product like GitHub Copilot) — currently AB-410, AB-620, AB-650, AB-730, AB-900.
- **GitHub Skills** (`https://github.com/skills/<course>`, the interactive courses listed at `https://learn.github.com/skills`; titled `GitHub Skills: <course title>`, no tracking parameter) go on the Microsoft GitHub tab of the GH lab pages (see Lab Pages), not on the exam pages' Misc tab. GH-700's lab page (created 2026-11-02, because the exam has no Learn course or Applied Skills yet) holds the courses that fit its study guide: Introduction to GitHub, Getting Started with Copilot, Customize your Copilot Experience, Copilot coding agent, Idea to Merge with the Copilot App and Agentic Workflows that Read the Room. Its Microsoft Learn and Applied Skills tabs are commented-out placeholders until Microsoft publishes a course.
- Keep all five exam tabs, even if some are empty. Sparse beta pages are expected.
- If an announced official course is future-dated, include its verified availability date in the description.
- Retiring pages retain valid existing resources and link to the verified replacement exam.

### Beta Exam Pages (timeline note box at the top)

Active beta pages use `<BetaBanner>` with the standard beta text as slot content; legacy `:::tip` blocks remain supported by the scaffolder and consistency checks. Keep the separate timeline `:::note` immediately after the banner. `RetirementBanner` standardizes active retirement notices (its sentences are in `src/utils/retirement-notice.mjs`, shared with the Markdown copy and the MCP server); preserve announcement links as slot content and verified replacement details as props, and never write there that the replacement is in beta: the banner says so by itself while that exam carries the `BETA` badge.
Every exam page that is in beta (`{ text: "BETA", variant: "tip" }` in `src/data_files/exam-status.mjs`, tracked in `beta-exams.json`) opens, above the Get Started card, with the usual `:::tip` beta/resource-scarcity banner followed by a SEPARATE `:::note` box with the beta timeline and **real dates**, so visitors know when the exam is expected to leave beta and when beta scores arrive. The timeline never goes inside the `:::tip`: the tip keeps its existing beta text unchanged, and the `:::note` is its own box right after it.

Facts (Microsoft's "About beta Certification exams" page, `https://learn.microsoft.com/credentials/support/about-beta-exams?WT.mc_id=studentamb_165290`, section "Beta exam scoring and results"; re-read it before relying on these numbers, they are Microsoft's to change):

- A beta exam goes live (leaves beta, becomes generally available) approximately 10-12 weeks after the beta period begins.
- Beta scores are released about 10 days after the exam goes live. Depending on when in the beta process a candidate took the exam, waiting for a score can take up to 14 weeks, and the whole process can vary.
- Candidates in China, India, Pakistan and Türkiye can't take beta exams, a beta exam can be taken only once, and the 25% voucher goes only to candidates who used the 80% code. The standard beta text names the four countries (`BETA_TIP` in `scripts/new-exam.mjs`; `tests/scripts/beta-pages.test.mjs` fails a BETA page that does not).

What the `:::note` must contain:

1. The date the beta period began, the first day the beta exam could be scheduled, as given by the official beta announcement (the Microsoft Learn / Skills Hub blog post that the beta voucher page's "Read Official Announcement" button points to, or the exam's own Microsoft Learn page if it states it).
2. The go-live expectation, shown two ways so readers can see both what Microsoft said and how the estimate is worked out:
   - What Microsoft announced, when it announced something: the expected go-live date or month exactly as Microsoft wrote it (for example "general availability in October 2026"), linked to the announcement. Never make it more precise than Microsoft did. When no announcement exists yet, say so in one short sentence ("We have not found an official go-live announcement from Microsoft yet.", the `unannounced` state; in the first 7 days after the beta start the `pending` state says instead that the announcement is still due, see "Announcement states").
   - The calculation: beta start + 10 weeks to beta start + 12 weeks as two real dates, with the start date and the "10-12 weeks" stated in the sentence so the arithmetic is visible ("counting from July 28, 2026 ...").
     When the two disagree, keep both and say so; do not drop either one.
3. The expected score release as a real date range: about 10 days after the calculated go-live window (the 10-week date + 10 days to the 12-week date + 10 days). When Microsoft stated a different scoring timeline for that exam (for example "approximately eight weeks after the beta period concludes" on the GH-700 certification page), state it too, with the date range it implies (the calculated go-live window plus that period), and say that it differs from the usual timeline.
4. A plain statement that these are estimates that can shift (scores can take up to 14 weeks), and a link to the hub's `[Beta Exams](/certs/vouchers/betaexams/)` page for more information (internal link, no `target="_blank"`). When the Microsoft source is cited, link `https://learn.microsoft.com/credentials/support/about-beta-exams?WT.mc_id=studentamb_165290` (not the old `/certifications/beta-exams` path, which only redirects).

Rules:

- Never guess or back-calculate the beta start date. If you cannot verify it from an official Microsoft source, stop and ask the user for it instead of publishing a date.
- The state of the announcement is recorded per exam in `src/data_files/beta-exams.json`, in two fields that are optional in the file's schema but required for every exam that is BETA: `betaStart` (`"YYYY-MM-DD"`, the day the beta period began, from the official source or the maintainers, never guessed) and `announcement` (`"pending"`, `"unannounced"` or the https URL of the announcement, with the `?WT.mc_id=studentamb_165290` parameter like other Microsoft links). The variant of the note must match `announcement` (see "Announcement states" below).
- When the announcement appears: set `announcement` to its URL, rewrite the note as `announced` (the announced go-live date or month as Microsoft wrote it, plus the calculation), add the beta voucher page (`node scripts/new-beta-voucher.mjs`, the "Beta voucher format" under "Voucher Pages", with `voucherEnds` and `linkedExam`) and link it from the exam page. If 7 days pass without an announcement, switch `announcement` to `"unannounced"` and the note to that variant.
- `tests/scripts/beta-pages.test.mjs` keeps the pages and the tracker in step, so a wrong or stale note fails `pnpm test:scripts`: every BETA exam has its page, the standard `:::tip`, exactly one `:::note` right after it, a `beta-exams.json` entry with a valid `betaStart` and `announcement`, and a note that passes the checks of `scripts/lib/beta-note.mjs` for that entry's state; a BETA exam without an entry fails; an entry that is not flagged `flaggedGA` must belong to a BETA exam; a page that is not BETA carries neither the tip nor a beta note. `flaggedGA` itself is never a failure: the Beta Exam Monitor commits it on its own when Learn drops the "(beta)" marker, and an entry flagged while the badge, tip and note are still there is a normal state that the monitor's issue follows up (and, for the exam's beta voucher page, the Voucher Review Monitor's `exam-learn-ga` finding) (see "Working the list" under "Beta exam tracker" in `docs/monitors/beta-and-retiring-exams.md`).
- All dates in a note are produced by `node scripts/beta-note.mjs --code <CODE>`, which prints the note for the state recorded in `beta-exams.json`; never compute them by hand (for an `announced` note, `--expects "<Microsoft's go-live wording>"` adds the announced go-live wording, and `--help` lists the other options). Exam-specific statements Microsoft makes about scoring (like the "approximately eight weeks after the beta period concludes" sentence on the GH-700 certification page) are added by hand after the generated text; do the arithmetic for their dates with a script (for example `node -e` with `Date.UTC`), not in your head, and write dates the way the rest of the repo does (`October 30, 2026`).
- Keep the note true. When Microsoft extends the beta, update the dates. When Microsoft announces the exact go-live date, state the official date and drop the estimate it replaces (a month-only announcement stays next to the calculation). When the exam goes live, remove the `:::note` together with the beta `:::tip` as part of the "Working the list" steps under "Beta exam tracker" in `docs/monitors/beta-and-retiring-exams.md`.

Announcement states: the value of `announcement` decides which variant of the `:::note` the page shows; the standard beta `:::tip` is the same in all three, and `node scripts/beta-note.mjs --code <CODE>` prints the exact note for the state in `beta-exams.json`. The dates are a worked example for a made-up exam whose beta began March 1, 2027 (go-live May 10, 2027 to May 24, 2027, scores May 20, 2027 to June 3, 2027), and the announcement link is a placeholder, not real data.

`announced` (Microsoft published the Skills Hub / Learn announcement and `announcement` holds its URL; when the announcement names no go-live date or month, the note only links it):

```mdx
:::tip
This is a beta exam. The content is still being developed and there are not many resources available yet. We will update this page as we find more resources and as the exam content is finalized.

If you are in China, India, Pakistan or Türkiye, you [can't take beta exams](https://learn.microsoft.com/credentials/support/about-beta-exams?WT.mc_id=studentamb_165290). You can take this exam as soon as it is generally available.

If you have any resources that you would like to recommend, please let us know and we will add them.
:::

:::note
The beta period began on March 1, 2027. Microsoft's [announcement](https://techcommunity.microsoft.com/blog/skills-hub-blog/example-announcement/1234567?WT.mc_id=studentamb_165290) expects general availability in May 2027. Microsoft also usually releases a beta exam as generally available [10-12 weeks after the beta period begins](https://learn.microsoft.com/credentials/support/about-beta-exams?WT.mc_id=studentamb_165290), so counting from March 1, 2027 this exam is expected to leave beta between May 10, 2027 and May 24, 2027. Beta scores are released about 10 days after that, so expect results between May 20, 2027 and June 3, 2027. These dates are estimates and can shift, and waiting for a score can take up to 14 weeks. See the [Beta Exams](/certs/vouchers/betaexams/) page for more information.
:::
```

The other two states change only the announcement sentence (the `:::tip` and the rest of the `:::note` stay as above):

- `pending` (the exam was just released in beta and the Skills Hub post, which normally carries the 80% beta discount code for the first 300 candidates, has not appeared; use it for at most 7 days after the beta start): "Microsoft usually announces a new beta exam on the [Skills Hub blog](https://techcommunity.microsoft.com/category/skills-hub/blog/skills-hub-blog?WT.mc_id=studentamb_165290) with an 80% discount code for the first 300 candidates. That announcement has not been published for this exam yet and should arrive within a few days, so check back before you pay full price." The closing sentence also becomes "See the [Beta Exams](/certs/vouchers/betaexams/) page for more information about the 80% discount and early access to codes."
- `unannounced` (more than 7 days after the beta start and still no announcement: stop promising "within a few days"): "We have not found an official go-live announcement from Microsoft yet."

### Study Guide Changes card (all exam pages)

- Every exam page has `<LinkCard title="<CODE> Study Guide Changes" href="/certs/changelog/<code>/" .../>` on the line directly under its Study Guide card, with the Study Guide card's indentation and no `target="_blank"`. The change page it points to exists for every exam page and is built from `src/data_files/study-guide-history/<CODE>.json`; see `docs/study-guide-changes.md`.
- `scripts/new-exam.mjs` writes the card into every new page. `node scripts/study-guide-changes-cards.mjs` adds missing cards and `--check` lists problems; `tests/scripts/study-guide-changes-cards.test.mjs` fails an exam page without its card. The one exception is a `POTENTIAL` exam, which has no study guide yet: no card and no change page (see Potential Exam Treatment).
- The history files are written only by the New Exam Monitor (and the one-off backfill, retired-guide and Internet Archive import scripts; `scripts/study-guide-history-archived.mjs` adds the older versions of a guide from saved copies of Microsoft's page, see "Older versions from the Internet Archive" in `docs/study-guide-changes.md`); do not edit them by hand. The card is the only change an exam page needs: the banner under the exam tagline appears by itself while a change is upcoming or recent.

### How to Prepare LinkCard (all exam pages)

- Every exam page's "Get Started" card ends with a `LinkCard` to the matching `/certs/prepare/` guide: the last `LinkCard`-type resource (after Exam Labs/Exam Case Studies/GitHub Case Studies if present, otherwise right after Study Guide) and before any `RelatedCerts` component.
- Classification (verify against Microsoft Learn for any new exam before assuming):
  - **Fundamentals** -> `/certs/prepare/fundamentals/`: exam name contains "Fundamentals" (AI-901, AZ-900, DP-900, PL-900, SC-900), GitHub's "Foundations" tier (GH-900), and AB-900.
  - **Business** -> `/certs/prepare/business/`: AB-730, AB-731 (non-technical AI Business Professional/Leader tier) the Microsoft Office Specialist exams (MO-*, Learn's role "Business User") and GH-700 (GitHub's non-technical Agentic AI Business Professional tier for product managers, program managers and business analysts; Learn tags its certification "Intermediate", with non-coding business roles).
  - **Role-based** -> `/certs/prepare/role-based/`: everything else (Associate/Expert/Specialty, all areas) — one page covers all three tiers.
- Wording:
  - Fundamentals: `title="How to Prepare for Fundamentals Exams" href="/certs/prepare/fundamentals/" description="Guidance on study time, resources, and readiness for Microsoft Fundamentals exams."`
  - Business: `title="How to Prepare for Business Exams" href="/certs/prepare/business/" description="Guidance on study time, resources, and readiness for Microsoft Business exams."`
  - Role-based: `title="How to Prepare for Role-Based Exams" href="/certs/prepare/role-based/" description="Guidance on hands-on practice, documentation, and readiness for Microsoft role-based exams."`
- No `target="_blank"` (internal link). Add this LinkCard, with the correct classification, to any new exam page.

### At Risk Exam Treatment (unconfirmed change — distinct from Retiring)

- Use when Microsoft signals a _possible_ future change (a new exam, a level change, an objective-domain/blueprint survey) but nothing is confirmed — do not use RETIRING language or badges for these.
- Add a `:::caution` banner at the top citing the concrete evidence (announcement post, survey, etc.) with a source link. Keep it terse and structurally consistent: new exam code + title (if known), "may replace X", "could mean retirement", "neither confirmed", one source link.
- Sidebar badge: `{ text: "AT RISK", variant: "caution" }` in `src/data_files/exam-status.mjs`, keyed by area then exam code.
- Example: AZ-400 carried this treatment (2026-10-14) while AZ-401 was only a blueprint survey and then a beta exam of its own, with a `:::caution` saying AZ-401 may replace AZ-400 (unconfirmed) and that the AZ-400 Learn page showed no retirement date. Learn's footnote "Complete this exam before the retirement date..." appears on many exam pages (also on ones that are not retiring), so it is not evidence of a retirement by itself: quote it only together with that caveat. It was resolved on 2026-10-15, when Microsoft's Skills Hub announcement of AZ-401 (beta) gave AZ-400 a retirement date (February 1, 2027): AZ-400 then moved to the retirement rules (`RETIRING` badge, a `:::caution` linking the announcement, an entry in `retiring-exams.json` with `replacementCode` AZ-401).
- Resolve the treatment when Microsoft settles the question: keep the badge only while a replacement or level change is announced without a date (or the maintainers see credible signs of one, as with AZ-400 on 2026-10-14), and switch to the retirement rules (`:::caution` with the verified replacement, `RETIRING` badge, then `RETIRED` once the date has passed, `retiring-exams.json`) as soon as an official date exists. If the new exam is published and nothing is announced about the old one and the maintainers see no sign of a change, state only the verified facts and drop the badge.
- Keep all existing resources intact; this is an informational heads-up, not a retirement.

### Potential Exam Treatment (an exam Microsoft is only considering)

- For the page of an exam that Microsoft says it is **considering**, normally in a blueprint survey post on the Skills Hub Discussions board (the Skills Hub Watch reports those posts, `docs/monitors/skills-hub-watch.md`). Use the badge `{ text: "POTENTIAL", variant: "note", since: "YYYY-MM-DD" }` in `src/data_files/exam-status.mjs`, where `since` is the day Microsoft said it: the News page and the RSS feeds publish the exam under that day (`examEvents` in `src/utils/rss-updates.mjs`). Never `UPCOMING`: that is for an exam Microsoft has confirmed. A post that says Microsoft is **updating** a credential is about an exam that exists: it gets no potential exam page, and "At Risk Exam Treatment" above says when its own page needs a notice.
- The page opens with two boxes: a `:::caution` that starts with "Microsoft has not confirmed this exam." and says what Microsoft said, on which day, with a link to its post and the last day of the survey; and, when the survey uses a four-digit code, a `:::note` that this is probably not the real exam code. Microsoft's certification exams have three digits (every exam in Learn's catalog did on 2026-12-23), four digits are used for Applied Skills, so Microsoft has probably started masking the real codes in its blueprints (maintainer, 2026-12-23).
- No Exam, Study Guide, Study Guide Changes or Exam Labs card, because Microsoft has published none of them: `isPotentialExam()` keeps the exam out of the change pages and of the check of the Study Guide Changes cards. The Get Started card links Microsoft's post, the hub's own study guide (next point), a related exam that can already be taken if there is one, and the How to Prepare card last. The tabs hold only verified resources about the topic, with a note that they are not made for the exam.
- The skills of a survey that Microsoft posts publicly may be used (maintainer, 2026-12-23). They are written down in `src/data_files/blueprint-surveys/<CODE>.json` and go onto two pages of their own, not onto the exam page (maintainer, 2026-12-25). Never present them as Microsoft's study guide, and never copy the names or addresses of the people in Microsoft's post.
  - **The hub's own study guide**, `src/content/docs/studyguides/<code>.mdx` (`/certs/studyguides/<code>/`), titled `<CODE> Study Guide (Unofficial)`: the layout of a Microsoft study guide (purpose and useful links, about the exam, skills measured, study resources) with the audience profile and the skills of the survey word for word, and no training per skill. It opens with a `:::caution` that it is not Microsoft's. The exam page links it with a card of the same title under Microsoft's post, the course in its opening note.
  - **The Study Guide Course**, with the training and documentation for each skill, built on the same skills like any other course; its page opens with a caution that the exam is not confirmed and has no study guide (`docs/courses.md` > "A course that follows a blueprint survey").
- Never submit a survey that you only opened to read it: made-up ratings would distort its results.
- Example: DP-1000 (`azure/DP-1000.mdx`, 2026-12-23; `studyguides/dp-1000.mdx`, 2026-12-25). `tests/scripts/potential-exam.test.mjs` checks the pages, and that the study guide has the survey's words.
- When Microsoft confirms the exam: move the page to the real code (`git mv`, redirects from both old addresses as for a renamed exam, see Redirects), remove the two boxes, switch the badge to `UPCOMING` or `BETA`, add the cards the page went without, and follow Beta Exam Pages. A course that followed the survey is built again from the study guide under the real code; its outline, course file, decisions and page go, with a redirect from the old course address. The hub's own study guide goes too, with a redirect to the exam page, because Microsoft's takes its place. The New Exam Monitor's issue about a new exam names the potential pages so that none is overlooked. When Microsoft drops the idea, or nothing has come of it a year after the survey, ask the maintainers whether to delete the page, its study guide and its course.

### Lab Pages

- Files are lowercase at `src/content/docs/labs/<area>/<code>.mdx`; routes are `/certs/labs/<area>/<code>/`.
- Required title: `<CODE> Hands-on Labs` (SC-100 uses `SC-100 Labs and Case Studies`). Write a short, distinct description of the practical activities linked on that page rather than copying the exam page's resource summary. LabList gets the official name from the matching exam's `examName`.
- No blank line before the closing frontmatter fence, between frontmatter and imports, or between `<Tabs>` and the first `<TabItem>`.
- Import only used docs components from `@components/docs`. Common imports are `LinkCard`, `CardGrid`, `Card`, `Tabs`, and `TabItem`.
- Canonical tab order: Applied Skills, Microsoft Learn, Microsoft GitHub, and optional AI Skills Navigator (free Microsoft-hosted lab environments requiring no subscription or license). Guided Labs was removed and must not be reintroduced. The only exception is SC-100, whose lab page starts with an extra Case Studies tab (see below).
- Always preserve a commented-out tab placeholder when a category has no real resources; do not use an active empty tab or blank active `LinkCard` placeholder.
- Design/architect-tier exams whose only real hands-on resource is a case-study collection (not sandboxed exercises) should not get a lab page at all — link only the case-study collection from the exam page's Get Started card, no `Exam Labs` LinkCard. Confirmed: AZ-305 (case studies at `microsoftlearning.github.io/AZ-305-DesigningMicrosoftAzureInfrastructureSolutions`) and AB-100 (Agentic AI Business Solutions Architect — no case-study collection exists yet either, just conceptual course content) — both had lab pages removed for this reason. Check for an existing "Exam/GitHub Case Studies" LinkCard, or confirm no genuine hands-on content exists, before creating a lab page for any new design/architect-tier exam.
- **Exception to the rule above, not common: SC-100.** It has a lab page (`labs/security/sc-100.mdx`, linked from the exam page with a `Labs and Case Studies` card, the one lab link not titled `Exam Labs`; the Missing Resources Audit accepts both) because a genuine instructor-led lab repo exists, `MicrosoftLearning/SC-100-Microsoft-Cybersecurity-Architect` (12 labs in `Instructions/Labs`, not archived), which is real hands-on content and not a case-study collection. The page opens with a note that, for this architect-level exam (which tests architecture knowledge), labs are optional support. Its first tab, **Case Studies** (an exception to the tab order above, for SC-100 only), links the four interactive case-study modules of the SC-100T00 course on Learn (`case-study-identity-data-security`, `case-study-access-control-threat-resilience`, `case-study-endpoints-infrastructure`, `case-study-apps-data`; picked by the maintainers, all answered 200 and are updated in 2026, checked 2026-10-15). They replace the 16 case studies of the course repo's GitHub Pages site, a frozen May 2023 build (last built 2023-07-12) that is not maintained and disappears if Pages is rebuilt. The same frozen build is why the labs answer 404 on `microsoftlearning.github.io`, so the page links the lab Markdown files on `github.com/MicrosoftLearning/SC-100-Microsoft-Cybersecurity-Architect/blob/master/Instructions/Labs/` (HTTP 200, the same pattern as MB-230 and MS-102); switch to `microsoftlearning.github.io/SC-100-Microsoft-Cybersecurity-Architect/Instructions/Labs/<file>.html` only once those answer 200. The SC-100T00 modules have no Learn exercise units, so the Microsoft Learn tab is a commented-out placeholder. The former case-study repo `github.com/Azure/AzureArchitectureExampleScenarios` returns 404 with no verified successor. Do not treat this as a precedent: every other design/architect-tier exam still needs a genuine lab repo or exercises before it gets a lab page.
- Indent using two-space nesting: outer `<Tabs>` at column 0; `<TabItem>` and `<CardGrid>` at 2 spaces; `<LinkCard>` at 4 spaces. Add 2 spaces per nested Tabs level.
- Docs directives (`:::note`, `:::tip`, `:::caution`) remain flush at column 0 even inside tabs.
- Strip trailing whitespace. Historical pages are not fully uniform, so normalize touched blocks only unless broad cleanup is requested.
- Preserve the known SC-900 setup `LinkCard` outside its `CardGrid`; it is an intentional out-of-scope legacy exception.
- Known verified resources: AZ-120 has three Learn exercises from `explore-azure-center-sap-solutions`; AZ-900 uses `MicrosoftLearning/AZ-900-Microsoft-Azure-Fundamentals`; SC-401 already includes `MicrosoftLearning/SC-401T00-Information-Security-Administrator`; the Azure Monitor Lab (Learn labs index) is a good cross-fit for monitoring-heavy Azure exams and is already used on AZ-104, AZ-204, AZ-700, and AZ-801. Do not duplicate them.
- AB-400 keeps the ten PL-400 labs on the maintainer's `teriaavibes/PL-400_Microsoft-Power-Platform-Developer` fork after the MicrosoftLearning original returned 404 when checked on 2026-11-06. The links use the Markdown files on `master`; the Lab02 filename ends in `app..md` (two dots). The fork was not archived when checked on 2026-11-06, so it has no ignore entry.
- The archived MS-102 lab page (`src/content/archive/labs/microsoft365/ms-102.mdx`) keeps its 25 lab cards on the maintainer's `teriaavibes/MS-102T00-Microsoft-365-Administrator-Essentials` fork after Microsoft deleted the MicrosoftLearning original (404 when checked on 2026-12-15; its last change was a retirement merge on 2026-11-30). The links use the Markdown files on `master`, and all 25 answered 200 on 2026-12-15. The fork was not archived when checked, so it has no ignore entry.
- More known verified GitHub repos (all under `MicrosoftLearning`, GitHub Pages exercise index at `microsoftlearning.github.io/<repo>/`): AI-901 uses `mslearn-ai-fundamentals` and `mslearn-ai-concepts` (current successor to the archived `AI-900-AIFundamentals`), but its page links the Learn exercise units that wrap those labs, not the repository (replaced 2026-10-21 by the wrapper rule, see Lab Page Workflow; the same for the nine AI-200 labs of `mslearn-azure-ai` that have a Learn exercise and for three of the AB-730 labs); AI-200 uses `mslearn-azure-ai`; AI-500 uses `mslearn-ai-multi-agents`; SC-500 uses `mslearn-sec-identity`; AB-900 uses `Administer-and-Secure-agents-with-Microsoft-Agent-365`; AZ-802 uses `AZ-802-Windows-Server-Administrator-Associate` (8 labs, no `LAB_AK_` answer-key variants yet) and no longer carries the AZ-800/AZ-801 repo labs (removed 2026-10-15 at the maintainers' request: both courses retired on 2026-09-30 and those repos' READMEs say the repos will be removed; the labs stay on the archived AZ-800 and AZ-801 lab pages (`src/content/archive/labs/azure/`) while the repos exist, with both repos in `lab-repos-ignore.json` for their README's retirement notice). **When MicrosoftLearning archives or removes the AZ-800 or AZ-801 repo** (the Lab Repo Check then reports it as `archived` or `gone`), point that page's lab cards at the maintainer's fork instead of removing them: `github.com/teriaavibes/AZ-800-Administering-Windows-Server-Hybrid-Core-Infrastructure` and `github.com/teriaavibes/AZ-801-Configuring-Windows-Server-Hybrid-Advanced-Services` (snapshots from 2026-09-25 and 2026-09-30; default branch `master`; all 20 AZ-800 and 14 AZ-801 linked lab files exist there as `.md`, checked 2026-10-15). The forks have no GitHub Pages site, so link the Markdown files, `https://github.com/teriaavibes/<repo>/blob/master/Instructions/Labs/<file>.md` (the `.html` of the old `microsoftlearning.github.io` links becomes `.md`; keep the `%20` in the two names that have a space), the same pattern as SC-100, MB-230 and MS-102. The maintainer keeps the forks archived with a sync, so the Lab Repo Check will report each fork as `archived`: add it to `lab-repos-ignore.json` then, with that reason, and drop the old MicrosoftLearning entry. — the AZ-802T00 Learn paths are knowledge-based apart from the Azure Monitor VM exercise. When a repo has been superseded (older repo's README says "please use \<new-repo\>"), always use the new one. GitHub's own certifications (GH-_) do not have dedicated GitHub-org lab repos — their official prep path is Microsoft Learn only (per `resources.github.com/learn/certifications/`); do not invent one. The GitHub Skills courses (`github.com/skills/*`, listed at `learn.github.com/skills`) are the exception that is real: many Learn exercises wrap them, so a GH lab page links a course on its Microsoft GitHub tab only when no unit on its Microsoft Learn tab links that repository (checked 2026-11-02 by reading the unit pages: GH-100 Create and use reusable workflows; GH-200 Publish Docker Images and Create and use reusable workflows; GH-300 Customize your GitHub Copilot Experience, Create Applications with the Copilot CLI and Modernize your legacy code; GH-600 Build applications with GitHub Copilot agent mode; GH-900 Introduction to Repository Management and Hello GitHub Actions; GH-500 had none until 2026-11-17, when Secure code game, which GitHub's own pathway lists and no Learn unit wraps, went on its Microsoft GitHub tab). The Spaces course `scale-institutional-knowledge-using-copilot-spaces` is the same repository as the `democratize-tribal-knowledge-using-copilot-spaces` that Learn links. Re-check the unit pages when a course or unit is added. GitHub-tagged Applied Skills do exist, though (product `GitHub` in the Applied Skills cache — currently the GitHub Copilot ones, GitHub Actions load testing, and GitHub secret scanning), and they belong on the matching GH-_ lab page's Applied Skills tab (GH-200, GH-300, GH-500) as well as on AZ-400 where the study guide covers the same topic. Microsoft occasionally renames a skill without changing its slug (e.g. "Accelerate app development…" → "Accelerate AI-assisted development by using GitHub Copilot"); when the cache's `name` differs from a LinkCard title, update the title and keep the href.
- When searching GitHub for a course's lab repo, `github.com/search?q=...` rate-limits quickly (HTTP 429); prefer `github.com/orgs/MicrosoftLearning/repositories?q=<term>` instead, which is not rate-limited and searches the same repo set by keyword.
- Old claims that AZ-140, MD-102, MS-102, MS-700, or SC-900 have zero Learn exercises are unverified and must not be relied on.

### Lab Page Workflow

- Start from the nearest existing lab page for the same exam family or area, then match its structure instead of inventing a new layout.
- Create or edit lab pages to stay consistent with the canonical lab format used across the repo: frontmatter, imports, optional note, then `<Tabs>` with the established tab order.
- Keep descriptions aligned to the verified exam name and the exam-focused wording used elsewhere in the repository.
- Add only resources that are verified on Microsoft Learn or Microsoft-owned GitHub pages; do not infer labs, courses, or workshop titles from URL patterns alone.
- When a Microsoft Learn module/exercise is itself just a wrapper around a specific GitHub repo (the Learn page's setup/instructions point to and are based on that same repo), link the Learn version only, not the GitHub repo directly — don't list the same lab twice across the Microsoft Learn and Microsoft GitHub tabs. Only add a separate Microsoft GitHub entry when the repo is a genuinely distinct resource (no matching Learn wrapper exists for it).
- When a tab has no real content, comment out the entire tab block if the surrounding pages use that pattern; do not leave an active empty tab or an empty `CardGrid` unless the page already uses that convention and the task explicitly requires preserving it.
- Keep notes short and functional. Use `:::note` for availability or context, `:::tip` for light guidance, and `:::caution` for retirements, gaps, or replacement exams.
- Preserve existing links and wording when normalizing formatting. Make focused edits only in the touched block rather than reformatting the whole page.
- After creating or materially changing a lab page, link it from the matching exam page with an `Exam Labs` card only when the lab page actually exists. The lab index (`src/content/docs/labs.mdx`) is auto-generated by `LabList.astro` from `labs/<area>/<code>.mdx` files (card title `<CODE>: <Exam Name>` is derived from the lab description), so it needs no manual entry.
- For the Applied Skills tab, start from `src/data_files/applied-skills-cache.json` (see `docs/monitors/applied-skills.md`): `new` lists skills not yet linked from any lab page together with their products (to match them to exams), `active` shows where each skill is already linked, and anything in `retiring` must be removed from the lab pages it lists. Re-run `node scripts/applied-skills-sync.mjs` after editing Applied Skills links so `labPages` stays current.
- The lab registry (`src/data_files/lab-registry.json`, runbook `docs/monitors/lab-registry.md`) lists every Learn hands-on page and the exams it belongs to. Its weekly monitor keeps ONE running issue that is the work list (pages with no exam yet, pages a lab page lacks, pages Learn stopped listing), so it replaces the manual discovery steps below as the way to find what is missing (the steps and the syntax below stay the reference for what counts as hands-on). A card you add is recorded with its exam at the next sync (origin `page`); put the exam into the entry's `skip` to keep a page off a lab page on purpose, set the state to `no-exam` when a page belongs to no exam, or to `excluded` when it is not hands-on after all (the runbook's "Working the list"). Cards follow one convention (association pass of 2026-10-21): two or more exercise units of one module that belong to an exam are linked as the module once (a module link covers its units); a single unit and a docs tutorial or quickstart get a card of their own, titled with the Learn title without the `Exercise -`, `Quickstart:` or `Tutorial -` prefix, and a unit with a generic title ("Exercises") takes its module's title. `no-exam` means that none of the exams that had a lab page on 2026-10-21 covers the page: when a lab page is created for another exam, compare that exam's study guide with the `no-exam` pages as well, not only with the `new` ones.
- Validate every lab-page edit with `pnpm build` before finishing.

To discover genuine Microsoft Learn exercise units:

1. Fetch `https://learn.microsoft.com/training/courses/<code>t00` and read its `learn_item` learning-path UIDs.
2. Query `https://learn.microsoft.com/api/catalog/?uid=<comma-separated-path-uids>` to obtain each learning path's module UIDs.
3. Resolve each module's ordered `units` from the catalog.
4. Test each unit against the hands-on syntax below. Do not infer exercises from URL slugs; some exercise slugs do not contain the word "exercise".
5. Build the unit URL as `<module-base-url>/<1-based-unit-position>-<unit-slug>/?WT.mc_id=studentamb_165290`, remove `/en-us/`, and use the catalog's unit title as display text. **Caveat**: the catalog's `units` array position does not always match the real live-page URL number — some modules have hidden/non-sequential units in their live nav (numbering can skip a value, e.g. 1,2,3,5,6,7,8,9) that the catalog silently compresses into a gapless array, shifting every position from the gap onward. When adding a brand-new reference or resolving any doubt/conflict, cross-check by fetching the module's own index page (`https://learn.microsoft.com/training/modules/<slug>/`) — its nav list shows the real numbered slugs directly — rather than trusting the catalog's bare position number alone.

**Hands-on unit/module syntax** (verified 2026-08-29 against all ~27,000 cached unit titles — see `data/learn-catalog.json` in [mscerts/learnsync](https://github.com/mscerts/learnsync)):

- Primary signal: `unit.title` contains the whole word `Exercise` **anywhere** (case-insensitive), not just as a prefix — real titles include `Exercise - X`, `Exercise – X` (en dash), `Optional exercise - X`, `Hands-on exercise - X`, and suffix forms like `X exercise`/`X Exercise`. A prefix-only check misses ~3% of genuine exercises.
- Secondary signal: `unit.title` **starts with** `Lab` or `Simulation` followed by a separator (space, colon, or dash/en dash/em dash), e.g. `Lab - Configure...`, `Simulation - Create...`. Do not match these words anywhere in the title (bare "lab"/"simulation" appear often in non-hands-on reading content, e.g. "Understand DLP...simulation mode").
- Module-level override: if the **module's own title** starts with `Guided Project` or `Challenge Project`/`Challenge project` (any dash variant), treat every unit in that module as hands-on — these are whole modules structured as a single guided build, not individual "Exercise"-titled steps.
- The lab registry adds to this syntax (maintainer, 2026-10-21): a unit whose **address** has the word `exercise` while its title does not is an exercise too (except a set-up unit, "Prepare for ..."); a unit whose title starts with `Demo` or `Demonstration` (or whose address starts with `demo-`) is a demonstration, whether it is a video, a procedure or a click-through guide; a unit whose page links a demo host (`mslearn.cloudguides.com`, `app.highlights.guide`) is a demo link; docs tutorials and quickstarts count in the docs families the hub already links or that the course of an exam links from its modules, without the Microsoft Entra app gallery tutorials and without landing pages (a title with "documentation", starting or ending with "overview", or with "overview and"). Reading and concept modules, practical modules without an `Exercise` label, how-to and overview docs and learning paths do not count. The rules are in `scripts/lib/lab-registry.mjs`.
- Rejected as too noisy after sampling (majority of hits were unrelated reading content, not hands-on): bare `Practice` (almost always "best practices"), bare `Challenge` outside the module-title override (mostly topical "challenges" discussions), `Sandbox`, `Workshop` as a unit-level signal (an "Online workshop" _module_ is just a title label — its own units still use the normal `Exercise -` pattern, so no extra rule is needed).
- Fallback for the rare unit whose title didn't resolve in the catalog (falls back to its raw uid in the cache): check whether the uid contains `.exercise-`.
- **Applied Skills are a separate content type**, not part of this modules/units catalog at all — they live under `https://learn.microsoft.com/credentials/applied-skills/<slug>` (a distinct URL namespace, inherently hands-on by definition, no title-pattern matching needed). Don't expect to find them in `learn-catalog.json`; discover and verify them the normal way (search Microsoft Learn directly) for the Applied Skills tab.

### Voucher Pages

- The homepage's New vouchers list sorts by explicit `lastUpdated` dates (newest first, title as a tie-breaker). Set a date when adding or updating an offer; undated pages sort last. Initial dates were seeded from each active page's last Git modification, including maintenance edits, rather than treated as offer launch dates. The voucher index and sidebar keep their existing ordering.
- Files are lowercase slugs at `src/content/docs/vouchers/<slug>.mdx`; routes are `/certs/vouchers/<slug>/`.
- Frontmatter requires `title`, `description`, and `voucherCategory`, with category exactly `"100%"`, `"50%"`, or `"Special"`.
- `VoucherList.astro` automatically includes categorized pages on the voucher index, sorted by title. The sidebar remains hand-maintained.
- Common content uses `LinkButton`, `Steps`, `CardGrid`, and docs directives. Use notes for the core offer, cautions/dangers for restrictions, and clear CTA buttons.
- Voucher sidebar badges show the discount. An asterisk (for example, `*80%`) indicates limited availability or conditions.
- Optional review fields (frontmatter, all optional; see `docs/monitors/voucher-review.md`). They are for offers that are temporary by design (a campaign, an event, a beta window, a limited number of vouchers), not for stable offers:
  - `voucherEnds: YYYY-MM-DD`: the last day of the offer, only when the official source states it. Never guess it; a date derived from an event schedule or a lucky-draw cutoff is not the end of the offer.
  - `reviewBy: YYYY-MM-DD`: the day to look at the page again, for a temporary offer without a stated end date ("while stocks last", an event series) or whose details are still to be published.
  - `linkedExam: XX-123`: for an offer tied to a beta or upcoming exam, so the review notices when that exam leaves beta (the hub's `BETA`/`UPCOMING` status in `src/data_files/exam-status.mjs`) or is retiring or retired.
  - A stable (evergreen) offer, a standing programme such as the student discount, a partner programme or purchasable voucher bundles, carries none of these fields and is not reviewed. Never add a `reviewBy` to such a page to keep the monitor quiet: nothing lists pages without a date. When Microsoft announces that a stable offer is ending, add `voucherEnds` then.
- Upcoming offers (announced, not claimable yet). Set `voucherStarts: YYYY-MM-DD` to the first day, from the official source. Until that day (UTC; the start day itself is live) the sidebar shows an `UPCOMING` badge (amber) in place of the discount, the landing page's New vouchers list shows `Upcoming` in place of the discount label, and the voucher index card says "Upcoming, starts <date>"; at the next build after the start day all of it reverts by itself. The sidebar entry gets this by using `voucherBadge("<slug>", <discount badge>)` in `voucherItems`. Also put a `:::caution` at the top of the page saying that the offer is upcoming and that the claim steps will follow. When the offer starts, remove the banner, add the claim steps and take `voucherStarts` off: from the start day on the Voucher Review Monitor lists the page until the field is gone. An offer that people can register for or request now is not upcoming, even when its event begins later (the Partner Certification Weeks): registering is the first claim step, so such a page carries no `voucherStarts` and says at the top that registration is open. Do not invent `voucherEnds` from the event schedule.
- Ended offers. Only two conventions exist in the git history; use one of them:
  - Keep the page as a record (`levelup`, commit `36e2c83d`): remove `voucherCategory` (this is what takes the page off the voucher index, `VoucherList.astro` and the landing-page list), append `(Expired)` to the `title`, replace the availability note with a `:::caution` saying the offer is no longer active, and remove the entry from `voucherItems` in `src/data_files/docs-sidebar.ts`.
  - Delete the page (`fabricdatadays` in `12b11a4d`, `ab650beta` in `5a447884`, `ai500beta` in `39dcb9d2`, and many more): delete the `.mdx`, remove its `voucherItems` entry, convert every remaining link to it (exam pages, `src/content/blog/`) to plain text or remove it (see `docs/monitors/link-checker.md`), and when other sites may link to it add `"/vouchers/<slug>/": "/certs/vouchers/"` to `redirects` in `astro.config.mjs` (done for `fabricdatadays`, `defendersweepstakes`, `aichallenge`, `microsoftignite`).
- Paused offers. When Microsoft stops an offer without saying whether it is over for good (the Virtual Training Days events, 2026-10-14), do not call it expired: keep the page with its title, remove `voucherCategory` and the `voucherItems` entry exactly as for an ended offer (that hides it from the voucher index, the landing-page list, the sidebar and the Voucher Review Monitor), and put a `:::caution` at the top of the page saying that nothing new is currently planned and that the page will be updated if the offer returns. When it returns, restore `voucherCategory` and the sidebar entry and remove the banner.
- Recurring offers (Data Days, which comes back every few months under one address). `datadays.mdx` is paused by the Data Days Watch workflow (`scripts/pause-data-days.mjs`, `docs/monitors/data-days-watch.md`) on the first UTC day after its `voucherEnds`: the same paused state as above (no `voucherCategory`, a "This offer has ended" `:::caution`, the closed request buttons removed), and its sidebar entry is built only while the page has a `voucherCategory` (`isVoucherListed`), so nothing is edited by hand when a round ends. A live Data Days page therefore always carries `voucherEnds` (the last day to request, never an event date). The same workflow reports a new round (a moved `aka.ms/dd/...` short link, a new community post); the new round's page is written by hand, see "Starting a new round" in the runbook.
- A page without `voucherCategory` is not on any voucher list and is not reviewed.

Beta voucher format (the one layout of every beta voucher page; write it with `node scripts/new-beta-voucher.mjs`, which also prints the follow-up edits, `node scripts/new-beta-voucher.mjs` without arguments shows the options; the layout is defined once in `scripts/lib/beta-voucher.mjs` and `tests/scripts/beta-vouchers.test.mjs` fails when a page does not follow it, is not named `<code>beta.mdx`, or lacks its card on the exam page or its entry in `voucherItems`):

1. Frontmatter: title `Exam <CODE> (beta)` (the `(beta)` is what the Voucher Review Monitor uses to recognise a beta voucher page, `docs/monitors/voucher-review.md`), a quoted description `"Get 80% off the new Exam <CODE> (beta) for <certification>."` (a colon in an unquoted description breaks the page), `voucherCategory: "Special"`, `voucherEnds` (the last day of the registration/discount window stated in the official announcement) and `linkedExam` (the exam code), so the Voucher Review Monitor reminds you to retire the page when the window has passed or the exam leaves beta.
2. Import `LinkButton`, `LinkCard` and `Steps` from `@components/docs`.
3. A `:::tip` on top about the second, more private 80% beta code for another 300 people that the SME mailing list and LinkedIn group share (they last longer because they are not public), linking both and the Beta Exams page (`/certs/vouchers/betaexams/`) for how to get access.
4. Primary `Read Official Announcement` button to the Skills Hub post (tracking parameter, no `/en-us/`).
5. `:::note` with the candidate limit, the deadline and the code: "The first 300 people who take Exam <CODE> (beta) on or before <Month D, YYYY>, can get 80% off market price using code **<CODE>**."
6. An intro with the full exam title, the certification and what the exam validates (from the announcement): "Exam <CODE>: <exam name> is the new beta exam for <certification>. <what it validates, who it is for>"
7. `## How to claim the 80% discount` with three steps: register (the Learn exam or certification page), schedule on or before the deadline, use the code at payment.
8. A `:::caution` with a working Pearson VUE scheduling link, only when the default one needs replacing (`https://learn.microsoft.com/credentials/certifications/schedule-through-pearson-vue?examUid=exam.<CODE>&examUrl=...`, no `/en-us/`, no tracking parameter).
9. A `<LinkCard title="Exam <CODE> Study Materials">` to the hub exam page (`/certs/<area>/<code>/`).
10. The closing `:::tip`: not a private access code, first-come first-served for the first 300 people, not available in Turkey, Pakistan, India, or China.
11. The "More About Beta Exams" secondary button to `/certs/vouchers/betaexams/`.
12. Around the page: a `voucherItems` entry in `src/data_files/docs-sidebar.ts` (`{ text: "*80%", variant: "tip" }`), a card to the voucher page in the Get Started card of the exam page (after the study guide, before the How to Prepare card) and the announcement URL in `beta-exams.json`. Delete all of it when the offer has ended (see "Ended offers").

Verify all voucher percentages, codes, limits, deadlines, exclusions, announcement links, and scheduling links from the official source. These facts are time-sensitive; do not record changing inventory totals in this file.

### Components

- `RelatedCerts.astro` renders inside a closed dropdown (a native `<details>` whose trigger, "Related certifications", looks like the secondary button) and shows only official Expert certification requirements from `src/data_files/related-certs.ts`, with exactly two labels: `Prerequisite` and the reverse `Qualifies toward`. Each requirement records its Microsoft source. Alternative prerequisites mean at least one, not all; requirements apply to earning the certification, not sitting the exam. AZ-401's source requires passing AZ-104 or GH-300 specifically. PL-400's prerequisite certification is now earned through AB-400; do not assume a replacement exam earns the same certification. Missing hub pages link to the explicitly recorded Microsoft certification pages. Preserve retirement/beta context, and do not add sibling or suggested-progression links. `src/utils/related-certs.mjs` works the cards out: it links exam pages only (an exam's course carries the same code), leaves out an Expert certification once its exam is retired, and marks a retired prerequisite, which still counts for people who hold it. Every exam page that a requirement names carries the component; `tests/scripts/related-certs.test.mjs` checks that, the names on the cards, and that each Expert certification Learn lists for one of our exam pages is recorded.
- Microsoft Learn (`learn.microsoft.com` and its subdomains) deliberately keeps the monochrome `simple-icons:microsoft` Windows mark in LinkCard, even when a cached favicon exists. Other external hosts prefer their cached icons. The DClouds cache entry is a manually extracted Digital China mark from its official event banner, not a published favicon; preserve it if refresh cannot retrieve a replacement.
- LinkCard uses local grayscale favicons from `src/data_files/resource-favicons.json` for known external hosts, falling back to the platform icon mapping. Internal links keep the book icon. Run `node scripts/resource-favicons-sync.mjs` to fetch missing icons, or add `--refresh` to refresh existing ones; `--list` previews discovered hosts and `--google-fallbacks` retries unavailable host favicons via Google's favicon cache. Commit the manifest and matching `public/resource-favicons/*.png` assets together. Downloads run separately from builds, use declared site icons with `/favicon.ico` fallback, and are normalized to 32px grayscale PNGs. Existing cached icons survive refresh failures; visitors never request a third-party favicon service.
- `Dropdown` (`src/components/docs/preline/Dropdown.astro`, from `@components/docs`) hides text until the reader opens it: a native `<details>` whose trigger looks like a LinkCard, with `title`, an optional one-line `description` that stays visible (put the most important fact there) and an optional Phosphor `icon` (`ph:...`). The Related certifications and MeasureUp bundles dropdowns are built on it. Use it for rules and reference lists that not every reader needs, for example the exam rules in `guide/schedulingexam.mdx`, where every rule that is on a screenshot is also written as text (maintainer, 2026-12-25: the screenshots stay). Leave a blank line after the opening tag and before the closing one. The Markdown copy (`serializeMdx`) and the MCP bundle (`expandDropdown` in `mcp-worker/scripts/bundle.ts`) write the title as a heading, followed by the description and the text.
- Local components live in `src/components/*.astro`
- MDX can import `.astro` components directly
- Use the `@components/docs` barrel for docs components.
- Do not nest `Card` components inside other cards.
- Use `CardGrid` for groups of `LinkCard`s. Empty grids are tolerated on canonical exam tabs but should not be introduced on lab tabs.
- When adding a new resource `LinkCard` to an existing `CardGrid`, place it last unless it is an official Microsoft resource — a Microsoft resource goes after any other Microsoft resources already in that grid, or first if it would be the only resource in the grid.
- External `LinkCard` and `LinkButton` targets use `target="_blank"`; internal links generally do not need it.
- `LinkCard` requires `title` and `href`; `description` is optional and should stay concise. `tone="review"` (orange) is only for the generated review copy of a course page (`docs/courses.md`); never use it on an exam page. `change` (`added`, `removed` or `moved`) with `tag` marks a card that differs between the two versions of a course page (green: only the newer version has it; red: only the older, on a page with a previous course; grey `ending`: only the course in force while the change is only upcoming; yellow: both have it under different tasks, and the tag names the task on the other side), with the tag as text; only the generated page with two versions uses it (`docs/course-next.md`).
- For new exam tab blocks, prefer two-space increments (`TabItem` 2, `CardGrid` 4, `LinkCard` 6) without reformatting unrelated legacy content.

### Docs Rendering

- `Tabs.astro` renders its slot once and prepares direct child panels with `src/utils/render-tabs.mjs` (parse5). Tab buttons, unique IDs, ARIA relationships, and the first-panel state are server-rendered; client code handles switching, keyboard navigation, and saved/hash selection. Do not let Preline initialize these tablists. Without JavaScript, scoped noscript styles reveal all panels with their labels; the styles use the base cascade layer to override Tailwind's important hidden rule.
- Tables: `DocsShell.astro` fits every table to the page's width (from four columns on with tighter cells, from five with smaller text), because a table that is wider than the page hides its last columns. Only on a phone does a table with four or more columns scroll sideways, with a fade on its right edge while there is more to see. Do not give a table or its cells a fixed or `max-content` width.
- Site search: the index gets an exam page's official exam name and its certification's name as the page's title and tagline metadata (`searchNames` in `src/utils/search-names.mjs`, `data-pagefind-meta` in `DocsShell.astro`), so that a search for the official name lists the exam page first. The visible page does not change; `scripts/verify-public-routes.mjs` fails a build without the names.
- Navigation uses full document loads, not Astro ClientRouter. Initialize page components on script execution; do not register unused `astro:page-load`/swap hooks. Keep ordinary browser events such as `pagehide` (sidebar persistence), `hashchange` (tab links), and `resize`. Do not tear down listeners on `pagehide`, because back/forward cache restores the same document.
- Archived MDX pages live in `src/content/archive/` and render at `/certs/archive/<content-id>/`, with a matching Markdown endpoint. `/certs/archive/` automatically lists published entries. Archived pages display a historical-content notice (chosen by path: `vouchers/` is an expired offer, `security/sc-730` is historical, everything else a retired exam), are excluded from the sitemap and search-engine indexing, and must pass `Aside` to `<Content />` (`src/pages/certs/archive/[...slug].astro`) because `remark-callouts.mjs` turns `:::note` into `<Aside>`. When moving a page: preserve its content, update active listings/internal links, and add a redirect from its former canonical URL to the archive URL in `astro.config.mjs` (the HTML route and its `.md` variant). `src/utils/deployment-redirects.mjs` then generates the bare, `/wiki/` and `/wiki-next/` aliases from that pair. Refresh `src/data_files/public-routes.json` after the build; the old routes leave the baseline and the archive routes join it. A retired exam's lab page moves with it to `src/content/archive/labs/<area>/<code>.mdx`, which drops it from `LabList`; the archived exam page then links the archived lab route. Do not move pages without an explicit request, with one exception: every exam that carries the `RETIRED` badge is archived by the Archive Retired Exams workflow (`scripts/archive-retired-exams.mjs`, `docs/monitors/archive-retired-exams.md`), which does all of the above, builds the site and commits the move and the refreshed route baseline itself. A retired exam therefore only stays live while its badge is `RETIRING`; `node scripts/archive-retired-exams.mjs` does it by hand.
- `/certs/` is the all-exams index, owned by `src/pages/certs/index.astro`. It uses WikiList for all eight exam areas and excludes drafts. It lists the exam pages still under `src/content/docs/<area>/`; an exam moved to the archive is listed at `/certs/archive/` instead. `/wiki/` redirects to it.
- `/certs/<content-id>/` is rendered by `src/pages/certs/[...slug].astro` through `DocsPage.astro` and `DocsShell.astro`.
- `/certs/changelog/<code>/` (Study Guide Changes) is rendered by `src/pages/certs/changelog/[code].astro`, one page per exam page, from the history files (there is no `/certs/changelog/` or `/certs/courses/` index page). It is not indexed (`noindex`, left out of the sitemap in `astro.config.mjs`), has no Markdown endpoint and no "View as Markdown" action. `DocsShell.astro` shows `GuideChangeBanner.astro` under an exam's tagline, on the exam's course page (with a line about which skills the course follows and what the change did to its content) and on its Study Guide Changes page while a change is upcoming or recent (30 days, `GUIDE_CHANGE_RECENT_DAYS`); its script recomputes the day count in the browser. The plain-language summary of what Microsoft changed is generated from the two versions (`summarise`), never written by hand; the course page's banner also says how many modules and documentation pages the course gained and lost (`src/data_files/course-changes.json`, written by `course-promote.mjs --write`). Everything is described in `docs/study-guide-changes.md`.
- Legacy bare and `/wiki/` content paths redirect permanently to their canonical destinations. Every `/wiki-next` URL redirects permanently to the `/certs/` index, including old Markdown URLs.
- `remark-callouts.mjs` converts `:::note`, `:::tip`, `:::caution`, and `:::danger` directives to the local `Aside` component.

### Banner System

`AnnouncementBanner.astro` — dismissible banner with localStorage persistence (versioned via `version` prop).
`MainLayout.astro` conditionally renders the site-wide announcement strip above the navbar. Configure `ANNOUNCEMENT` in `src/data_files/constants.ts`; it is disabled by default. Set the message, optional href/linkLabel and enabled flag, and bump version to show a new announcement to visitors who dismissed the previous one. Dismissal is remembered in localStorage per version; the strip is hidden when printing. The homepage's separate announcement card remains part of `QuickLinksCenter.astro`.

### Retained Templates

`HeroSection.astro`, `LanguagePicker.astro`, `GithubBtn.astro`, the feature/testimonial section templates, and `BetaBanner.astro` are retained components, not evidence that those features are active. Verify imports before describing a template as rendered. `WikiList.astro` is active on the exam index. Do not delete unused templates as incidental cleanup.

### Key Dependencies

- **@astrojs/mdx** + **@astrojs/markdown-remark** — MDX and Unified remark processing
- **sharp** + **sharp-ico** — Image processing
- **preline** — UI components
- **tailwindcss v4** + **@tailwindcss/typography** + **@tailwindcss/forms**

### CSS

Global styles are in `src/assets/styles/global.css`; docs-specific styles are scoped to the canonical docs components.

### Logo

- Light: `/src/assets/images/logo_light.svg` (navbar)
- Dark: `/src/assets/images/logo_dark.svg` (navbar)
- Favicon: `/favicon.svg`

### Sidebar

- Groups use native details/summary controls, with their initial open state rendered on the server. JavaScript enhances them with session-scoped group and scroll persistence; opening and closing still works without scripts.
- Guide, preparation, voucher, and top-level area groups are hand-maintained in `src/data_files/docs-sidebar.ts`. Do not add top-level sidebar entries for Labs, Study Guide Courses, the hub's own study guides, or Study Guide Changes — those pages are accessed from their respective exam pages only.
- Exam entries are generated from the matching `src/content/docs/<area>/` directory by `buildExamItems()`; new exam pages appear automatically.
- Exam status badges are maintained in `src/data_files/exam-status.mjs`: `NEW`, `RETIRED`, `RETIRING`, `BETA`, `UPCOMING`, `POTENTIAL`, and `AT RISK`. The same file names each status (`examStatusNames`, e.g. "Retired") and gives the landing page its colours (`examStatusStyles`); the landing page's "Recent status changes" list (`QuickLinksCenter.astro`, which has its own `getStatusClass` switch: a new badge text needs a `case` there) shows every exam that carries one, except that a RETIRED exam is only listed for 90 days after its retirement date (below). The list keeps the order of `examStatuses` (by area, then by exam as written in the file); it is not sorted by date and has no cap. Under a BETA exam the list shows when it is expected to go live (`betaGoLiveLabel` in `src/utils/beta-go-live.mjs`, from the exam's `betaStart` in `beta-exams.json`: Microsoft's usual 10-12 weeks, the window of the beta notes; after its last day "Due to go live", and "Now live on Learn" once the Beta Exam Monitor has set `flaggedGA`); `tests/scripts/beta-go-live.test.mjs` fails when a BETA exam has no `betaStart` for it. The sidebar reads the statuses through `visibleExamStatuses()` and that list through `recentExamStatuses()`, not `examStatuses` directly.
- Keep exam entries in code order. GA exams have no badge, except NEW (below); beta uses `{ text: "BETA", variant: "tip" }`; retiring uses `{ text: "RETIRING", variant: "danger" }`; retired uses `{ text: "RETIRED", variant: "note" }`.
- **NEW** marks an exam that left beta (or launched straight to GA) less than 90 days ago: `{ text: "NEW", variant: "success", since: "YYYY-MM-DD" }`, shown green. Add it when an exam goes GA, in place of the BETA badge (the Beta Exam Monitor's GA issue says so). `since` is the day Microsoft launched the exam as generally available when that is known, otherwise the day the hub recorded it as GA (the day the monitor flagged it, or the day BETA was removed). It expires by itself: `visibleExamStatuses()` leaves it out from the 90th day on (`NEW_BADGE_DAYS`; the `since` day is day 0, so the last day shown is `since` + 89), at the next build, and a NEW without a real `since` is never shown. Write `since` as your own calendar day: the checks count in UTC, so a `since` one day ahead of the UTC day (`NEW_BADGE_SKEW_DAYS`) still counts as today, which keeps a push made after your local midnight but before UTC's from failing CI; two days ahead does not. Nothing has to remove the entry afterwards. `tests/scripts/exam-status.test.mjs` keeps the entries valid (real `since` day, at most a day ahead of the UTC day, an existing exam page, no `since` on any other status except `POTENTIAL`).
- **RETIRING becomes RETIRED once the retirement date has passed**: the date in `retiring-exams.json` is before today (UTC), the same cut-off as the `RetirementBanner` (which flips to the past tense by itself) and as the Retiring Exam Monitor's follow-up after the date (`docs/monitors/beta-and-retiring-exams.md`). On the retirement day itself the exam is still RETIRING. RETIRED is gray in the sidebar (`DocsSidebar.astro` styles the text `RETIRED` itself) and on the landing page, apart from the red RETIRING. The sidebar badge stays for good, but the landing page's "Recent status changes" list drops a RETIRED exam once `RETIRED_LISTED_DAYS` (90) days have passed since its `retirementDate` in `retiring-exams.json` (the retirement day is day 0, so the last day listed is the date + 89; counted at the next build, like NEW). That is why a RETIRED badge needs its tracker entry: `QuickLinksCenter.astro` passes the entries' `retirementDate`s to `recentExamStatuses()`, and a RETIRED exam without a real date there is left out of the list. `tests/scripts/exam-status.test.mjs` checks this and that every exam with a status has its page, live in `src/content/docs/` or archived in `src/content/archive/` (the landing list links the archive route when the live page is gone); if a retired page is deleted from both places, remove its badge too. The `retiring-exams.json` entry stays as history (the monitor sets `notified` itself and never notifies again), and the exam page and its resources are kept but do not stay live: the Archive Retired Exams workflow moves the page and its lab page into the archive (see Docs Rendering) and redirects the old addresses, so only the `RETIRED` badge has to be set by hand and nothing is deleted. AZ-800 and AZ-801 are RETIRED (retired September 30, 2026, per Microsoft Learn's "Recently retired exams" table, `https://learn.microsoft.com/credentials/support/retired-certification-exams`).
- Wiki pages are separate from the sidebar: `WikiList.astro` auto-discovers exam pages by area prefix, sorts collection IDs, and reads the official `examName`; description parsing is only a fallback for legacy pages.
- `VoucherList.astro` filters docs by `voucherCategory`, sorts by title, and constructs `/certs/${voucher.id}/` routes.

### Redirects

- Defined in `astro.config.mjs` under `redirects: { ... }`
- `src/utils/deployment-redirects.mjs` generates `dist/_redirects` from those definitions and built docs routes, including legacy HTML and Markdown addresses. Do not maintain a second `public/_redirects` file. Exact rename rules override generated aliases; static HTML redirect stubs remain a fallback. Cloudflare HTTP status behavior must be verified after deployment, not with plain Astro preview.
- Add redirects when exams are renamed/moved or certification structures change; retain legacy routes to avoid broken inbound links.
- When Microsoft renames an exam in place (PL-400 became AB-400 on 2026-10-16, same certification, an updated exam), move the exam page and its lab page to the new code and area (`git mv`, so the history follows), redirect the canonical and legacy addresses of both in `astro.config.mjs` (the build generates Cloudflare 301 rules), update internal links, put a note at the top saying what happened, mark the new exam NEW, and keep resources made for the old exam with its code in their titles until equivalents exist. An exam that is only retired, with a replacement page of its own, keeps its page and gets the retirement treatment instead.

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

## Build & Verify

```bash
pnpm install --frozen-lockfile  # Install deps
pnpm build                      # astro check + astro build --force + Pagefind index
pnpm dev                        # Local preview
```

- Build must pass with 0 errors before committing.
- **Run what CI runs before you call work done** (any agent, any change; CI is `.github/workflows/ci.yml`, and a red CI on `main` is the one thing the maintainers do not want to find after pushing): `pnpm format:check`, `pnpm lint`, the **whole** `pnpm test:scripts` (not only the tests of the files you touched: a change can break a test of another area, such as a doc or a route baseline), and `pnpm build`. The only failures you may leave are ones that already fail on `main`, and the report says which (today: the `tasks-helper` tests on Windows paths). Compare with `git stash` or the CI log before calling a failure "old". A script or workflow you add comes with offline tests that CI runs too.
- **A test that passes on Windows can fail on the Linux runner.** Before pushing a new test, check it for: a clock used as a cache key or an ordering (`Date.now()` repeats within a millisecond on a fast machine; Node caches an imported module by its address, so a second `import()` of a rewritten file needs a unique address), path separators and drive letters, case-sensitive file names, CRLF in files read back (the repository is LF), and temp paths. Run a new test file several times in a row (`for i in 1 2 3 4 5; do node --test <file>; done`) to catch flakiness, and read a failing CI log (`gh run view <id> --log-failed`) instead of guessing. After the maintainer pushes, `gh run list --workflow CI --limit 3` shows whether the run is green; a red one that your change caused is yours to fix first.
- Anything that adds, moves or removes a public route needs its baseline refreshed in the same change (`pnpm exec astro build --force`, then `node scripts/verify-route-manifest.mjs --update`), and a changed `.mjs`, `.yml` or `.ts` file in the `format` globs needs `pnpm exec prettier --write` on it, because `pnpm format:check` is the first CI step.
- `pnpm build` runs `scripts/verify-public-routes.mjs` to guard the exam index, sitemap exclusions, critical legacy routes, and Cloudflare redirect count. `scripts/verify-route-manifest.mjs` checks the complete public-route baseline in `src/data_files/public-routes.json`, follows redirect chains, and verifies that configured GA4/GTM IDs are present in built HTML/JS. When deliberately adding/removing routes, first build with `pnpm exec astro build --force`, then run `node scripts/verify-route-manifest.mjs --update` and review/commit the baseline diff alongside the route change. The review copy of a course page (`courses/<name>-review`, `docs/courses.md`) is left out of the baseline, so generating or deleting one needs no update. The build also generates and verifies `dist/pagefind/pagefind.js`; use `pnpm preview` to test site search locally.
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

### GitHub Actions workflows

- **Workflows that push to `main`** (every monitor that commits a tracker): `tests/scripts/workflows.test.mjs` is one test over all of them. No two start in the same minute on the same weekday (the monitors that start at minute 20 do so at different hours: a test over the whole set, not a claim in each monitor's own comment, keeps it true), and every one retries its push three times (`for attempt in 1 2 3; do git pull --rebase && git push && exit 0; ...`). GitHub often starts a scheduled run hours late, so distinct start times are a convenience and the retry is the protection. `tests/scripts/workflow-commit-steps.test.mjs` runs the commit step of each of them for real against a scratch git remote (no commit when the tracker is unchanged, only the files the step names are committed, a rebase onto what landed on `main` meanwhile, a rejected push tried again, a failed step after three rejections); it finds the workflows by their `git push`, so a new one is covered the day it is added. A workflow that starts pushing must be added to the `KNOWN_PUSHERS` list in `tests/scripts/workflows.test.mjs` on purpose.
- **Workflow hygiene** (each rule has a test in `tests/scripts/workflows.test.mjs`, so a new or edited workflow that breaks one fails `pnpm test:scripts`): every `uses:` is pinned to a full 40-character commit SHA with the tag in a trailing comment (`# v6`), and `.github/dependabot.yml` proposes the updates (weekly: one grouped pull request for the actions; for the npm packages of the pnpm workspace one pull request for minor and patch releases, a pull request of its own for every major release, and a 7-day cooldown before a new release is proposed; security updates skip the cooldown); every `actions/setup-node` step reads `node-version-file: .node-version` (24) instead of naming a version; every job has a `timeout-minutes`; `contents: write` is only for the jobs that push; a job that may push and also runs code from outside the repository (`pnpm install`, a program an action downloads) keeps its token away from that code: `persist-credentials: false` on every checkout, no token in the env of the job or of the step that runs the code (`token: ""` for lychee's action), and the commit step sets the remote URL with the job token itself; a workflow that pushes to `main` never cancels a run half way (`cancel-in-progress: false`); a monitor opens its issue before it commits its tracker, and a failed issue step skips the commit; CI (`ci.yml`) runs on pull requests, on pushes to `main` and by hand.
- **Failure issues with a stable title:** a monitor that only has a message file (`/tmp/<monitor>-error.md`) must not open "<Monitor> Failed — <run id>" for every failing run (a check that fails every 6 hours would make 4 issues a day). The workflows of the New Exam Monitor (`New Exam Monitor Failed`, `New Exam Monitor: study guide check stopped`), Skills Hub Watch (`Skills Hub Watch Failed`, `Skills Hub Watch: Discussions board check failed`), Learn Content Watch (`Learn Content Watch Failed`), MeasureUp Monitor (`MeasureUp Monitor Failed`), Course Videos Monitor (`Course Videos Monitor Failed`), Lab Registry Monitor (`Lab registry: the sync failed`), Learn Course Tracker (`Learn courses: the sync failed`) and Course Guide Watch (`Course Guide Watch Failed`) and Archive Retired Exams (`Archive retired exams: the archive failed`) and Data Days Watch (`Data Days Watch Failed`) and YouTube Channel Watch (`YouTube Channel Watch Failed`) call `scripts/failure-issue.mjs` (Node, no dependencies, the `gh` CLI and the job token, label `bug`, never an assignee): `raise --title <title> --file <message> [--repeat-hours N]` creates the issue (creating the `bug` label first when the repository lacks it, `ensureLabel` of `scripts/lib/gh.mjs`, because `gh issue create --label` fails for a missing label) or adds the message as a comment on the oldest open copy (`--repeat-hours 24` keeps a 6-hourly check to one comment a day), and `clear --title <title> --comment <text>` closes every open copy after the next healthy run. A failing `gh` makes the step red. Source Watch uses the same functions (`raiseIssue`, `closeOpenIssues`) for its own running issues. Tests, fully offline (an in-memory `gh`, a fake `gh` script, and the step order and the raise and clear conditions of the twelve workflows that use it), are in `tests/scripts/failure-issue.test.mjs`: a change to a failure step of one of those workflows has to keep it green. The monitors that still use `peter-evans/create-issue-from-file` with the run id in the title (Partner Designation, Learn URL Check, Applied Skills and Voucher Challenge run weekly, so one failure a week at most; the daily Beta Exam Monitor can still open one per failing day) are not moved yet: switch a failure step to the script when its monitor starts failing more often. The runbook of every monitor is in `docs/monitors/` (see Monitors).

---

## Missing Resources Audit

Internal to-do list of exam pages that lack a link of a given resource type. Not rendered on the site, not in the sidebar, not part of the build or CI.

- **Script:** `scripts/audit-missing-resources.mjs` — run with `node scripts/audit-missing-resources.mjs`
- **Output:** `src/data_files/missing-resources.json` — `{ "<Resource Type>": ["<CODE>", ...] }`, codes sorted alphanumerically
- **Scope:** every `<CODE>.mdx` in the eight exam areas; pages with `draft: true` are skipped

### What it checks

Only whether the button is present **on our page** — it does not verify that the resource exists on Microsoft Learn or the vendor site. Detection is by `LinkCard` **title**, not URL: a page counts as having a resource type when one of its `<LinkCard title="...">` buttons matches. Hrefs are never inspected.

| Key                          | Counts as present when the page has a `LinkCard` titled                                                                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MS Learn Course              | exactly `Microsoft Learn`                                                                                                                                                                                                                                                                                             |
| MS Learn Practice Assessment | starting with `Microsoft Learn Practice Assessment` (covers the `(AI Skills Navigator)` variant)                                                                                                                                                                                                                      |
| MS Learn Exam Readiness Zone | exactly `Microsoft Learn Exam Readiness Zone`                                                                                                                                                                                                                                                                         |
| Exam Labs                    | exactly `Exam Labs`, or `Labs and Case Studies` (used only by SC-100, whose lab page also holds case studies)                                                                                                                                                                                                         |
| GitHub Labs                  | n/a on the exam page — present when `labs/<area>/<code>.mdx` exists and its active `<TabItem label="Microsoft GitHub">` tab contains at least one `LinkCard` that is not titled with another exam's code (`MB-330: Case Study 1 Prod Mgmt EX 1 to 4` on AB-330 is a lab kept from the predecessor and does not count) |
| MeasureUp                    | starting with `MeasureUp ` except `MeasureUp Subscriptions` (the generic link on every page); data-driven pages also count `measureUpReleased: true`                                                                                                                                                                  |
| Whizlabs                     | starting with `Whizlab`/`Whizlabs` (case-insensitive)                                                                                                                                                                                                                                                                 |
| Pluralsight                  | starting with `Pluralsight`                                                                                                                                                                                                                                                                                           |
| Udemy                        | containing the word `Udemy` anywhere                                                                                                                                                                                                                                                                                  |
| Microsoft ESI                | starting with `Microsoft Enterprise Skills Initiative` (a suffix such as `Instructor-led course` is fine)                                                                                                                                                                                                             |

- **ESI is checked by hand.** `esi.microsoft.com` is not public and its page is a script shell, so no monitor can tell whether ESI has training for an exam (the Link Checker and Source Watch cannot read it either, see `docs/monitors/source-watch.md`). The ESI Check Reminder (`docs/monitors/esi-check-reminder.md`) turns this list into a checklist issue every second month, leaving out the exams on the `MS Learn Course` list (no course on Learn, so nothing for ESI to offer). The card is a search by exam code, `https://esi.microsoft.com/Search?q=<CODE>&avail=Available&learningoption=Advanced+Role+Based`: a maintainer with ESI access opens it for each exam of the list and adds the card (Videos tab, next to the other instructor-led training) only when the search returns training. The ESI voucher page (`src/content/docs/vouchers/microsoftesi.mdx`) names the exams the 50% voucher covers (Azure, Security/Compliance/Identity, Power Platform, Dynamics 365 except MB-335) but not which exams have ESI training, so the list is not narrowed to those areas. On 2026-11-02 the maintainer checked ESI by hand and 19 exams without a NEW badge were exempted (`scripts/lib/audit-exemptions.mjs`, `Microsoft ESI`); the NEW exams stay on the list for a later round.
- A bare `<MeasureUpCard />` has no `LinkCard` in the MDX: the audit counts the titles it shows (`MeasureUp Assessment`, `MeasureUp Practice Test`, from the MeasureUp Monitor's baseline) as the page's `MeasureUp` buttons, so such a page is present when the baseline has a product for the exam.
- MDX (`{/* */}`) and HTML (`<!-- -->`) comments are stripped first, so commented-out placeholders count as missing.
- Only `<LinkCard>` titles are read; `<Card title="MeasureUp Practice Tests">` containers and `<TabItem label>`s are ignored.
- Buttons borrowed from a predecessor exam (`AZ-800: MeasureUp Assessment` on AZ-802, `AZ-500: Pluralsight Course` on SC-500, `MB-330: MeasureUp Assessment` and the `MB-330:` labs of `labs/aibusiness/ab-330.mdx` on AB-330) intentionally do **not** count — the page still lacks its own resource, which is exactly what the periodic sweep should look for.
- Because detection is name-based, new buttons must use the canonical titles above (e.g. `John Christopher's Course on Udemy`, not `John Christopher SC-200 Course`) or they will be reported as missing.
- To track a new resource type, add one entry to `RESOURCE_TYPES` in the script with the button title it should look for, and re-run.
- An exam that cannot have a resource on purpose is exempt: add it, with the reason, to `scripts/lib/audit-exemptions.mjs` (resource type, then exam code) and re-run the audit; it then no longer appears in that list. Only add an exemption after checking, and write the date of the check in the reason.

### Working the list

1. Pick a key and an exam code from the JSON.
2. Verify the resource actually exists for that exam (Microsoft Learn, MeasureUp, vendor site). Never infer it from URL patterns — see Content Rules.
3. If it exists, add it to the exam page in the correct tab (Exam Page Anatomy) using the normalized URL Formats and tracking params.
4. If it does not exist, leave the entry; the list is expected to contain permanent gaps.
5. Re-run the script and commit the regenerated JSON together with the page edits.

### Known intentional gaps (do not "fix")

- **Exam Labs / GitHub Labs:** AB-100, AZ-305 — design/architect-tier exams with no lab page by design (see Lab Pages). SC-100 is no longer a gap: it is the documented exception with a lab page.
- **GitHub Labs, exempt (left out of the list):** AB-100, AZ-305, AB-731, AZ-401, AZ-700, DP-750 and AI-901 have no GitHub lab that is not already on the Microsoft Learn tab, so `scripts/lib/audit-exemptions.mjs` leaves them out of the list, each with its reason (checked 2026-10-16; AI-901 on 2026-10-21, when its GitHub cards were replaced by the Learn exercise units that wrap those labs). In short: AI-901's labs are the Learn exercise units that wrap `mslearn-ai-fundamentals` and `mslearn-ai-concepts`; AB-100 and AZ-305 have no lab page by design (see Lab Pages); GH-500 is no longer exempt (2026-11-17): the Learn exercises wrap the GitHub Skills repositories of its three topics, but Secure code game is not wrapped and went on its Microsoft GitHub tab (GH-100, GH-200, GH-300 and GH-900 were exempt too until 2026-11-02, when GitHub Skills courses that no Learn unit wraps went on their Microsoft GitHub tabs; GH-600 is covered via other Microsoft-owned GitHub repos); DP-750 has a course repository (`MicrosoftLearning/DP-750T00-Implement-Data-Engineering-Solutions-using-Azure-Databricks`) whose labs are the Learn exercise units that wrap them (the unit pages link the repository's Pages instructions), so the Microsoft GitHub tab stays commented out (Lab Page Workflow, no duplicates); AB-731 (a no-code leadership exam) has no repository; AZ-401 has no course yet, and the Lab Repo Check reports its repository when it appears (GH-700 was exempt too until 2026-11-02, when its lab page was created with GitHub Skills courses). `tests/scripts/audit-exemptions.test.mjs` fails when an exempt exam names no page, still sits in the JSON, or has got a Microsoft GitHub tab (remove its exemption then).
- **Exam Labs and GitHub Labs, MOS exams (exempt):** MO-110, MO-111, MO-210, MO-211 and MO-310 have no lab pages by design: their skills are practised in the Office app itself and Microsoft publishes no labs for them (checked 2026-12-10), so `scripts/lib/audit-exemptions.mjs` leaves them out of both lists. They stay on the `MS Learn Course` list on purpose: that list is what keeps them out of the ESI Check Reminder's checklist. `tests/scripts/audit-exemptions.test.mjs` fails when one of them gets an Exam Labs card or a lab page.
- **GitHub Labs, AZ-700 (exempt too):** the course repository (`MicrosoftLearning/AZ-700-Designing-and-Implementing-Microsoft-Azure-Networking-Solutions`) is mirrored by the Learn exercises already on the page; its 17 instructor demos in `Instructions/Demos` are not on Learn (checked 2026-10-16), and the maintainers decided on 2026-10-16 not to list them. The list is empty as a result; link the demos on the AZ-700 lab page's Microsoft GitHub tab and remove the exemption if that ever changes.
- **New beta pages (temporary):** AZ-401 and GH-700 were created on 2026-10-14 with empty tabs because Microsoft Learn has no course, practice assessment, lab or MeasureUp product for them yet (`az-401t00` and `gh-700t00` return 404). They show up in most lists of the audit until resources are verified and added; AZ-401 got its lab page on 2026-12-02 (30 cards, 26 on the Microsoft Learn tab: the exercise units of its course's modules, the docs tutorials of the Azure SRE Agent and the hands-on pages of its study guide course, plus 4 Applied Skills the study guide's tasks name; the Microsoft GitHub tab is commented out, no lab repo yet), as GH-700 did on 2026-11-02. AB-330 (beta since 2026-10-16, from the maintainers; its exam page and `ab-330t00` course answer 404, so its Exam link is the certification page) is in the same state.

---

## Monitors

Scheduled GitHub Actions workflows, each with a dependency-free Node script in `scripts/`, that watch Microsoft Learn and other sources, or the hub's own pages, and open GitHub issues when a page needs attention. None of them is rendered on the site or part of the build. Their detail is not in this file: every monitor has a runbook in `docs/monitors/` (workflow, script, tracker, what is alerted, failsafes, running it locally, working its issues), and `docs/monitors/README.md` is the index with the conventions they share.

| Monitor                                   | What it does                                                                                                                                                                                         | Runbook                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Beta Exam Monitor, Retiring Exam Monitor  | Beta exams that went GA; retiring exams against Learn's retirement tables, with a notification on the retirement day and a follow-up once Learn lists the exam as retired                            | `docs/monitors/beta-and-retiring-exams.md` |
| New Exam Monitor                          | New exams and certifications on Learn, changed study guides (and the version history behind the Study Guide Changes pages), hub pages that no longer match Learn                                     | `docs/monitors/new-exam-monitor.md`        |
| Applied Skills Monitor                    | New and retired Applied Skills against the lab pages that link them                                                                                                                                  | `docs/monitors/applied-skills.md`          |
| MeasureUp Monitor                         | MeasureUp's Microsoft catalog: new products, stale MeasureUp links, and the bundles the exam pages show                                                                                              | `docs/monitors/measureup.md`               |
| Course Videos Monitor                     | Which `aka.ms/<CODE>onYouTube` short links resolve to a playlist, and cards that do not use the short link                                                                                           | `docs/monitors/course-videos.md`           |
| YouTube Channel Watch                     | New videos of the watched YouTube channels (John Savill's): exam videos, and topic videos matched to exams by the skill lines of their study guides                                                                                     | `docs/monitors/channel-watch.md`           |
| Learn Course Tracker                      | Every Learn catalog course and the exam pages it is assigned to (exam courses by rule, others by relevancy, confirmed by the maintainer); new courses, missing cards, removed courses                | `docs/monitors/learn-courses.md`           |
| Partner Designation Skilling Requirements | Partner Center pages behind the partner skilling guide page                                                                                                                                          | `docs/monitors/partner-designations.md`    |
| Voucher Challenge Monitor                 | New Microsoft voucher challenge and sweepstakes pages                                                                                                                                                | `docs/monitors/voucher-challenge.md`       |
| Voucher Review Monitor                    | Voucher pages that need a second look (end date, review date, linked exam) and the announcement state of beta exams                                                                                  | `docs/monitors/voucher-review.md`          |
| Learn URL Check                           | Every `learn.microsoft.com` URL in `src/` against learnsync's data                                                                                                                                   | `docs/monitors/learn-url-check.md`         |
| Link Checker                              | Internal links of the built site, allowlisted external links, links that now redirect to a parent page of their own site or to a sign-in page, YouTube videos and playlists and LevelUp course pages that no longer exist | `docs/monitors/link-checker.md`            |
| Skills Hub Watch                          | Skills Hub blog announcements of exams, betas, vouchers and retirements, and the blueprint surveys Microsoft posts on the Discussions board                                                          | `docs/monitors/skills-hub-watch.md`        |
| Official News Collection | Microsoft Learn and Reactor video artifacts and Exam Readiness Zone link discovery, without repository writes | `docs/monitors/rss-publish.md` |
| RSS Publish | Publishes credential changes, Skills Hub announcements, Microsoft and John Savill exam videos and Sunday resource digests when the tracker changes | `docs/monitors/rss-publish.md` |
| Data Days Watch                           | Data Days voucher rounds (short links, community feed) and the pause of the Data Days page after its offer                                                                                           | `docs/monitors/data-days-watch.md`         |
| Lab Registry Monitor                      | Every Learn hands-on page and its exams: pages without an exam, pages a lab page lacks, pages Learn stopped listing                                                                                  | `docs/monitors/lab-registry.md`            |
| Lab Repo Check                            | Archived, deleted and new GitHub lab repositories                                                                                                                                                    | `docs/monitors/lab-repo-check.md`          |
| Learn Content Watch                       | New practice assessments and instructor-led courses on Learn for the exams the hub covers                                                                                                            | `docs/monitors/learn-content-watch.md`     |
| Source Watch                              | The Microsoft program and policy pages, and other hosts' programme pages, that the guide pages are written from                                                                                      | `docs/monitors/source-watch.md`            |
| Tests Review Reminder                     | One-time issue asking whether the monitors' tests can go                                                                                                                                             | `docs/monitors/tests-review-reminder.md`   |
| ESI Check Reminder                        | Every second month, a checklist issue of the exams with no ESI card, to check by hand                                                                                                                | `docs/monitors/esi-check-reminder.md`      |
| Course Guide Watch                        | Every course against the recorded versions of its study guide: one issue per exam whose tasks changed, saying when the new skills count (upcoming or in effect) and what changes for the course      | `docs/monitors/course-guide-watch.md`      |
| Archive Retired Exams                     | Not a monitor: moves the page and the lab page of every exam with the `RETIRED` badge into the archive (links, redirects, route baseline), after a build and the content tests                       | `docs/monitors/archive-retired-exams.md`   |

`docs/monitors/learn-research-caches.md` is not a monitor: it records where the Microsoft Learn research caches live (`mscerts/learnsync`) and which monitor reads them. The Missing Resources Audit stays in this file: it is a script run by hand, not a workflow.

Rules:

- Before you change, run or debug a monitor, read its runbook in `docs/monitors/` first.
- Code, tests and runbook change together: a change to a monitor's script, workflow or tracker updates its runbook and the tests that read it in the same change. A new monitor comes with its runbook and a row in `docs/monitors/README.md` and in the table above. Durable guidance about a monitor goes into its runbook, not into this file (see Repository Memory).
- This repository is public, so the rule in "Board content stays private" (under Task Board) applies unchanged to runbooks, to the issues the monitors write, and to code comments and commit messages: never copy private board content into them.

---

## Repository Memory

- Merge durable guidance from every `/memories/repo/` file into the relevant section of this `AGENTS.md` file.
- When adding or changing repository memory, update `AGENTS.md` in the same task and consolidate overlapping guidance instead of duplicating it.
- If a memory file conflicts with `AGENTS.md` or another memory file, ask the user which rule should take precedence before merging.
- Do not merge temporary `/memories/session/` notes unless the user explicitly promotes them to durable repository guidance.
