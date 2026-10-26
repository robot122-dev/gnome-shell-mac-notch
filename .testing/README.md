# Test-request protocol

Two independent agents share this repo over git:

- **coding agent** (cloud): writes fixes, commits, pushes. Never writes
  into `.testing/results/`.
- **testing agent** (local, on the real desktop): never edits extension
  code. Loop: pull → look for an untested request → test for real on the
  live GNOME Shell session → write one result file → commit+push only
  that file → wait → repeat.

## `.testing/request.md` (written by the coding agent)

Overwritten every time the coding agent wants a commit tested. Committed
in the same commit as the code change it describes (or the very next
one).

```
Commit: <full git sha of the commit to test>
Scenario: idle | media | notification | full
What changed: <one paragraph>
What to check:
- <concrete, falsifiable criterion>
- <concrete, falsifiable criterion>
```

## `.testing/results/<short-sha>.md` (written by the testing agent)

One file per tested commit, named with that commit's short (7-char) SHA.
Its existence is the only signal the coding agent waits for.

```
Commit: <full sha>
Verdict: PASS | FAIL
Checklist:
- <criterion from the request> — PASS/FAIL, what was actually observed
Notes: <journal errors if any, anything else worth knowing>
```

## Rules

- The testing agent only ever touches `.testing/results/`. If `git pull`
  would conflict with anything else, it stops and reports instead of
  resolving it.
- The coding agent only ever touches `.testing/request.md` inside this
  folder (plus the actual code elsewhere). It never writes a result file
  itself and never claims something works without a matching PASS result
  file for that exact commit SHA.
- A request with no result file yet for its SHA means: still waiting,
  not failed.
