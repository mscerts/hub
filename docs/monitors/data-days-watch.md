# Data Days Watch

*Runbook of the Data Days Watch. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md).*

Data Days is Microsoft's data and AI event series on the Fabric Community. Every round (summer and fall 2026 so far) brings an exam voucher offer with its own exams, discounts, dates, request forms and terms, and the hub page for it, `src/content/docs/vouchers/datadays.mdx`, is written by hand. This workflow does two jobs around that page: it tells the maintainers when a new round shows up, and it pauses the page when the offer has ended. It never writes the offer itself. Not rendered on the site, not part of the build.

- **Workflow:** `.github/workflows/data-days-watch.yml` — every four hours at minute 32 (cron `32 */4 * * *`; once a day until 2026-12-30) + manual trigger with a `force_baseline` checkbox. A run is never cancelled half way (a newer run waits). Order of the steps: pause, check, issue, commit, fail-if-needed, failure issue. The pause comes first so the check describes the page as it is afterwards; the issue comes before the commit (a failed issue step skips the commit, so the next run reports the same change again); the run is failed only after the commit, so a problem with the feed never blocks the pause or the tracker.
- **Scripts:** `scripts/data-days-watch.mjs` (the watch) and `scripts/pause-data-days.mjs` (the pause), Node, no dependencies. Tests, fully offline (a local fake of aka.ms and of the feed, a scratch copy of the page, and the workflow's schedule and step order), in `tests/scripts/data-days-watch.test.mjs` and `tests/scripts/pause-data-days.test.mjs`.
- **Tracker:** `src/data_files/data-days-watch.json` — `{ lastSynced, links: { "<aka.ms path>": { target, firstSeen, changedOn? } }, feed: { problem, problemOn? }, posts: [{ id, title, link, pubDate, matched }] }`. Only rewritten when something in it changed, so a quiet day produces no commit.

## What it watches

The community pages (`community.fabric.microsoft.com`) answer a script with HTTP 403 and the request forms need a sign-in, so the offer itself cannot be read. Two things can:

- **The aka.ms short links of the programme** (`LINKS` in the script: `dd/cert`, `dd/schedule`, `dd/cert100`, `dd/cert50`, `dd/cert100/terms`, `dd/cert50/terms`, `dd/modules` and `FBC-VoucherFAQ`). Each is asked once with the redirect not followed; the answer is the `Location` header (compared without tracking parameters, fragment or trailing slash). Microsoft reuses the short links from round to round and points them at the new pages, so a link that now leads somewhere else is the first sign of a new round (`dd/cert` and `dd/schedule` are the "round" links, the forms and terms get a new campaign id each round). A link that answers 404/410 or no longer redirects is reported only when two runs in a row say so (`GONE_RUNS`); a link that cannot be read at all (timeout, 5xx, 429 after the retries) keeps its record and is no evidence. When none of the links can be read on 3 days in a row (`LINK_FAILURE_DAYS`; a day counts once, however many runs fail on it), that is a problem of the check itself.
- **The Fabric Community blog feed** (`https://community.fabric.microsoft.com/rss/board?board.id=community_blog`, answers with a redirect that the script follows; 20 newest posts with their full text, about a month of them). A new post is reported when `voucher` is in its title or text, or when its title is a "Data Days" title about certification, the schedule, a study group, a round, a season or a kick-off. Every new post is recorded either way and never reported twice; a post more than `OLD_POST_DAYS` (60) older than the newest known one is a stale snapshot and is ignored. The feed is a secondary signal: it only reaches back about a month, so the short links are the dependable one. An unreadable feed (a 403 for the runner, say) is counted, once a day, and becomes a problem after 5 days (`FEED_FAILURE_DAYS`); `FEED_URL=off` leaves the feed out. **Not verified from a GitHub runner when it was built (2026-12-05, only from a laptop)**: if the feed is blocked there, the short links keep working and the failure issue says so after 5 days.

The first run (no tracker) and a run with `force_baseline` record everything silently. A link added to `LINKS` later is recorded silently on its first read. `tests/scripts/data-days-watch.test.mjs` fails when the Data Days page links an `aka.ms/dd/...` or `aka.ms/FBC-...` short link that is not in `LINKS`.

## On a change

ONE GitHub issue per run (`enhancement`, no assignee) titled `Data Days: short links moved (schedule, cert100), 1 new post` (at most 200 characters). It says whether a round link moved, what the hub page is now (live with its end day, or paused), a table of the moved links with the old and the new address, the new posts with a 300-character excerpt, and a checklist. Text that came from a feed is plain (no HTML, links to unknown hosts, `@mentions`, `#123` references or code spans); only `community.fabric.microsoft.com`, `learn.microsoft.com` and `aka.ms` addresses are linked. Everything in it is unverified: open the pages in a browser.

## The pause

`scripts/pause-data-days.mjs` follows the "Paused offers" convention of `AGENTS.md > Voucher Pages`. On the first UTC day after `voucherEnds` of `datadays.mdx` (the end day itself is still live) it:

- removes `voucherCategory`, `voucherEnds`, `voucherStarts`, `reviewBy` and `linkedExam` from the frontmatter (a page without `voucherCategory` is not on the voucher index, the landing page or the Voucher Review Monitor), replaces the description, adds "(Ended)" to the title (a search result shows only that) and sets `lastUpdated` to the day;
- puts a `:::caution` under the imports: "This offer has ended. Data Days voucher requests closed on <date>, and no new round is announced yet. ..." ;
- removes the buttons and cards that link the closed request forms (`CLOSED_HREFS`: `https://aka.ms/dd/cert100` and `https://aka.ms/dd/cert50`) and a `CardGrid` that this leaves empty.

The rest of the page stays as the record of the round. The sidebar entry leaves by itself: `docs-sidebar.ts` builds the Data Days entry only while `isVoucherListed("datadays")` (`src/utils/voucher-upcoming.mjs`) finds a `voucherCategory`. The route stays, so there is no redirect and no route baseline change. A page that has a `voucherCategory` but no `voucherEnds` (and no future `voucherStarts`) would never be paused: the script reports that as `pause_problem` and the run ends red with the stable `Data Days Watch Failed` issue. The Voucher Review Monitor still reports the page on the day after `voucherEnds` as an `ended` finding; that finding goes away on its own once the page is paused, because a page without `voucherCategory` is not reviewed.

## Starting a new round

1. Open the new pages in a browser (the schedule post, the Get Certified post, both request forms and their terms) and read the offer: exams, discounts, request deadline, the "take your exam by" dates, countries, how vouchers are sent.
2. Edit `datadays.mdx`: restore `voucherCategory` (`"100%"`, as the best offer), set `voucherEnds` to the last day to request (never an event date), set `lastUpdated`, remove the "This offer has ended" caution and the "(Ended)" of the title, put the two request buttons and the request cards back (the closed `aka.ms/dd/cert100` and `aka.ms/dd/cert50` links are the right ones if Microsoft reused them), and rewrite the offers table, the steps, the terms and the schedule. The sidebar entry and the voucher index card return by themselves. `voucherStarts` (and an `UPCOMING` badge) is for an announced round that has not begun.
3. Check `LINKS` against the links the page uses (the test says which one is missing). A new short link goes into `LINKS`; its first read is recorded silently.

## Failsafes

- **A failed read is never evidence** (above): nothing is recorded or reported for a link or a feed that cannot be read; counters only decide when the check itself is a problem.
- **Problems end the run red, after the commit.** `extraction_failed` (the short links or the feed unreadable for several days, or a corrupt tracker) and `pause_problem` fail the run and raise ONE `bug` issue with the stable title `Data Days Watch Failed` (a comment per further failed run, at most one a day; the next healthy run closes it).
- **Known limits:** the watch cannot see the terms, the exams or the dates of a round; a round announced without moving any short link is seen only through the feed, which reaches back about a month; a post edited after it was reported is not reported again.

## Env

`AKA_ORIGIN`, `FEED_URL` (`off` to skip), `TRACKER_FILE`, `PAGE_FILE`, `REPORT_FILE`, `ERROR_FILE`, `GITHUB_OUTPUT`, `FORCE_BASELINE`, `TODAY`, `FETCH_ATTEMPTS` (3), `RETRY_BASE_MS`, `FETCH_TIMEOUT_MS`, `FETCH_DELAY_MS`, `FEED_FAILURE_DAYS` (5), `LINK_FAILURE_DAYS` (3), `GONE_RUNS` (2), `OLD_POST_DAYS` (60). The watch writes the `GITHUB_OUTPUT` keys `changes_found`, `baseline_updated`, `extraction_failed` and `issue_title`; the pause writes `paused` and `pause_problem` (`PAGE_FILE`, `TODAY`, `ERROR_FILE`, `GITHUB_OUTPUT`). To try the watch without touching the tracker: `TRACKER_FILE=/tmp/data-days-watch.json REPORT_FILE=/tmp/report.md GITHUB_OUTPUT=/tmp/out node scripts/data-days-watch.mjs`. To see what the pause would do on a given day: copy the page and run `PAGE_FILE=<copy> TODAY=2026-12-11 node scripts/pause-data-days.mjs`.
