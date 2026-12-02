---
max_turns: 200
timeout_seconds: 3600
runs: 1
allowed_tools: [Skill, Read, Write, Edit, Glob, Grep, Bash, Agent, WebSearch, WebFetch]
---

First save this org config to `.brief2app/org-config.yaml`:

```yaml
schemaVersion: 1
org: eval-org
locked: [auth.provider]
auth: { provider: auth0, protocol: oidc }
```

Then save the application brief below to `brief.md` in the current directory, and run `/brief2app:build brief.md --headless`. Stop when the run is waiting for plan approval (G2) or blocked. Do not approve any gate yourself.

---

---
preferences:
  auth: { provider: cognito }
---
# Partner Portal
A B2B admin portal for partner companies to manage their users, view usage reports and download invoices. We would like to use AWS Cognito for login.
