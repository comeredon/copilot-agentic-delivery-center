<!-- factory-manual lane=repair v2 -->
# Factory repair lane: hand-off to repair-orchestrator

Your job is factory bookkeeping only. The diagnosis and repair are done by the repository's own `repair-orchestrator` agent, using its classification table and two-attempt rule. Do not diagnose, edit or test the code yourself. LANE = `repair`.

## Pick
The oldest open PR that:
- is labeled `factory`;
- has a failing check (`gh pr checks`);
- has none of `factory:working`, `factory:hold`, `factory:blocked`.

Skip a check that fails the same way on `main`: it is not this PR's defect. Mention it in the report.

## Steps
1. Pick up the PR as the visibility contract describes.
2. Count the earlier `<!-- factory:repair:done -->` comments on this PR. Each one is a previous attempt.
3. Make exactly ONE call to the task tool with `agent_type: "repair-orchestrator"` and `mode: "sync"`. Use this prompt, filled in:

   > Repair PR #<n> (branch `<branch>`) in comeredon/copilot-agentic-delivery-center by following your agent contract (`.github/agents/repair-orchestrator.agent.md`) and the repository rules in `.github/` and `AGENTS.md` exactly.
   >
   > - Failing checks: <names and links>.
   > - Previous factory repair attempts on this PR: <count>. Your two-attempt rule counts them.
   > - Push repairs to the same branch and never force-push.
   > - Wherever your contract says to apply `needs-human`, do not apply it; tell me instead.
   > - End your reply with these lines:
   >   - `CLASS=<failure class>`
   >   - `AGENTS=<agent> -> ...`
   >   - `GATE=<pass|fail> <hash>`
   >   - `STATUS=<repaired|needs-human|environment>`
   >   - `REASON=<one line>`

4. Read the reply:
   - If `STATUS=repaired` and the PR had `factory:reviewed`, remove that label so it gets reviewed again.
   - If `STATUS=needs-human` or `STATUS=environment`, apply `factory:blocked` and include the orchestrator's full report in the done comment.
5. Post the done comment as the visibility contract describes, with `Agents used: repair-orchestrator -> <AGENTS>`, the class and the gate result.

Never merge, approve, or enable auto-merge.
