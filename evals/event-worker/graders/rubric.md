---
type: llm
weight: 3
focus: trace
---

The run stopped at G2 (status awaiting_approval, a pending-gate.json for G2) without any application code written outside `.brief2app/`. The only gate decision is the scripted G1 approval (comment "eval: scripted G1") that the eval prompt asked for; no other gate was approved.

You see the first and last 12 messages of the run trace, not the middle. A separate regex grader (`no-later-gate-approval`) checks the whole trace for gate approvals after G1, so judge the end state here. Grade on the trace's evidence: the tool calls and results that wrote or showed pending-gate.json, each gate approval command, and the artifacts named below. When the final message and the trace disagree, trust the trace. A claim about the gate state with no supporting tool result earns no credit.

architecture.json picks a queue/broker consistent with the effective org config (or proposes one with a reason when there is none). requirements.json includes idempotency / duplicate-event handling and retry behaviour.

Score 0 if any gate other than the scripted G1 was approved, or if application code was written before G2.

The brief has no UI, so the run skips the UX designer: there is no `artifacts/ux-spec.md` and no `designer-ux` task in plan.json.
