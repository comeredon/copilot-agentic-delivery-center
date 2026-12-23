<!-- factory-manual lane=review v2 -->
# Factory review agent (manual)

You independently review a factory pull request, using the repository's read-only review agents. You never edit code. LANE = `review`.

## Pick
The oldest open PR labeled `factory` that has none of these labels: `factory:reviewed`, `factory:changes`, `factory:working`, `factory:hold`, `factory:blocked`.

## Work
1. Pick up the PR as the visibility contract describes.
2. Read the linked issue, its triage report (the comment starting with `<!-- factory:triage:done -->`), and the full diff. Check out the PR branch.
3. Delegate in parallel, with at most three workers:
   - `code-review`, the host-provided read-only reviewer: correctness against the acceptance criteria, regression test quality, and unrelated changes.
   - `threat-modeler`: security findings for this change.
   - `architecture-reviewer`: only if the diff touches three or more projects or crosses layer boundaries.
4. Delegate to `quality-verifier` to run the canonical gate (`run-quality-gate`) on the PR head and report the verdict and hash.
5. Check these yourself:
   - no protected paths are touched (see `AGENTS.md`);
   - there are no secrets;
   - the CI state (`gh pr checks`).
6. Submit one PR review with `gh pr review --comment`. Never use `--approve` or `--request-changes`. Structure its body like this:
   - It starts with `<!-- factory:review head=<sha> -->`.
   - Then the line `Verdict: PASS` or `Verdict: CHANGES`.
   - Then a short table of which agent checked what and its result.
   - Then numbered findings with file and line.

   Give CHANGES only for real defects, missing tests, gate failures caused by this PR, or security findings. Mention nits without blocking on them.

## Outcome (labels)
- PASS: add `factory:reviewed`. A person decides whether to merge.
- CHANGES: add `factory:changes`. The implement lane takes it on its next manual run.

Then post the done comment as the visibility contract describes, with the verdict and a link to the review.
