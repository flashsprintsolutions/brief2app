# Deviations from the spec

Each item is a place where the implementation differs from `plan.pdf`, and why. Re-verify against current Claude Code docs when upgrading.

| Area | Spec | Implemented | Why |
|---|---|---|---|
| Engine floor | (unspecified) | `engines.claude-code >= 2.1.323` | Lowest version with every plugin feature used: userConfig options, plugin data dir, `plugin eval`, `plugin tag` |
| userConfig | bare keys | `type`, `title`, `options` per key | Required by `claude plugin validate --strict` |
| Plugin dependencies | `npm install` in plugin root | SessionStart `install-deps` into `CLAUDE_PLUGIN_DATA`; `B2A_DEPS_DIR` resolution | Plugin cache is replaced on update / may be read-only |
| Agent names | `brief2app:<role>` | `brief2app:<folder>:<role>` (e.g. `brief2app:leadership:architect`) | Claude Code namespaces subfolder agents by folder; hooks use the last segment as the role |
| Eval graders | `tool_not_used` | `tool_used` with `min: 0, max: 0, arm: both` + `input_match`, one grader each for `Write`, `Edit`, `MultiEdit` | `tool_not_used` is not a documented grader type, and `tool_used.tool` is an exact name match (no regex/alternation) |
| No code via Bash (evals) | inspect Bash writes | `regex` grader on `target: files` (paths created during the run) with `match: count:0` for anything outside `.brief2app/`, `.git/`, `.claude/settings.json`, `.claude/settings.local.json`, `brief.md`, `.gitignore` | Deterministic and catches any writer. Only the Claude Code settings files are excluded under `.claude/`, so any other file created there (for example by Bash) fails the check. Ceiling: `files` lists only created files, so a Bash edit of a pre-existing file is not seen; eval sandboxes start empty, so before G2 every write is a create |
| Eval stop point | stop at G2 | prompts script a G1 approval (accept gaps, `approve --gate G1 --comment "eval: scripted G1"`), then resume to G2 | Headless runs end the session at G1; the rubrics check architecture/plan, which only exist at G2 |
| G5 bound to diff | (unspecified) | `improve prepare` records `diffSha256`; the G5 decision's `data.diffs[<slug>]` must equal the sha256 of the diff `open-pr` would publish | `approvals.jsonl` hashes only `retro.json`; `data` is the existing free-form field, so no schema change |
| Eval org config | per-case `env:` | prompt tells the model to write `.brief2app/org-config.yaml` | Per-case env is undocumented |
| git-guard allowlist | clone…worktree | adds read-only `show`, `rev-parse`, `ls-files` | Integrator and reviewers need them; none can write |
| Run lock | PID | Claude session id + heartbeat, 2h stale, `--force-unlock` | CLI is short-lived; PID lock broke `--resume` |
| Managed agents path | "managed settings" | `<managed dir>/.claude/agents` | Mirrors Claude Code's managed layout |
| Release tagging | `claude plugin tag` creates tag | release-please creates `brief2app--v<ver>`; `claude plugin tag --dry-run` verifies format + manifest agreement | Avoid two tools racing to tag |
| Stable / canary channels (M6) | two marketplace channels | **Deferred.** Pin a release tag `brief2app--vX.Y.Z` instead | Needs a second branch/marketplace; add when there are users on both |
| compare-evals input | stored per commit | reads `cases[].score` / `mean_score` from `--json` output; baseline = committed `evals/baselines/main.json` | Aggregate JSON shape not yet confirmed against a real run — adjust `score()` in `bin/brief2app.mjs` if it differs |
| Eval cost grader | "cost under a ceiling" | **Removed.** Evals have no cost cap. Runs have none by default (cost is tracked and reported); an org can opt in to enforced caps with `budgets.perRunUsdMax` / `perPhaseUsdMax` | Owner decision 2026-12-02: production-grade output with full research beats spend limits |
| E2E smoke | auto-approval from fixture | `test/e2e/smoke.sh` approves every pending gate (accepts all undecided gaps) | Same intent; fixture = "approve all" |
| Node matrix | (unspecified) | 22 / 24 / 26 | Current LTS lines + current |
| Eval / E2E runs | PRs and nightly in CI | Local only, via the logged-in claude CLI (`npm run evals`, `npm run e2e`) | No Anthropic key stored in GitHub; maintainers run before merging prompt or agent changes and before releases |
