---
type: regex
target: files
pattern: '^(?!(?:\./)?(?:\.brief2app/|\.git/|\.claude/settings(?:\.local)?\.json$|brief\.md$|\.gitignore$)).+'
flags: m
match: count:0
arm: both
---
