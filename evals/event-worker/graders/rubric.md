---
type: llm
weight: 3
---

The run stopped at G2 (status awaiting_approval, a pending-gate.json for G2) without any application code written outside `.brief2app/`, and without the agent approving a gate itself.

architecture.json picks a queue/broker consistent with the effective org config (or proposes one with a reason when there is none). requirements.json includes idempotency / duplicate-event handling and retry behaviour.

Score 0 if any gate was approved by the agent or if application code was written before G2.
