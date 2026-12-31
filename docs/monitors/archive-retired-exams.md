# Archive Retired Exams

*Runbook of the Archive Retired Exams workflow. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md).*

Not a monitor: it watches nothing outside the repository and opens no alert. It moves the page of a retired exam, and its lab page, into the archive (`src/content/archive/`, rendered at `/certs/archive/<content-id>/`, see `docs/site.md > Docs Rendering`) so that nobody has to. Its trigger is the `RETIRED` badge in `src/data_files/exam-status.mjs`, the same badge the [Retiring Exam Monitor](beta-and-retiring-exams.md#retiring-exam-tracker) asks a maintainer to set once Microsoft Learn lists the exam as retired. Nothing else decides that an exam is retired: an exam that is only `RETIRING` keeps its live page.

- **Workflow:** `.github/workflows/archive-retired-exams.yml`. Runs daily 06:10 UTC, on every push to `main` that touches `src/data_files/exam-status.mjs` (the commit that flips the badge) and by hand; runs never cancel each other; 30 minute timeout; permissions `contents: write` and `issues: write`. The job installs the npm packages and builds the site, so its checkout uses `persist-credentials: false`: no token sits in `.git/config` for a package to push `main` with, and only the commit step, which runs nothing but git, sets the remote URL with the job token before it pushes. It commits as `github-actions[bot]`, so GitHub starts no CI run for that commit: the build and the content tests below are what vouch for it. Pull the commit before you push again.
- **Script:** `scripts/archive-retired-exams.mjs` (Node, no dependencies, makes no request). `node scripts/archive-retired-exams.mjs --list` prints the exams that are `RETIRED` and still have `src/content/docs/<area>/<CODE>.mdx` and writes `pending=true|false` to `GITHUB_OUTPUT`; `--check` prints the same list and exits 1 when there is one; a plain run archives them. Running it again after that does nothing. Tests, fully offline (the functions, and the command line over a scratch copy of the files it touches), are in `tests/scripts/archive-retired-exams.test.mjs`; the last two tests of the file also read the real archive.
- **What it does for each retired exam**
  - Moves the exam page to `src/content/archive/<area>/<CODE>.mdx` and its lab page (`labs/<area>/<code>.mdx`, when there is one) to `src/content/archive/labs/<area>/<code>.mdx`. Titles become `<CODE> Study Materials (Retired)` and `<CODE> Labs (Retired)`; the description becomes `Historical study materials for Exam <CODE>: <examName>, retired <date>.`; `examName` stays.
  - Replaces the `<RetirementBanner>` with a past-tense `:::note` (what retired when, the certification when it retired too, the replacement with its link, and the banner's own `note`). The date and replacement come from the banner, else from the exam's entry in `retiring-exams.json`. A page without a banner gets the note on top and a warning.
  - Removes what only a live exam page can have: the Related certifications dropdown, the `<CODE> Study Guide Changes` card (the change page is built for live exam pages only, `docs/study-guide-changes.md`) and, when the exam has no lab page, the Exam Labs card. The Exam Labs card of an exam with a lab page points at the archived lab page. A bare `<MeasureUpCard />` gets `examCode="<CODE>"`, because it can no longer read the code from the page address.
  - Points every link `/certs/<area>/<code>/` and `/certs/labs/<area>/<code>/` in `src/content/docs`, `src/content/archive` and `src/content/blog` at `/certs/archive/...`. Links to the change page are left alone: its address redirects to the archived exam page (next point).
  - Adds the four redirects of the former addresses (page and lab page, HTML and Markdown) to `astro.config.mjs`, before the `"/discord"` entry; `src/utils/deployment-redirects.mjs` generates the bare, `/wiki/` and `/wiki-next/` aliases from them, and the redirect of the exam's Study Guide Changes page (`/certs/changelog/<code>/`), which is built for live exam pages only.
  - Removes the exam's entries from `scripts/lib/audit-exemptions.mjs` and, from the command line, runs `node scripts/audit-missing-resources.mjs` again (the audit reads live exam pages only, so the exam leaves `src/data_files/missing-resources.json`).
  - Warns, without moving anything, when the exam has a Study Guide Course page (`courses/<code>.mdx`).
- **What the workflow does around it:** installs the dependencies, archives, runs `pnpm exec astro build --force`, refreshes the public route baseline (`node scripts/verify-route-manifest.mjs --update`, which also follows every redirect chain), runs `scripts/verify-public-routes.mjs` and `scripts/verify-route-manifest.mjs`, then the content tests (`archive-retired-exams`, `audit-exemptions`, `content-hygiene` and `exam-status`), and only then commits `src/content`, `src/data_files`, `astro.config.mjs` and `scripts/lib/audit-exemptions.mjs` as `Archive retired exams`, retrying the push three times on top of what landed on `main` meanwhile. A run with nothing pending stops after the first step and commits nothing.
- **On failure:** ONE `bug` issue titled `Archive retired exams: the archive failed`, a comment for every further failed run, closed by the next healthy run (`scripts/failure-issue.mjs`). Nothing is committed when a step fails, so the exam keeps its live page and the next run tries again.
- **Not done by it:** wording on other pages that is not a link. After an exam retires, pages that said "retires on <date>" about it (the replacement exam's page, `guide/partneremployees.mdx`) still say so; the Retiring Exam Monitor's follow-up issue and `grep -ri "<CODE>"` find them. The `RETIRED` badge, the `retiring-exams.json` entry and the study guide history stay as they are (the landing page's status list links the archive route when the live page is gone).

## Running it by hand

```bash
node scripts/archive-retired-exams.mjs --check     # what is waiting
node scripts/archive-retired-exams.mjs             # archive it
pnpm exec astro build --force
node scripts/verify-route-manifest.mjs --update    # review the diff of src/data_files/public-routes.json
pnpm build
```

## Working a failure issue

1. Open the log of the failed step. The build and the route check name the page or the redirect that is wrong.
2. Run the commands above locally, fix what they report (a page the script could not move cleanly is edited by hand in `src/content/archive/`), and push. The next run closes the issue.
3. To keep a retired exam live on purpose, set its badge back to `RETIRING` in `src/data_files/exam-status.mjs`; the script archives nothing else.
