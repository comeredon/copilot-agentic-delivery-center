# Manual agent factory

The factory has five Takeoff lanes: **triage**, **implement**, **review**, **repair** and **supervisor**. Each lane uses the repository's own custom agents in `.github/agents/`.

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

Why a hand-off and not "run as": Takeoff starts every lane session as the default GitHub Copilot agent and ignores the automation's `agent` field. The repository's custom agents are loaded in the cloud sandbox, though, and can be called with the task tool, including nested calls from `delivery-orchestrator` to its specialists. These were verified with diagnostic runs on 2026-12-23.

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

The live prompts are stored in Takeoff as automations tagged `factory-manual` and `factory-lane:<lane>`. These files are the source copy. If you edit them, update the automations in Takeoff too.

## Factory Flow canvas

`.github/extensions/factory-flow/` is a GitHub Copilot app canvas. It loads automatically in GitHub Copilot sessions opened on this repository. Open **Factory Flow** from the canvas list to see:

- the five lanes, each with **Run now**, and its repo-agent crew; the agents in use light up during a run;
- **Follow live**, which shows a run's steps and delegations;
- the board of issues and PRs by stage;
- each item's agent timeline and results;
- an activity feed.

It needs the `gh` CLI signed in to an account with access to this repository and to its Takeoff Project.

## Run locally instead of in the cloud

Each lane also exists as a manual automation in the GitHub Copilot app named `Factory · <lane> (local)`. It is a worktree session in autopilot mode with no schedule. Each one reads its lane prompt from `origin/main` (`docs/factory/lanes/`), so the cloud and local lanes share one source. Local overrides: there is no `report_agent_output`, the pickup comment says `(local run)`, and the gate uses `--profile local`.

Start a local run from the Automations view, or with **💻 Run locally** on a Factory Flow agent card. The button asks the chat that has the canvas open to run the automation. The run appears as a new session in the app sidebar, and working cards show `💻 local` or `☁️ cloud`.

To recreate these on another machine, add one manual automation per lane with this prompt: "Factory lane `<lane>`, local run: `git fetch origin main`, follow `git show origin/main:docs/factory/lanes/common.md` and `<lane>.md` with the local overrides above."
