# Manual agent factory

The factory has four Takeoff lanes: **triage**, **implement**, **review** and **supervisor**. They have no triggers, so a person starts each run with **Run now**. One run handles one item, then stops. Agents never merge; a person merges.

## Flow

| Stage (labels) | Who moves it |
| --- | --- |
| Backlog (no factory label) | You: add `factory:triage` |
| `factory:triage` | Triage agent: writes a triage report, then labels `factory:ready`, `factory:needs-info`, `factory:split` or `factory:blocked` |
| `factory:ready` | Implement agent: branch `factory/issue-<n>`, fix and regression test, opens a PR labeled `factory` |
| PR `factory` | Review agent: marked review, then `factory:reviewed` (PASS) or `factory:changes` |
| PR `factory:changes` | Implement agent: reworks the same PR |
| PR `factory:reviewed` | You: merge |
| `factory:working` | Set by whichever agent is working on the item right now |

The supervisor checks the whole pipeline. It clears stale `factory:working` labels and reports a snapshot.

## Visibility contract

Each lane posts a comment whose first line is `<!-- factory:<lane>:start -->` when it picks up an item, and `<!-- factory:<lane>:done -->` when it finishes. Reviews start with `<!-- factory:review head=<sha> -->` and contain `Verdict: PASS|CHANGES`. The Factory Flow canvas builds its board and timelines from these markers and labels.

## Files

- `common.md`: shared rules, appended to every lane prompt with `LANE` replaced by the lane name.
- `triage.md`, `implement.md`, `review.md`, `supervisor.md`: the lane prompts.

The live prompts are stored in Takeoff as automations tagged `factory-manual` and `factory-lane:<lane>`. These files are the source copy. If you edit them, update the automations in Takeoff too.

## Factory Flow canvas

`.github/extensions/factory-flow/` is a GitHub Copilot app canvas. It loads automatically in GitHub Copilot sessions opened on this repository. Open **Factory Flow** from the canvas list to see:

- the four agents, each with **Run now**, and **Follow live** to watch a run's steps;
- the board of issues and PRs by stage;
- each item's agent timeline and results;
- an activity feed.

It needs the `gh` CLI signed in to an account with access to this repository and to its Takeoff Project.
