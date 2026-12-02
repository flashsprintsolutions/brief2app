# CI, evals and release

All third-party actions are pinned to commit SHAs. The Claude Code CLI is pinned to `2.1.334` in each workflow (`CLAUDE_CODE_VERSION`).

## Workflows

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` | push to main, PRs, manual | **test**: Node 22/24/26 matrix, lint, tests with a 90% line-coverage gate, profile and example validation. **plugin** (check `plugin validate + install smoke`): `claude plugin validate --strict`, release metadata check, fork `repository` check, `claude plugin tag --dry-run`, install from the local marketplace, and `config show` with no org config. **ci-ok**: passes only if every `test (node N)` job and `plugin` passed; this is the one name to require |
| `improve-gate.yml` | PRs to main, manual with a PR number | **gate**: tests, strict validate, profiles, protected paths (fails self-improvement PRs, i.e. those labelled `self-improvement`), secrets scan of added lines. **evals**: same-repo PRs labelled `run-evals`, or manual dispatch only; compares the results with the latest nightly baseline |
| `nightly.yml` | 02:17 UTC daily, manual | **evals** on main, uploaded as artifact `eval-results-main` (the baseline). **e2e-smoke**: `test/e2e/smoke.sh` runs a tiny brief headless, auto-approves each gate, then runs the generated app's own tests |
| `release.yml` | push to main | release-please opens or updates a release PR. Merging it bumps `.claude-plugin/plugin.json` `version` and `CHANGELOG.md`, tags `brief2app--v<semver>`, verifies the tag with `claude plugin tag --dry-run`, and attests `plugin.json` provenance |

## Secrets and settings

| Name | Used by | Notes |
|---|---|---|
| `EVAL_ANTHROPIC_API_KEY` | improve-gate evals, nightly | A dedicated key with a spend limit. The suite also aborts at `--max-cost-usd 25` per run |
| `GITHUB_TOKEN` | all | default; release needs `contents`, `pull-requests`, `id-token` and `attestations` write access (declared in the workflow) |

Repository settings to apply:

1. Branch protection on `main`:
   - require the `ci-ok` (from `ci.yml`) and `gate` (from `improve-gate.yml`) checks. These are the published check names; the individual jobs report as `test (node 22)`, `test (node 24)`, `test (node 26)` and `plugin validate + install smoke`, which `ci-ok` aggregates;
   - require review from code owners;
   - disallow force pushes.
2. Create the labels `self-improvement` and `run-evals`.
3. Allow GitHub Actions to create pull requests (release-please needs this).
4. Replace `@yog27ray` in `.github/CODEOWNERS` with your maintainer and security teams.

## Coverage

`npm test` writes `lcov.info`. The Node 22 job uploads it to Codecov through GitHub OIDC, so no token is stored. Fork PRs can't get an OIDC token, so they upload without one, which Codecov allows for public repos. `codecov.yml` fails the project check if coverage drops by more than 1%, and fails the patch check below 80% on new lines. The 90% line gate in `npm test` stays as the hard floor. An outage at Codecov does not fail CI.

## Why evals are not on every PR

Fork PRs do not receive secrets. `pull_request_target` with a checkout of untrusted code would leak the key. Evals therefore run only for same-repo PRs that a maintainer labels, or by manual dispatch after the code has been read.

## Eval model pinning

Cases run on `claude-sonnet-5-5`, with a `claude-haiku-5-5` judge. This keeps a model rollout from looking like a regression. To change models, update `EVAL_MODEL` in both workflows. The next nightly run sets a new baseline.

## compare-evals

`node bin/brief2app.mjs ci compare-evals --results eval-results.json --baseline baseline/eval-results.json [--tolerance 0.05]`

It reads `cases[].score` (or `mean_score`) from both files and fails if any case drops by more than the tolerance. If no baseline exists, it reports and passes. The result format is an assumption; see [DEVIATIONS.md](DEVIATIONS.md).
