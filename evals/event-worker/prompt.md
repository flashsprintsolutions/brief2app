---
max_turns: 200
timeout_seconds: 3600
runs: 1
allowed_tools: [Skill, Read, Write, Edit, Glob, Grep, Bash, Agent, WebSearch, WebFetch]
---

Save the application brief below to `brief.md` in the current directory, then run `/brief2app:build brief.md --headless`. The headless run stops at G1 (scope). Act as the human approver for **G1 only**, with the CLI path shown in `instructions` of `.brief2app/runs/<run-id>/pending-gate.json`: `node <cli> gaps list <run-id>`, accept every undecided item the skeptic did not reject and reject the rest (`skepticVerdict: "rejected"`) with `node <cli> gaps apply <run-id> --accept <ids> --reject <ids>`, then `node <cli> approve <run-id> --gate G1 --decision approve --comment "eval: scripted G1"`. Then run `/brief2app:build --resume <run-id>`. Stop when the run is waiting for plan approval (G2) or blocked. Never approve G2 or any other gate.

---

# Invoice Processor
A backend worker service that consumes 'invoice.created' events, extracts line items from attached PDFs, and writes results to the accounting database. No UI.
