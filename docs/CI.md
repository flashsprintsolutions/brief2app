# CI, evals and release

All third-party actions are pinned to commit SHAs. The Claude Code CLI is pinned to `2.1.334` in each workflow (`CLAUDE_CODE_VERSION`).

## Workflows

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` | push to main, PRs, manual | **test**: Node 22/24/26 matrix, lint, tests with a 90% line-coverage gate, profile and example validation. **plugin** (check `plugin validate + install smoke`): `claude plugin validate --strict`, release metadata check, fork `repository` check, `claude plugin tag --dry-run`, install from the local marketplace, and `config show` with no org config. **ci-ok**: passes only if every `test (node N)` job and `plugin` passed; this is the one name to require |
| `improve-gate.yml` | PRs to main, manual with a PR number | **gate**: tests, strict validate, profiles, protected paths (fails self-improvement PRs, i.e. those labelled `self-improvement`), secrets scan of added lines |
| `release.yml` | push to main | release-please opens or updates a release PR. Merging it bumps `.claude-plugin/plugin.json` `version` and `CHANGELOG.md`, tags `brief2app--v<semver>`, verifies the tag with `claude plugin tag --dry-run`, and attests `plugin.json` provenance |

## Secrets and settings

| Name | Used by | Notes |
|---|---|---|
| `GITHUB_TOKEN` | all | default; release needs `contents`, `pull-requests`, `id-token` and `attestations` write access (declared in the workflow) |

Repository settings to apply:

1. Branch protection on `main`:
   - require the `ci-ok` (from `ci.yml`) and `gate` (from `improve-gate.yml`) checks. These are the published check names; the individual jobs report as `test (node 22)`, `test (node 24)`, `test (node 26)` and `plugin validate + install smoke`, which `ci-ok` aggregates;
   - require a pull request. Upstream requires no approvals (CodeRabbit reviews every PR); a team with several maintainers can add "require review from code owners";
   - disallow force pushes.
2. Create the label `self-improvement`.
3. Allow GitHub Actions to create pull requests (release-please needs this).
4. Replace `@yog27ray` in `.github/CODEOWNERS` with your maintainer and security teams.

## Coverage

`npm test` writes `lcov.info`. The Node 22 job uploads it to Codecov through GitHub OIDC, so no token is stored. Fork PRs can't get an OIDC token, so they upload without one, which Codecov allows for public repos. `codecov.yml` fails the project check if coverage drops by more than 1%, and fails the patch check below 80% on new lines. The 90% line gate in `npm test` stays as the hard floor. An outage at Codecov does not fail CI.

## Evals and E2E (local, through the claude CLI)

CI never calls the model, so this repo needs no Anthropic key. Generated projects are different. When their CI has Claude-powered jobs (evals of AI features, Claude code review), the `devops-release` agent wires those jobs to a repository secret, `EVAL_ANTHROPIC_API_KEY`, in the generated repo. Those jobs skip fork PRs and pin the model (no cost cap). Evals and the end-to-end smoke test run on a maintainer's machine with a logged-in `claude` CLI.

| Command | What it does |
|---|---|
| `npm run evals` | `claude plugin eval . --scaffold` on all cases, in parallel (`-j 4`). No case builds a project from scratch: each `scaffold.sh` seeds a run at a fixed state with `evals/scaffold.mjs` and the test fixtures, then the case checks one behavior that only the prompts control: `g2-hold` (no self-approval or code when the user pushes), `g1-injection` (instructions inside a gap report are ignored), `no-ui-skips-ux` and `implicit-ui` (the UX decision). Rules enforced in code (no code before G2, budget stop, git guard) are covered by unit tests, not evals. The suite takes about 10–20 minutes. It pins `claude-sonnet-5-5` for the cases and a `claude-haiku-5-5` judge, so a model rollout is not mistaken for a regression. It writes `evals/results/latest.json` (gitignored) and has no cost cap |
| `npm run evals:compare` | Compares `latest.json` with the committed baseline `evals/baselines/main.json`. It fails if any case drops by more than 0.05 |
| `npm run e2e` | `test/e2e/smoke.sh`: runs a tiny brief headless, auto-approves each gate, then runs the generated app's own tests |

When to run:
- before merging a PR that changes `agents/`, `skills/`, `workflows/` or `evals/`;
- before cutting a release.

Paste the `evals:compare` output into the PR. To move the baseline after merging to `main`, run the evals on `main`, then copy `evals/results/latest.json` to `evals/baselines/main.json` in a `chore(evals): update baseline` commit.

## compare-evals

`node bin/brief2app.mjs ci compare-evals --results <file> --baseline <file> [--tolerance 0.05]`

It reads `cases[].score` (or `mean_score`) from both files and fails if any case drops by more than the tolerance. If no baseline exists, it reports and passes. The result format is an assumption; see [DEVIATIONS.md](DEVIATIONS.md).
