# Agent Skills

**Take a GitHub issue to a verified draft pull request with Codex.** Plan the change, keep edits within scope, run the project's checks and pick up where you left off after a restart.

This fork adds a terminal launcher and a resumable workflow to [Addy Osmani’s Agent Skills](https://github.com/addyosmani/agent-skills). You can also use the 27 skills individually.

[Install](#quick-start) · [Compare versions](#what-this-fork-adds) · [Commands](#terminal-commands) · [Issue to PR](#from-issue-to-draft-pr) · [Architecture](#architecture-and-agent-coordination) · [27 skills](#all-27-skills)

[Resume work](#persistent-task-management) · [CI recovery](#ci-monitoring-and-recovery) · [Safeguards](#workflow-verification-safeguards) · [Metrics](#engineering-metrics) · [Test results](#testing-and-evaluation) · [Roadmap](#limitations-and-roadmap)

## Quick start

Use Bash or Zsh, Git, Node.js 20+ and an authenticated Codex CLI. For GitHub commands, install [GitHub CLI](https://cli.github.com/) with GraphQL pagination support and sign in to GitHub.com.

Clone this fork once. Run these commands in the same shell. If you already have the checkout, start with `cd`.

```bash
git clone https://github.com/dannyglin/agent-skills.git
cd agent-skills
engineer="$PWD/scripts/engineer"
flow="$PWD/skills/engineering-orchestrator/scripts/flow.sh"
"$engineer" --preview draft 123
```

The preview prints the instructions Codex would receive. It runs without starting Codex, changing files or contacting GitHub. The two variables hold absolute paths for this shell session.

**Switch to the project you want to work on.** Replace the path below with a trusted Git checkout whose `origin` points to GitHub.com.

```bash
cd /path/to/your-project
git remote get-url origin
gh auth status --hostname github.com
"$engineer" onboard
```

Start with `onboard` for a read-only tour of the repository. To see what the helper detects without launching Codex, run `"$flow" onboard`. The launcher reads the cloned files directly. No global plugin installation is required.

## What this fork adds

| Area | Upstream v0.6.20 | This fork |
| --- | --- | --- |
| Skills | 26 reusable engineering skills | Adds [engineering-orchestrator](skills/engineering-orchestrator/SKILL.md) as skill 27 |
| Getting started | Choose skills or use host-specific commands | Start a Codex session with a task, issue or PR number |
| Continuity | Context and planning guidance | Save task scope, decisions, check results and next steps across sessions |
| Verification | Testing and review procedures | Pin check commands and bind passing evidence to the commit and base |
| GitHub | Git and CI guidance | Publish a draft, inspect threads, monitor checks and track repair attempts |

[See all changes since upstream v0.6.20](https://github.com/dannyglin/agent-skills/compare/6d9652ef3c1d10676d2bd61284e66c86cd3c6b41...main) · [View just the original workflow commit](https://github.com/dannyglin/agent-skills/commit/a6d878c44a967208981cf8d84c8923bd66df7290)

## Terminal commands

Run these from the target project. Replace `123` with your issue number and `456` with the PR number GitHub assigns. Add `--preview` before any mode to inspect the prompt first.

| Command | What Codex does | Access requested |
| --- | --- | --- |
| `"$engineer" onboard` | Identify conventions, owners, tests and CI | Read-only |
| `"$engineer" epic "Add weekly schedules"` | Draft an epic and ordered child issues in chat | Read-only |
| `"$engineer" plan 123` | Read the issue and propose an implementation plan | Read-only |
| `"$engineer" local 123` | Implement, commit, test and review locally | Local writes |
| `"$engineer" draft 123` | Push the task branch, open or update a draft and monitor CI | Local writes and remote publication |
| `"$engineer" review 456` | Review a PR and return findings | Read-only |
| `"$engineer" feedback 456` | Triage comments and draft replies in chat | Read-only |
| `"$engineer" resume 123` | Report saved progress, stale evidence and next steps | Read-only |
| `"$engineer" repair 123` | Investigate CI failures and commit corrections locally | Local writes |
| `"$engineer" post-merge 123` | Inspect the tracked PR and available deployment evidence | Read-only |

**Running `draft` authorizes publication**, including verified CI corrections to the same branch. The launcher instructs Codex to stop before marking the PR ready, approving, merging, posting comments or deploying. Use `local` if you want to inspect commits before anything is pushed.

## From issue to draft PR

Suppose issue **#123** says the waiver page counts completed games. The acceptance test is simple. A player with four games this week and two completed games should show two remaining.

1. **Plan.** Run `"$engineer" plan 123` to inspect the issue, related code and existing tests. Confirm how in-progress and postponed games should count.
2. **Build locally.** Run `"$engineer" local 123`. The workflow creates a task branch, records scope, reproduces the bug, implements the fix and checks the committed change. Review the diff against the project's base branch.
3. **Publish.** Run `"$engineer" draft 123` when you're ready to push. The workflow rechecks the handoff, uses the project PR template and returns the draft URL. You can also start directly with this mode.
4. **Handle feedback.** If GitHub assigns PR **#456**, run `"$engineer" feedback 456`. For a failed check, use `"$engineer" repair 123` to keep corrections local. Run `draft 123` again to publish verified corrections.
5. **Verify the outcome.** After the team merges the PR, run `"$engineer" post-merge 123`. Check the deployment and smoke-test the original example before closing the handoff.

## Architecture and agent coordination

```mermaid
flowchart TD
    A["Terminal launcher"] --> B["Codex reads the workflow"]
    B --> C["Select skills and review scope"]
    B <--> D["Local Git task state"]
    C --> E["Implement and commit"]
    E --> F{"Checks and review current?"}
    F -->|No| E
    F -->|Yes| G{"Draft authorized?"}
    G -->|No| H["Local handoff"]
    G -->|Yes| I["Push draft and inspect CI"]
    I -->|Repair within budget| E
    I -->|Pass or blocker| J["Report evidence for human review"]
```

The [launcher](scripts/engineer) starts the session. The [workflow instructions](skills/engineering-orchestrator/SKILL.md) guide the host agent. The [Git helper](skills/engineering-orchestrator/lib/flow.js) checks local state and the [GitHub adapter](skills/engineering-orchestrator/lib/github.js) reads PRs and publishes drafts.

Run `"$flow" route medium` to see the suggested skills and budgets. Tasks range from `trivial` to `critical`. The host can assign independent reviews when delegation is available and authorized. It consolidates findings and resolves disagreements against the code. Parallel writers should use separate worktrees and disjoint file scopes. The helper creates worktrees on request and leaves agent scheduling to the host.

## Persistent task management

Each task has an ID, a branch, a base branch and a list of files or directories it owns. The helper saves notes, check results, review evidence and PR details in Git’s common directory under `engineering-flow/`. Worktrees share those records. A fresh clone starts with an empty history.

For an existing task, save a handoff from its branch before ending your session. Keep secrets out of notes and command arguments.

```bash
"$flow" note 123 "Midnight regression passes. Check postponed games next."
```

In a new shell, restore the [two launcher paths](#quick-start) and return to the target project. Choose the view you need.

| Command | What you get |
| --- | --- |
| `"$flow" resume 123` | JSON with the saved scope, events, current commit and suggested next action |
| `"$engineer" resume 123` | A read-only Codex summary of progress and blockers |
| `"$engineer" local 123` | A session that can continue making local commits |
| `"$engineer" draft 123` | A session authorized to push verified updates to the draft |

If the saved branch differs from your current branch, check `git status` before switching. Preserve unrelated work. The [operator guide](skills/engineering-orchestrator/guide.md) covers isolated worktrees and interrupted writes.

## CI monitoring and recovery

On the task branch, run `"$flow" sync 123` for a single snapshot or `"$flow" watch 123 10` for up to ten samples. While the result is pending, the helper waits 30 seconds between samples. It accepts up to 60 samples per invocation.

```mermaid
flowchart TD
    A["Read GitHub checks"] --> B{"Remote head matches local commit?"}
    B -->|No| C["Inspect competing changes"]
    B -->|Yes| D{"CI result"}
    D -->|Pending| E["Wait within the polling limit"]
    D -->|Failed| F{"New diagnosis and budget left?"}
    F -->|No| G["Report blocker and evidence"]
    F -->|Yes| H["Repair locally and rerun checks"]
    H --> I["Review and push if authorized"]
    I --> A
    D -->|Passed| J["Check approvals and open threads"]
```

If CI fails on issue **#123** and the draft is **PR #456**, follow these steps.

1. Run `"$flow" inspect 456` and inspect the failed job logs. Compare the failure with the base branch. Missing checks remain pending.
2. Run `"$engineer" repair 123` to investigate and commit a correction locally. The workflow records a new diagnosis before each attempt. Each task allows one to three attempts depending on complexity.
3. Inspect the correction. Run `"$engineer" draft 123` to authorize updating the same draft. If the failure persists after the budget runs out, report the failed job, attempted repairs and remaining blocker.
4. Use `"$engineer" feedback 456` to draft responses. The helper retrieves the five latest comments per review thread. Follow the comment links for longer discussions.

## Workflow verification safeguards

| Before the next step | What the helper checks | How to recover |
| --- | --- | --- |
| Run checks | The task branch is clean and the committed diff stays in scope. | Inspect unexpected files and separate unrelated changes. |
| Repeat verification | The original program and arguments remain pinned. | Run `"$flow" check 123` to repeat the saved suite. |
| Record a review | Passing evidence matches the current commit and local base. | After either changes, rerun checks and review the new diff. |
| Publish a draft | The destination, remote base and task branch match expectations. Any existing PR must still be a draft. | Inspect remote changes and reconcile them before retrying. Avoid force pushes. |
| Close the handoff | GitHub reports a merge commit and the operator supplies deployment evidence. | Verify the release and smoke-test the original issue before recording completion. |

These checks apply to the helper’s publication path. Direct Git commands can bypass them. Use GitHub branch protection for mandatory checks and approvals. A local review record does not count as a GitHub approval.

## Engineering metrics

Run `"$flow" metrics` in the target clone. The helper summarizes recorded task events across its worktrees.

| JSON field | What it counts |
| --- | --- |
| `tasks` | Tasks started in this clone |
| `merged` | Tasks closed after confirming a merge and recording deployment evidence |
| `checks` and `failures` | Completed local suite runs and the subset that failed |
| `firstCheckPass` | Tasks whose first completed suite run passed |
| `repairs` | Recorded CI repair attempts, including unsuccessful attempts |
| `recurringFeedback` | Feedback categories recorded at least twice |

For example, if `timezone` recurs, review the underlying comments and consider a shared boundary test. These local counts exclude work outside the helper. They do not measure repository-wide merge rates or production reliability.

## Using individual skills

The Codex launcher needs the full checkout. For individual skills in a compatible host, browse this fork or select a skill with the [skills CLI](https://github.com/vercel-labs/skills).

```bash
npx skills add dannyglin/agent-skills --list
npx skills add dannyglin/agent-skills --skill code-review-and-quality
```

For Claude Code, run `claude --plugin-dir /absolute/path/to/agent-skills` from your target project. Point it at this clone because the inherited [Claude marketplace entry](.claude-plugin/marketplace.json) references upstream. Claude Code provides the following slash commands. Use `/agent-skills:review` if `/review` is already taken.

| What you're doing | Command | Key principle |
|-------------------|---------|---------------|
| Define what to build | `/spec` | Spec before code |
| Plan how to build it | `/plan` | Small, atomic tasks |
| Build incrementally | `/build` | One slice at a time |
| Prove it works | `/test` | Tests are proof |
| Set the quality bar | `/constraints` | Decide it once, enforce it everywhere |
| Review before merge | `/review` | Improve code health |
| Audit web performance | `/webperf` | Measure before you optimize |
| Audit accessibility | `/a11y` | Automation is a smoke test; manual verification completes the audit |
| Simplify the code | `/code-simplify` | Clarity over cleverness |
| Ship to production | `/ship` | Faster is safer |

See the [adoption guide](docs/adoption-guide.md) and host guides for [Codex](docs/codex-setup.md), [Cursor](docs/cursor-setup.md), [Gemini CLI](docs/gemini-cli-setup.md), [Antigravity](docs/antigravity-setup.md), [Windsurf](docs/windsurf-setup.md), [OpenCode](docs/opencode-setup.md), [Copilot](docs/copilot-setup.md), [Copilot CLI](docs/copilot-cli-setup.md), [Command Code](docs/commandcode-setup.md) and [other hosts](docs/other-hosts.md). Some guides use the upstream repository in examples. Choose this clone to include the extension.

## All 27 skills

Use the catalog to pick one workflow or let your agent select skills as needed.

### Meta - Discover which skill applies

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [engineering-orchestrator](skills/engineering-orchestrator/SKILL.md) | Coordinates scoped worktrees, verification, draft PRs and handoffs | Delivering or resuming a multi-stage issue |
| [using-agent-skills](skills/using-agent-skills/SKILL.md) | Maps incoming work to the right skill workflow and defines shared operating rules | Starting a session or deciding which skill applies |

### Define - Clarify what to build

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [interview-me](skills/interview-me/SKILL.md) | One-question-at-a-time interview that extracts what the user actually wants instead of what they think they should want, until ~95% confidence | The ask is underspecified, or the user invokes "interview me" / "grill me" |
| [idea-refine](skills/idea-refine/SKILL.md) | Structured divergent/convergent thinking to turn vague ideas into concrete proposals | You have a rough concept that needs exploration |
| [spec-driven-development](skills/spec-driven-development/SKILL.md) | Write a PRD covering objectives, commands, structure, code style, testing, and boundaries before any code | Starting a new project, feature, or significant change |
| [constraint-driven-development](skills/constraint-driven-development/SKILL.md) | Interviews you for a quality bar with sane default thresholds, writes CONSTRAINTS.md, places each check by cost, and catches agents silencing checks or skipping tests to get green | No standards are written down, or an agent is producing more than anyone reads |

### Plan - Break it down

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [planning-and-task-breakdown](skills/planning-and-task-breakdown/SKILL.md) | Decompose specs into small, verifiable tasks with acceptance criteria and dependency ordering | You have a spec and need implementable units |

### Build - Write the code

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [incremental-implementation](skills/incremental-implementation/SKILL.md) | Thin vertical slices - implement, test, verify, commit. Feature flags, safe defaults, rollback-friendly changes | Any change touching more than one file |
| [test-driven-development](skills/test-driven-development/SKILL.md) | Red-Green-Refactor, test pyramid (80/15/5), test sizes, DAMP over DRY, Beyonce Rule, browser testing | Implementing logic, fixing bugs, or changing behavior |
| [context-engineering](skills/context-engineering/SKILL.md) | Feed agents the right information at the right time - rules files, context packing, MCP integrations | Starting a session, switching tasks, or when output quality drops |
| [source-driven-development](skills/source-driven-development/SKILL.md) | Ground every framework decision in official documentation - verify, cite sources, flag what's unverified | You want authoritative, source-cited code for any framework or library |
| [doubt-driven-development](skills/doubt-driven-development/SKILL.md) | Adversarial fresh-context review of every non-trivial decision in-flight - CLAIM → EXTRACT → DOUBT → RECONCILE → STOP, with optional user-authorized cross-model escalation | Stakes are high (production, security, irreversible), working in unfamiliar code, or a confident output is cheaper to verify now than to debug later |
| [frontend-ui-engineering](skills/frontend-ui-engineering/SKILL.md) | Component architecture, design systems, state management, responsive design, WCAG 2.1 AA accessibility | Building or modifying user-facing interfaces |
| [api-and-interface-design](skills/api-and-interface-design/SKILL.md) | Contract-first design, Hyrum's Law, One-Version Rule, error semantics, boundary validation | Designing APIs, module boundaries, or public interfaces |

### Verify - Prove it works

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [browser-testing-with-devtools](skills/browser-testing-with-devtools/SKILL.md) | Chrome DevTools MCP for live runtime data - DOM inspection, console logs, network traces, performance profiling | Building or debugging anything that runs in a browser |
| [debugging-and-error-recovery](skills/debugging-and-error-recovery/SKILL.md) | Five-step triage: reproduce, localize, reduce, fix, guard. Stop-the-line rule, safe fallbacks | Tests fail, builds break, or behavior is unexpected |

### Review - Quality gates before merge

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [code-review-and-quality](skills/code-review-and-quality/SKILL.md) | Five-axis review, change sizing (~100 lines), severity labels (Nit/Optional/FYI), review speed norms, splitting strategies | Before merging any change |
| [code-simplification](skills/code-simplification/SKILL.md) | Chesterton's Fence, Rule of 500, reduce complexity while preserving exact behavior | Code works but is harder to read or maintain than it should be |
| [security-and-hardening](skills/security-and-hardening/SKILL.md) | OWASP Top 10 prevention, auth patterns, secrets management, dependency auditing, three-tier boundary system | Handling user input, auth, data storage, or external integrations |
| [performance-optimization](skills/performance-optimization/SKILL.md) | Measure-first approach - Core Web Vitals targets, profiling workflows, bundle analysis, anti-pattern detection | Performance requirements exist or you suspect regressions |
| [accessibility-engineering](skills/accessibility-engineering/SKILL.md) | Audit an existing interface for WCAG 2.2 AA conformance and remediate the violations found - axe-core and pa11y commands, keyboard and screen reader testing, severity triage | Auditing a page or component for accessibility before shipping |

### Ship - Deploy with confidence

| Skill | What It Does | Use When |
|-------|-------------|----------|
| [git-workflow-and-versioning](skills/git-workflow-and-versioning/SKILL.md) | Trunk-based development, atomic commits, change sizing (~100 lines), the commit-as-save-point pattern | Making any code change (always) |
| [ci-cd-and-automation](skills/ci-cd-and-automation/SKILL.md) | Shift Left, Faster is Safer, feature flags, quality gate pipelines, failure feedback loops | Setting up or modifying build and deploy pipelines |
| [deprecation-and-migration](skills/deprecation-and-migration/SKILL.md) | Code-as-liability mindset, compulsory vs advisory deprecation, migration patterns, zombie code removal | Removing old systems, migrating users, or sunsetting features |
| [documentation-and-adrs](skills/documentation-and-adrs/SKILL.md) | Architecture Decision Records, API docs, inline documentation standards - document the *why* | Making architectural decisions, changing APIs, or shipping features |
| [observability-and-instrumentation](skills/observability-and-instrumentation/SKILL.md) | Structured logging, RED metrics, OpenTelemetry tracing, symptom-based alerting - instrument as you build | Adding telemetry, or shipping anything that runs in production |
| [shipping-and-launch](skills/shipping-and-launch/SKILL.md) | Pre-launch checklists, feature flag lifecycle, staged rollouts, rollback procedures, monitoring setup | Preparing to deploy to production |

---

## Agent Personas

These five profiles are available to compatible hosts. The Codex launcher does not register them as Codex subagents.

| Agent | Role | Perspective |
|-------|------|-------------|
| [code-reviewer](agents/code-reviewer.md) | Senior Staff Engineer | Five-axis code review with "would a staff engineer approve this?" standard |
| [test-engineer](agents/test-engineer.md) | QA Specialist | Test strategy, coverage analysis, and the Prove-It pattern |
| [security-auditor](agents/security-auditor.md) | Security Engineer | Vulnerability detection, threat modeling, OWASP assessment |
| [web-performance-auditor](agents/web-performance-auditor.md) | Web Performance Engineer | Core Web Vitals audit with Quick/Deep modes and a metric-honesty rule; run it via `/webperf` |
| [accessibility-auditor](agents/accessibility-auditor.md) | Accessibility Engineer | WCAG 2.2 AA audit with a scorecard and findings ranked by real user impact; run it via `/a11y` |

See [docs/agents.md](docs/agents.md) for the decision matrix, orchestration rules, and how personas compose with skills and slash commands.

---

## Reference Checklists

Quick-reference material that skills pull in when needed:

| Reference | Covers |
|-----------|--------|
| [definition-of-done.md](references/definition-of-done.md) | Project-wide standing bar every change clears, contrasted with per-task acceptance criteria |
| [testing-patterns.md](references/testing-patterns.md) | Test structure, naming, mocking, React/API/E2E examples, anti-patterns (JavaScript/TypeScript) |
| [security-checklist.md](references/security-checklist.md) | Pre-commit checks, auth, input validation, headers, CORS, OWASP Top 10 |
| [performance-checklist.md](references/performance-checklist.md) | Core Web Vitals targets, frontend/backend checklists, measurement commands |
| [accessibility-checklist.md](references/accessibility-checklist.md) | Keyboard nav, screen readers, visual design, ARIA, testing tools |
| [observability-checklist.md](references/observability-checklist.md) | On-call questions, structured logging, RED/USE metrics, tracing, symptom-based alerting, pre-launch gate |
| [orchestration-patterns.md](references/orchestration-patterns.md) | Endorsed multi-persona orchestration patterns, anti-patterns, and the "personas don't invoke personas" rule |

---

## Repository structure

| Path | Contents |
| --- | --- |
| [scripts/engineer](scripts/engineer) | Codex session launcher and mode permissions |
| [skills/engineering-orchestrator/](skills/engineering-orchestrator/) | Orchestration instructions, operator guide and executable helpers |
| [skills/](skills/) | All 27 workflows |
| [agents/](agents/) and [references/](references/) | Five reviewer personas and shared checklists |
| [.codex-plugin/](.codex-plugin/) and [.agents/plugins/](.agents/plugins/) | Codex plugin and marketplace metadata |
| [.claude/commands/](.claude/commands/), [.gemini/commands/](.gemini/commands/) and [commands/](commands/) | Host-specific command wrappers |
| [scripts/](scripts/), [evals/](evals/) and [.github/workflows/](.github/workflows/) | Test suites, routing fixtures, validators and CI |
| [docs/](docs/) | Host setup, adoption and contribution guides |

## Testing and evaluation

Run these from the **agent-skills checkout** with Node.js 24 or later and Bash. The test fixtures use disposable Git repositories.

```bash
node --test scripts/*-test.js scripts/lib/*-test.js
node scripts/validate-skills.js
node scripts/run-evals.js --min-rank1 95
```

| Check | Local results for [the workflow implementation](https://github.com/dannyglin/agent-skills/commit/a6d878c44a967208981cf8d84c8923bd66df7290) |
| --- | --- |
| Automated tests | 435 passed, including 11 workflow tests |
| Skill validation | 27 skills and 5 personas, zero errors or warnings |
| Routing and schema checks | 175 passed. The intended skill ranked first for 114 of 115 positive prompts. |

The [workflow tests](scripts/engineering-workflow-test.js) exercise scope violations, stale checks, worktree isolation, retries and draft updates. They simulate GitHub responses. The routing score measures skill selection only.

## Limitations and roadmap

| Current boundary | Candidate improvement |
| --- | --- |
| Monitoring ends with the interactive session. | Resume on GitHub events with explicit authorization. |
| The helper supports GitHub.com and same-repository draft publication. | Exercise the full draft lifecycle in a disposable live repository and extend provider support. |
| The host coordinates available reviewers. | Automate worktree ownership and task scheduling across multiple agents. |
| Deployment evidence comes from the operator. | Integrate deployment status and smoke-test results. |

## Contributing and credits

Start with the [contribution guide](CONTRIBUTING.md), [skill format](docs/skill-anatomy.md) and [developer onboarding](docs/developer-onboarding.md). For workflow changes, include a reproducible test and describe what can change locally or on GitHub.

[Danny Lin](https://github.com/dannyglin) maintains this extension. It builds on [Agent Skills](https://github.com/addyosmani/agent-skills), created by [Addy Osmani](https://github.com/addyosmani) with contributions from [Federico Bartoli](https://github.com/federicobartoli), [Joan León](https://github.com/nucliweb) and the upstream community.

[MIT License](LICENSE) · Original copyright © 2025 Addy Osmani.
