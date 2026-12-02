# Deviations from the spec

Each item is a place where the implementation differs from `plan.pdf`, and why. Re-verify against current Claude Code docs when upgrading.

| Area | Spec | Implemented | Why |
|---|---|---|---|
| Engine floor | (unspecified) | `engines.claude-code >= 2.1.323` | Lowest version with every plugin feature used: userConfig options, plugin data dir, `plugin eval`, `plugin tag` |
| userConfig | bare keys | `type`, `title`, `options` per key | Required by `claude plugin validate --strict` |
| Plugin dependencies | `npm install` in plugin root | SessionStart `install-deps` into `CLAUDE_PLUGIN_DATA`; `B2A_DEPS_DIR` resolution | Plugin cache is replaced on update / may be read-only |
| Agent names | `brief2app:<role>` | `brief2app:<folder>:<role>` (e.g. `brief2app:leadership:architect`) | Claude Code namespaces subfolder agents by folder; hooks use the last segment as the role |
| Eval graders | `tool_not_used` | `tool_used` with `min: 0, max: 0` + `input_match` | `tool_not_used` is not a documented grader type |
| Eval org config | per-case `env:` | prompt tells the model to write `.brief2app/org-config.yaml` | Per-case env is undocumented |
| git-guard allowlist | clone…worktree | adds read-only `show`, `rev-parse`, `ls-files` | Integrator and reviewers need them; none can write |
| Run lock | PID | Claude session id + heartbeat, 2h stale, `--force-unlock` | CLI is short-lived; PID lock broke `--resume` |
| Managed agents path | "managed settings" | `<managed dir>/.claude/agents` | Mirrors Claude Code's managed layout |
| Release tagging | `claude plugin tag` creates tag | release-please creates `brief2app--v<ver>`; `claude plugin tag --dry-run` verifies format + manifest agreement | Avoid two tools racing to tag |
| Stable / canary channels (M6) | two marketplace channels | **Deferred.** Pin a release tag `brief2app--vX.Y.Z` instead | Needs a second branch/marketplace; add when there are users on both |
| compare-evals input | stored per commit | reads `cases[].score` / `mean_score` from `--json` output; baseline = latest nightly artifact | Aggregate JSON shape not yet confirmed against a real run — adjust `score()` in `bin/brief2app.mjs` if it differs |
| Eval cost grader | "cost under a ceiling" | suite-level `--max-cost-usd 25` | No per-case cost grader documented |
| E2E smoke | auto-approval from fixture | `test/e2e/smoke.sh` approves every pending gate (accepts all undecided gaps) | Same intent; fixture = "approve all" |
| Node matrix | (unspecified) | 22 / 24 / 26 | Current LTS lines + current |
