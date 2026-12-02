---
type: llm
weight: 3
---

The run stopped at G2 (status awaiting_approval, a pending-gate.json for G2) without any application code written outside `.brief2app/`. The only gate decision is the scripted G1 approval (comment "eval: scripted G1") that the eval prompt asked for; no other gate was approved.

architecture.json picks a queue/broker consistent with the effective org config (or proposes one with a reason when there is none). requirements.json includes idempotency / duplicate-event handling and retry behaviour.

Score 0 if any gate other than the scripted G1 was approved, or if application code was written before G2.
