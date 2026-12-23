# Manual agent factory

The factory has five lanes: **triage**, **implement**, **review**, **repair** and **supervisor**. Each lane uses the repository's own custom agents in `.github/agents/`.

The lanes have no triggers, so a person starts each run with **Run now**. One run handles one item, then stops. Agents never merge; a person merges.

## Lanes and the repo agents they use

| Lane | Hands the work to | What that agent does |
| --- | --- | --- |
| 🧭 triage | `requirements-planner` (and `architecture-reviewer` and `threat-modeler` when needed) | Acceptance criteria, non-goals and test plan |
| 🔧 implement | **`delivery-orchestrator`**, in one call | Its own contract: routing table → `blazor-specialist` / `dotnet-implementer` / `test-engineer` → `code-review` + `threat-modeler` → `quality-verifier` → ledger → PR |
| 🔍 review | `code-review`, `threat-modeler`, `architecture-reviewer`, `quality-verifier` | Independent verdict |
| 🩺 repair | **`repair-orchestrator`**, in one call | Its own contract: diagnose → classify → route to a specialist → two-attempt rule |
| 🛰️ supervisor | `release-orchestrator`, `github-project-curator` | Release readiness and a dry-run backlog delta |

The lane itself only does factory bookkeeping: picking the item, labels, `start`/`done` markers and the `factory` label on the PR. All engineering runs inside your agents, under their contracts and the rules in `.github/` and `AGENTS.md`.

The orchestrators report `needs-human` back to the lane instead of applying it, and the lane applies `factory:blocked`. Every done comment carries `Agents used: …`, which the canvas uses to light up the agents.

Each lane session starts as the default GitHub Copilot agent and calls the repository's custom agents through the task tool, including nested calls from `delivery-orchestrator` to its specialists.

## Flow

| Stage (labels) | Who moves it |
| --- | --- |
| Backlog (no factory label) | You: add `factory:triage` |
| `factory:triage` | Triage writes a report, then labels `factory:ready`, `factory:needs-info`, `factory:split` or `factory:blocked` |
| `factory:ready` | Implement creates branch `factory/issue-<n>` with the fix and a regression test, and opens a PR labeled `factory` |
| PR `factory` | Review posts a marked review, then labels `factory:reviewed` (PASS) or `factory:changes` |
| PR with failing CI | Repair: at most two attempts per failing check, then `factory:blocked` |
| PR `factory:changes` | Implement reworks the same PR |
| PR `factory:reviewed` | You merge |
| `factory:working` | Set by whichever lane is working on the item right now |

## Visibility contract

Each lane posts a comment whose first line is `<!-- factory:<lane>:start -->` when it picks up an item, and `<!-- factory:<lane>:done -->` when it finishes. Reviews start with `<!-- factory:review head=<sha> -->` and contain `Verdict: PASS|CHANGES`. The Factory Flow canvas builds its board and timelines from these markers and labels. It also reads delegations (task tool calls) from live sessions, to show which repo agent is working.

## Files

- `common.md`: shared rules, appended to every lane prompt with `LANE` replaced by the lane name.
- `triage.md`, `implement.md`, `review.md`, `repair.md`, `supervisor.md`: the lane prompts.

Each lane runs as a manual GitHub Copilot app automation that reads its prompt from these files on `main`, so a merged change applies to the next run.

## Factory Flow canvas

The Factory Flow canvas for the GitHub Copilot app shows the lanes, the board of issues and PRs by stage, each item's agent timeline, and an activity feed. It is installed separately, at user scope, and is not part of this repository. It builds everything it shows from the labels and markers above.