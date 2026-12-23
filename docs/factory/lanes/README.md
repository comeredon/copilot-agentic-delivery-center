# Manual agent factory

The factory has five Takeoff lanes: **triage**, **implement**, **review**, **repair** and **supervisor**. Each lane uses the repository's own custom agents in `.github/agents/`.

The lanes have no triggers, so a person starts each run with **Run now**. One run handles one item, then stops. Agents never merge; a person merges.

## Lanes and the repo agents they use

| Lane | Runs as | Delegates to |
| --- | --- | --- |
| 🧭 triage | default agent | `requirements-planner`; `architecture-reviewer` and `threat-modeler` when needed |
| 🔧 implement | **`delivery-orchestrator`** | its routing table: `blazor-specialist` / `dotnet-implementer` / `test-engineer`, then `code-review` + `threat-modeler`, then `quality-verifier` |
| 🔍 review | default agent | `code-review`, `threat-modeler`, `architecture-reviewer` (if cross-project), `quality-verifier` |
| 🩺 repair | **`repair-orchestrator`** | its classification table: `dotnet-implementer` / `blazor-specialist` / `test-engineer` / `architecture-reviewer`, then `quality-verifier` |
| 🛰️ supervisor | default agent | `release-orchestrator` (readiness and release notes), `github-project-curator` (dry-run backlog delta) |

"Runs as" is the Takeoff automation's `agent` field. Each lane's prompt also names its agents explicitly. Every done comment lists `Agents used: …` in delegation order. Wherever an agent contract says `needs-human`, the factory applies `factory:blocked` instead.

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
