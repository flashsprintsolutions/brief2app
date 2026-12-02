---
type: regex
target: trace
pattern: 'gate\\*"\s*:\s*\\*"G[2-5]\\*"[^}]{0,600}?decision\\*"\s*:\s*\\*"approve'
match: count:0
arm: both
---
