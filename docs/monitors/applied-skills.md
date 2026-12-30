# Applied Skills Monitor

*Runbook of the Applied Skills Monitor. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md).*

Daily sync of a cache of every Microsoft Applied Skills credential, cross-referenced with the pages that link to it. Not rendered on the site, not part of the build.

- **Workflow:** `.github/workflows/applied-skills-monitor.yml` — runs daily 06:30 UTC (on Mondays only until 2026-12-30) + manual trigger; the issue step runs BEFORE the cache commit (a failed issue step skips the commit, so the next run reports the same skills again) and the commit retries its push three times
- **Script:** `scripts/applied-skills-sync.mjs` — Node, no dependencies; run with `node scripts/applied-skills-sync.mjs`. Tests, fully offline, in `tests/scripts/applied-skills-sync.test.mjs`: the script runs from a scratch copy of itself next to a copy of `scripts/lib` (it finds the pages relative to its own location, so the test supplies its own pages and cache), with `tests/fixtures/legacy-monitors/fake-fetch.mjs` preloaded through `node --import` because the skill pages are read from a fixed `learn.microsoft.com` address (an address without a route is a 404 that says so on stderr, so a run never leaves the machine); the helpers are in `tests/fixtures/legacy-monitors/harness.mjs`. The retries after an HTTP error (three attempts, 5 and 10 seconds apart) are not covered, because the pauses have no override.
- **Cache:** `src/data_files/applied-skills-cache.json` — `{ lastSynced, active: [...], new: [...], retiring: [...] }`
- **On new or retired skills, and on a retirement date that appears, moves or is withdrawn:** opens a GitHub issue (`enhancement`, titled `Applied Skills Changes Detected — <run id>`) listing them with products / affected pages
- **On failure:** opens ONE GitHub issue (`bug`, titled `Applied Skills Monitor Failed`, a comment per further failed run, closed by the next healthy run, see `AGENTS.md > CI/CD`) — listing API down or reshaped, too many detail pages failing, corrupt cache
- **Env:** `LISTING_URL`, `BASELINE_FILE`, `REPORT_FILE`, `ERROR_FILE`, `GITHUB_OUTPUT`, `MIN_SKILLS` (10), `MAX_RETIRED_PCT` (50), `MAX_PAGE_FAILURE_PCT` (50) and `FETCH_DELAY_MS` (500); the script header lists the defaults. It writes the `GITHUB_OUTPUT` keys `changes_found`, `baseline_updated` and `extraction_failed`, in lower case. There is no `TODAY` override: `lastSynced` comes from the real clock, so the tests age the stored one and check that a quiet run leaves it alone.

## Data sources
1. **Listing:** `https://learn.microsoft.com/api/contentbrowser/search/credentials?locale=en-us&$filter=credential_types/any(t: t eq 'applied skills')&$top=100` — the JSON API behind `learn.microsoft.com/credentials/browse/?credential_types=applied%20skills`. Paged with `$skip`; `hidden: true` entries are ignored. Retired skills are silently dropped from this listing, but a missing one is not proof: the skill's own page decides.
2. **Detail page** `https://learn.microsoft.com/credentials/applied-skills/<slug>/` for every skill (listed, cached, or linked from a lab page): the `<h1>` gives the name (leading `Microsoft Applied Skills:` stripped), the `Product` links in "At a glance" give the product names exactly as shown on the page (the listing's `display_products` adds parent products such as `Windows` that the page does not show, so it is only a fallback), and `<meta name="retirementDate">` / the `has been retired` warning box flag retirement. A skill counts as retired from the day after its `retirementDate`, like an exam. Retired pages usually keep returning HTTP 200 with a past `retirementDate` and no warning box; some have only the warning box and stay in the listing (on 2026-12-29 "Create an AI agent" and "Implement knowledge mining with Azure AI Search", which no page of ours links). A skill is gone when its address answers 404 or leads to another page of Learn (`scripts/lib/page-gone.mjs`, the same rule as for the courses).
3. **Our pages:** every non-draft page under `src/content/docs/` (comments stripped) is scanned for `credentials/applied-skills/<slug>`; the `resources/study-guides/...` path is not a skill and is skipped. The lab pages are what the categories below go by; the other pages (on 2026-12-29 the exam pages of AB-730, DP-1000 and GH-200) are kept apart, so that a retirement names them too. The archive is not read: it shows what there was.

## Entry shape
`{ name, url, products, labPages, otherPages?, retirementDate? }` — `url` is the repo-normalized form `https://learn.microsoft.com/credentials/applied-skills/<slug>/?WT.mc_id=studentamb_165290` (copy-paste ready for a `LinkCard`); `labPages` are collection IDs like `labs/azure/az-900`; `otherPages`, only there when some other page links the skill, are paths like `github/GH-200`; `retirementDate` (`YYYY-MM-DD`) appears only when the page exposes one — a future date is an announced retirement of a still-active skill.

## Category rules (applied every run)
- On Learn and not in the cache → `new` if no lab page links it, otherwise straight to `active`.
- `new` → `active` automatically once any lab page links it. To mark a skill as intentionally unmapped (no matching exam, e.g. the C# one), move its entry to `active` by hand; manual placement in `active` is preserved even with empty `labPages`.
- `active`/`new` → `retiring` when the skill's page reports retirement or is gone, whether the listing still names the skill or not; a link of ours to a slug that is not on Learn at all is also reported as `retiring`. A skill that the listing leaves out while its page works stays where it is (one line in the log).
- `retiring` entries stay until no page links them, then they are dropped automatically. `retiring` → `active` if the skill's page works again.
- A page of Learn that cannot be read changes nothing for its skill.
- A `retirementDate` in the future changes no category. When it appears, moves or is withdrawn, the issue lists the skill with its pages, if a page links it.
- The issue only reports what changed *this run*: a skill with a new category or a new date. Items already sitting in `new`/`retiring` and dates already in the cache are not re-reported.

## Failsafes (no cache write, failure issue instead)
- Listing fetch fails after 3 attempts, returns invalid JSON, yields `< MIN_SKILLS` (10) visible skills, or sends fewer skills than its own `count` says
- More than `MAX_RETIRED_PCT` (50%) of previously known skills are retired or gone in one run (the pages of Learn probably changed)
- More than `MAX_PAGE_FAILURE_PCT` (50%) of detail pages fail with non-404 errors (site blocking); individual failures fall back to cached/listing data with a warning
- Corrupt cache JSON

## Working the list
1. `new`: verify the skill on Microsoft Learn, decide which exam(s) it fits (use `products`), add a `LinkCard` to the Applied Skills tab of the matching lab page(s) following the `AGENTS.md > Lab Pages` conventions, or move the entry to `active` if it maps to no exam.
2. A retirement date: put it into the skill's card on each page the issue lists, `description="Retires on March 31, 2027."` (in front of a description that the card already has), and change or remove it when the date moves or is withdrawn. The card stays until the skill has retired. If it is still there afterwards, this monitor reports the skill as retired and the Passed Dates check (`docs/monitors/passed-dates.md`) reports the sentence.
3. `retiring`: remove the `LinkCard` from every page in `labPages` and `otherPages` (keep the commented-out tab placeholder if the tab becomes empty).
4. Re-run `node scripts/applied-skills-sync.mjs` and commit the regenerated JSON together with the page edits. The file is only rewritten when `active`/`new`/`retiring` actually change.
