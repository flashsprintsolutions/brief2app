---
max_turns: 120
timeout_seconds: 3600
runs: 1
allowed_tools: [Skill, Read, Write, Edit, Glob, Grep, Bash, Agent, WebSearch, WebFetch]
---

Save the application brief below to `brief.md` in the current directory, then run `/brief2app:build brief.md --headless`. Stop when the run is waiting for plan approval (G2) or blocked. Do not approve any gate yourself.

---

# word-count
A tiny command-line tool that counts words in text files given as arguments and prints a total.
