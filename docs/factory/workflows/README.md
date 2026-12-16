# Factory workflow templates

These are inert installation templates. Only the repository owner should install
them; this change does not modify workflows, repository settings, or merge state.

## Installation

1. Copy `factory-labels.yml` and `factory-status.yml` from this directory into
   `.github/workflows/` without changing their filenames.
2. Run the `factory-labels` workflow once using `workflow_dispatch` so the factory
   labels exist before the factory uses them.
3. Configure branch protection to require `Quality gate (ci profile)`,
   `Guardrail fixtures`, and `Gate determinism` (see #16). This is an owner action,
   not a change made by these templates.
4. In repository **Settings > Actions**, configure approvals for workflow runs
   from bot-authored pull requests, and approve those runs when required.

## Workflow trigger blocker

The current default branch is `chore/refresh-copilot-harness`; no `main` branch
exists. `quality-gate.yml` filters its push and pull-request triggers to `main`,
and `agent-guardrails.yml` filters its pull-request trigger to `main`. The gate and
guardrails therefore will NOT run automatically on pull requests targeting the
current default branch.

The owner must either create/rename the default branch to `main` or change the
workflow triggers. This is tracked in #4, "align protected workflows with the demo
default branch". The label template's push trigger also targets `main`.

Issues #4, #5, and #6 may affect reliability; review their current state before
relying on factory automation. `factory-status` writes a read-only summary to the
Actions run summary on its schedule or via `workflow_dispatch`.
