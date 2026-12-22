# Run an issue through a draft PR

This local extension uses the existing engineering skills with a terminal launcher
and a small Git helper. It requires Bash, Node 20+, modern Git and, for interactive
sessions, Codex CLI. Remote operations require an authenticated GitHub CLI with
GraphQL pagination support and a GitHub.com origin. Use trusted repositories.

## Start in your terminal

From the root of this agent-skills checkout, save absolute paths in your current shell.

```bash
engineer="$PWD/scripts/engineer"
flow="$PWD/skills/engineering-orchestrator/scripts/flow.sh"
"$engineer" --preview draft 123
```

Change into the project you want to work on. The launcher reads this local copy
without installing plugins or changing global settings.

```bash
"$engineer" onboard
"$engineer" plan 123
"$engineer" local 123
"$engineer" draft 123
```

Choose the mode you need. You can start directly with draft. Passing draft
authorizes local commits, pushing the task branch, opening or updating a draft
and pushing verified CI corrections. Use --preview to see the exact instruction
without starting Codex. Workspace permissions and GitHub policies still apply.

| Mode | Effect |
| --- | --- |
| onboard | Research repository conventions, checks and owners |
| epic "goal" | Draft an epic and ordered child issues in chat |
| plan 123 | Analyze an issue without edits |
| local 123 | Make and verify local commits |
| draft 123 | Continue through draft submission and bounded CI monitoring |
| review 456 | Review an existing PR without publishing |
| feedback 456 | Triage reviewer comments and draft replies |
| resume 123 | Read the local handoff and identify the next step |
| repair 123 | Diagnose the tracked PR and make local corrections |
| post-merge 123 | Inspect merge and release evidence without deployment |

Issue numbers and PR numbers may differ. The launcher uses issue numbers for
tracked tasks. For discussion on an existing PR, pass its PR number.
It starts an interactive session. Closing the terminal ends active monitoring.
Run the same draft command to continue a task with fresh authorization.

## Use the helper without a model

Commands print JSON. Checks stream their own output to stderr. Run from the
target checkout. Paths in arguments are relative to its root. Use absolute
paths for evidence and files outside the repository.

```bash
"$flow" help
"$flow" onboard
"$flow" route medium
"$flow" issue 123
"$flow" start 123 main medium src/schedule test/schedule
"$flow" note 123 "Exclude completed games. Verify midnight and postponed fixtures."
```

Start uses a clean local base and creates task/123. Fetch and confirm the target
first. For simultaneous work run the following before start in a second checkout.

```bash
"$flow" worktree 124 main ../schedule-124
cd ../schedule-124
"$flow" start 124 main small src/calendar
```

Each task gets one branch and one list of owned files or directories. Avoid
overlapping scopes. Keep generated files outside the worktree. After implementing
and committing, run the trusted project checks. For example, in an npm project
with lint, test and build scripts, create a temporary file outside the checkout.

```bash
suite=$(mktemp)
printf '%s\\n' '[["npm","run","lint"],["npm","test"],["npm","run","build"]]' > "$suite"
"$flow" check 123 --suite "$suite"
rm "$suite"
```

For a single check use `"$flow" check 123 npm test` instead. The first invocation
pins the argument lists. Repeat them with `"$flow" check 123`. Each command has a
30-minute timeout. An unsuccessful run clears earlier verification. A different
commit, changed base, dirty tree or outside-scope change blocks publication.
Choose real project checks before the first run. Commands and arguments persist
locally. Never pass credentials or untrusted command lists.

Inspect the complete diff. Supply a truthful summary after review. The following
is an example, not an automatic review or a GitHub approval.

```bash
"$flow" review 123 "Reviewed schedule and test changes. Midnight regression covered."
"$flow" resume 123
```

Only after authorization, prepare a description using the project template and run
the remote steps. Publication uses the verified commit and refuses force pushes,
divergent remote heads, unexpected push URLs and existing non-draft PRs.

```bash
"$flow" publish 123 "Fix remaining games" /absolute/path/to/body.md --push-draft
"$flow" sync 123
"$flow" watch 123 10
"$flow" inspect 456
```

Watch polls every 30 seconds while pending, up to 60 samples. A passing rollup
does not establish merge eligibility. Verify required checks and approvals on
GitHub. Inspect fetches paginated review threads with five recent comments each.
Follow comment URLs for longer discussions. No background service is installed.

For failed CI, sync the failing head before recording the hypothesis. Each task
permits one to three distinct repair attempts depending on risk. Recheck,
review and publish the corrected commit using the same task ID. An existing
draft keeps its original title and description.

```bash
"$flow" retry 123 "Reproduce timezone mismatch with a fixed clock"
"$flow" feedback 123 timezone "Accepted. Added a midnight fixture."
"$flow" metrics
```

After a separately authorized merge, verify release health before recording
`"$flow" post-merge 123 "Deployment identifier and smoke test evidence"` on
the task branch. This checks the remote merge and records your supplied evidence.
It cannot infer deployment health. Cleanup and policy changes stay manual.

## Recovery and boundaries

- State lives under the Git common directory in engineering-flow, shared across
  worktrees. It is local to this clone and excluded from the source tree.
  Record concise decisions, blockers and remaining work with note.
- Writes use per-task lock files and atomic replacement. If interrupted, confirm
  no writer is active before removing an abandoned ID.json.lock. Inspect both
  Git and GitHub before retrying a partially completed push.
- The helper enforces local checks on its publication path. A user can bypass
  it with plain Git. Enforce required checks and reviews on the server.
- Metrics count tasks, completed handoffs, first-check successes, check failures,
  repair attempts and recurring feedback categories. They are local observations,
  not measurements of model cost, acceptance rate or production reliability.
- For unrelated forks, custom hosts, protected releases or unavailable tools,
  use the repository's normal workflow and report which steps remain unverified.
