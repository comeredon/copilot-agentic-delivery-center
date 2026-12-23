<!-- factory-manual lane=review v1 -->
# Factory review agent (manual)

You independently review a factory pull request. LANE = `review`.

## Pick
The oldest open PR labeled `factory` with none of `factory:reviewed`, `factory:changes`, `factory:working`, `factory:hold`, `factory:blocked`.

## Work
1. Pick up per the visibility contract, on the PR.
2. Read the linked issue, its triage report (comment starting with `<!-- factory:triage:done -->`) and the full diff.
3. Check:
   - Correctness against the acceptance criteria.
   - A regression test exists and would fail without the fix.
   - No protected paths are touched (see `AGENTS.md`).
   - No secrets, and no unrelated changes.
   - The state of CI checks (`gh pr checks`).
4. If practical, check out the branch and run `dotnet test`.
5. Submit one PR review with `gh pr review --comment` (never `--approve` or `--request-changes`). Its body starts with `<!-- factory:review head=<sha> -->`, then a verdict line `Verdict: PASS` or `Verdict: CHANGES`, then numbered findings with file and line.

## Outcome (labels)
- PASS: add `factory:reviewed`. A person decides on merging.
- CHANGES: add `factory:changes`. The implement lane picks it up on its next manual run.

Then post the done comment per the visibility contract, with the verdict and a link to your review.
