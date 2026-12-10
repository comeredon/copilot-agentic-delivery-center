# Ninth Parallel Coffee Roasters

**Good coffee. Bounded agents. A human with the merge button.**

Explore traceable coffees, meet the producers, and dial in a brew. Behind the counter, a team of
GitHub Copilot agents turns bounded feature requests into reviewed, verifiable changes.
This is a working specialty-coffee storefront, not a slideshow about autonomous engineering.

**Local demo setup: Apple Silicon Mac, macOS 26+, .NET 10, and Apple's `container` CLI.**
No Docker Desktop required. GitHub Actions uses Linux; the macOS launcher is the local path
documented first.

The distinction matters:

- **Ninth Parallel is the product.** Customers browse traceable coffees, compare processing and
  sensory data, open producer stories, scale recipes, choose bag/grind variants, and build a cart.
- **GitHub is the delivery system.** Projects holds the roadmap; GitHub Copilot agents plan and implement
  features; independent agents review them; the deterministic gate verifies them; a human decides
  whether to merge.

The store does not know GitHub Copilot exists. That makes the demonstration representative of a real
application rather than a dashboard about the demonstration itself.

[Run on your Mac](#run-it) · [Meet the agents](#meet-the-agent-team) ·
[Who can push?](#repository-access-and-human-control) · [Dependency updates](#dependency-updates)

## Storefront

The current baseline includes:

- 12 deterministic coffees from 10 origin countries and 10 producer partners
- Structured origin, elevation, variety, process, fermentation, drying, harvest, and roast data
- Ordered tasting notes, SCA cup score, acidity/body/sweetness, and freshness state
- Lot code, import partner, available FOB price, and certifications
- V60, AeroPress, and espresso recipes for every coffee
- 250 g and 1 kg variants with whole-bean and grind options
- Filterable/sortable shop, producer pages, a brew-ratio lab, transparency content, and cart
- PostgreSQL persistence, Redis/HybridCache catalog reads, deterministic seeding, and Aspire OTel
- Domain, architecture, deterministic-gate, and Testcontainers integration tests

Checkout is deliberately left as demo issue `NP-102` rather than hidden partial behavior. It can be
provisioned into a GitHub Project for a connected demo; no card is charged by this baseline.

## Run It

### Mac prerequisites

| Dependency | What you need |
|---|---|
| Mac | Apple Silicon with macOS 26 or later, per [Apple's requirements](https://github.com/apple/container#requirements); this launcher does not support Intel Macs |
| Apple `container` | Install the signed package from [Apple's releases](https://github.com/apple/container/releases); the repository launcher was validated with 1.5.0 |
| .NET SDK | Install .NET 10 matching [global.json](global.json); run `dotnet --version` from the repository root |
| Shell utilities | Bash, `jq`, `openssl`, and macOS `nc` must be on `PATH`; install `jq` separately if missing |
| HTTPS | A valid .NET development certificate; check with `dotnet dev-certs https --check` |
| GitHub Copilot harness | A host with custom-agent support; PowerShell 7+ for demo/guardrail fixtures, not storefront startup |

Use Apple's native `container` runtime, not a Docker-compatible socket. From the repository root,
start the container service, then the store:

```bash
container system start            # 1. start Apple's container service (once per boot)
container system status           #    expect: status running
bash tools/run-native-containers.sh   # 2. start PostgreSQL, Redis, and the store
```

See [Apple native containers](#apple-native-containers-apple-silicon-macos) below for prerequisites,
persistence, and shutdown instructions. Running AppHost directly does **not** select this mode;
use the launcher for native macOS startup.

Open the storefront at `http://localhost:5102` once startup completes. The launcher restores and
builds the solution, starts PostgreSQL and Redis, and leaves Aspire running in the terminal.
Allow time for image downloads and database initialization on the first run.

All platforms require the .NET 10 SDK selected by `global.json`. PowerShell 7+ (`pwsh`) is required for the demo fixtures, not
for running the storefront. Bash and `jq` are also required for the Linux/macOS hook scripts.
Verify `dotnet --version`, the selected runtime's status, `pwsh --version`, and `jq --version`
before the demo; an installed container client alone is not sufficient.

On macOS, install PowerShell as a .NET global tool — a
[Microsoft-supported method](https://learn.microsoft.com/powershell/scripting/install/install-powershell-on-macos)
that reuses the pinned SDK and needs no administrator rights or Homebrew. Pin the version; the
unpinned latest package failed to install during validation:

```bash
dotnet tool install --global PowerShell --version 7.6.6
export PATH="$PATH:$HOME/.dotnet/tools"   # add to ~/.zprofile to persist
pwsh --version
```

AppHost lockfiles cover SDK hosts `linux-x64`, `win-x64`, and `osx-arm64`. The Windows dependency graph
was checked with a Linux SDK RID override, not on Windows; run locked restore on the actual Windows
demo machine before presenting. Other SDK hosts need the reviewed lockfile procedure below first.

### Alternative: Docker Desktop or Podman

The direct Aspire-managed topology below requires Docker Desktop or Podman. Skip this section
when using Apple's native launcher.

Configure the persistent PostgreSQL password once. The generated value is written only to the
AppHost user-secrets store:

```powershell
$postgresPassword = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
dotnet user-secrets set "Parameters:postgres-password" $postgresPassword --project src/DeliveryControlCenter.AppHost
Remove-Variable postgresPassword
```

Then start the full topology:

```powershell
dotnet restore --locked-mode
dotnet build DeliveryControlCenter.slnx
dotnet run --project src/DeliveryControlCenter.AppHost
```

Default local endpoints:

| Surface | URL |
|---|---|
| Storefront | `http://localhost:5102` or `https://localhost:7102` |
| API | `http://localhost:5101` or `https://localhost:7101` |
| Aspire dashboard | Dynamic login URL printed by AppHost |
| pgAdmin / Redis Insight | Dynamic links in Aspire |

### Apple native containers (Apple Silicon macOS)

Aspire does not directly orchestrate Apple's container runtime. This launcher runs PostgreSQL
18.3 and Redis 8.6 with Apple's CLI and starts Aspire in opt-in external-services mode. Aspire
still manages migrations, API, Worker, Web, service discovery, and the dashboard. The default
Docker/Podman topology is unchanged; pgAdmin and Redis Insight are not started in native mode.

Requirements: Apple Silicon macOS supported by Apple's `container` CLI, the `container` CLI
(validated with 1.5.0), .NET 10, Bash, `jq`, `openssl`, and a valid .NET HTTPS development
certificate (`dotnet dev-certs https --check`). The macOS `nc` command is also required.
Run `container system start` and confirm `container system status` reports `running` before
launching. The launcher also tries to start the runtime, but starting it explicitly surfaces
service failures before the build. First startup may download its Linux kernel and container images. It performs locked restore and a solution build before starting.

```bash
bash tools/run-native-containers.sh
```

The launcher creates only `ninth-parallel-native-postgres`, `ninth-parallel-native-cache`, and
the labeled `ninth-parallel-native-postgres-v1` volume. It discovers their private virtual-network
IPv4 addresses on every launch instead of publishing database/cache ports on host interfaces.
The host and containers sharing that native network can reach these services; this is not isolation
from other containers on that network. Direct addressing also avoids broken localhost forwarding
observed on macOS 27 beta with container 1.5.0. See
[Apple's native networking model](https://github.com/apple/container/blob/main/docs/networking.md).
A generated password and the external connection strings are written to AppHost
user-secrets without printing credentials. No password setup from the Docker instructions above
is needed. Database creation, readiness checks, migrations, and deterministic seeding happen
before the API is usable. Verify `http://localhost:5101/health`, `/api/catalog/`, and the storefront
before presenting; process startup alone does not establish migration success.

Repeated launches reuse these containers, the stored connection strings, and PostgreSQL data.
Ctrl+C stops Aspire, not the native containers. To stop only this app's containers:

```bash
container stop ninth-parallel-native-postgres ninth-parallel-native-cache
```

Do not delete the PostgreSQL container, volume, or AppHost user-secrets as a restart procedure.
If the container is missing but its volume remains, startup fails instead of generating an
incompatible password. Recovery requires the **original** generated 64-character hexadecimal
password supplied through the `POSTGRES_PASSWORD` environment variable; do not put it in a command
line, repository file, or log. A different password does not reset an initialized database. Lost
or stale user-secrets likewise require explicit operator recovery, not automatic data deletion.

`UseExternalServices=true` requires `ConnectionStrings:deliverydb` and `ConnectionStrings:cache`
in AppHost user-secrets or environment variables. This supported
[connection-string resource pattern](https://learn.microsoft.com/fabric/database/sql/connect-your-dotnet-aspire-application-to-fabric-sql-database#configure-a-connection-string-in-the-app-host-project)
also permits independently managed services; the launcher supplies it for native macOS containers.
The launcher supplies `ExternalServices:PostgresHost` and the Redis connection string through
environment variables to refresh addresses without reading or rewriting the stored password.

#### Integration tests and the full gate without Docker

Apple's CLI is not a Docker API endpoint, so Testcontainers cannot use it. Instead,
`tools/run-native-integration-tests.sh` starts throwaway PostgreSQL 17.6 and Redis 8.2 native
containers (the same pins as the Testcontainers fixtures), exports `DCC_INTEGRATION_POSTGRES`
and `DCC_INTEGRATION_REDIS`, runs a command, and removes the containers on exit. Each fixture
creates and drops its own uniquely named database, and the storefront's containers and data are
never touched. With neither variable set, the fixtures use Testcontainers exactly as before, so
CI is unchanged.

```bash
# Integration tests only
bash tools/run-native-integration-tests.sh

# Full local quality gate, including integration tests
bash tools/run-native-integration-tests.sh \
  dotnet run --project tools/DeliveryControlCenter.QualityGate --artifacts-path artifacts/gate-host -- --profile local --commit <sha|unknown>

# Gate determinism fixture (both gate runs share the same native services)
bash tools/run-native-integration-tests.sh pwsh -NoProfile -File eng/tests/Test-GateDeterminism.ps1 -Profile local
```

## Architecture

```text
Domain          Coffee, producer, descriptors, variants, recipes, stock invariants
Contracts       Catalog and producer DTOs shared across HTTP
Application     Catalog filters/queries, store ports, versioned cache keys
Infrastructure  EF Core/Postgres, deterministic seed, HybridCache/Redis
Api             Minimal catalog and producer endpoints, ProblemDetails, rate limiting
Worker          Catalog warming now; freshness and low-stock jobs are demo backlog
Web             Blazor storefront; reaches product data through the API only
ServiceDefaults OpenTelemetry, health, resilience, service discovery
AppHost         PostgreSQL, Redis, migrations, API, Worker, Web, admin tools
```

The assembly names still use `DeliveryControlCenter.*` to avoid mixing a broad mechanical rename
with the behavioral product pivot. The public product, routes, data, documentation, and agent
instructions are Ninth Parallel. A later human-authored cleanup can rename assemblies and the
workflow paths in one isolated commit.

## Verified Commands

| Task | Command |
|---|---|
| Restore | `dotnet restore --locked-mode` |
| Build | `dotnet build DeliveryControlCenter.slnx` |
| Run locally on Apple Silicon macOS (no Docker) | `container system start && bash tools/run-native-containers.sh` |
| Integration tests on Apple Silicon macOS (no Docker) | `bash tools/run-native-integration-tests.sh` |
| Quality gate on Apple Silicon macOS (no Docker) | `bash tools/run-native-integration-tests.sh dotnet run --project tools/DeliveryControlCenter.QualityGate --artifacts-path artifacts/gate-host -- --profile local --commit <sha\|unknown>` |
| Format | `dotnet format DeliveryControlCenter.slnx --verify-no-changes` |
| Unit tests | `dotnet test tests/DeliveryControlCenter.UnitTests` |
| Web tests | `dotnet test tests/DeliveryControlCenter.Web.Tests` |
| Architecture tests | `dotnet test tests/DeliveryControlCenter.ArchitectureTests` |
| Gate tests | `dotnet test tests/DeliveryControlCenter.QualityGate.Tests` |
| Integration tests | `dotnet test tests/DeliveryControlCenter.IntegrationTests` |
| Guardrail fixtures | `pwsh -NoProfile -File eng/tests/Test-Guardrails.ps1` |
| Gate determinism | `pwsh -NoProfile -File eng/tests/Test-GateDeterminism.ps1` |
| Quality gate | `dotnet run --project tools/DeliveryControlCenter.QualityGate --artifacts-path artifacts/gate-host -- --profile local --commit <sha\|unknown>` |

`--artifacts-path` keeps the running gate binary outside the solution build that the gate performs.

## GitHub Copilot Harness

### Meet the agent team

Think of the harness as a small engineering team with deliberately separate responsibilities.
The orchestrator coordinates; specialists change only their part; a different agent verifies.

| Agent | Its job |
|---|---|
| `delivery-orchestrator` | Routes a bounded issue through implementation and independent verification; never edits tracked files or merges |
| `requirements-planner` | Turns a rough request into testable acceptance criteria and explicit non-goals |
| `architecture-reviewer` | Challenges boundaries, dependencies, and reuse before implementation |
| `dotnet-implementer` | Builds the server-side slice, from Domain through API and Worker |
| `blazor-specialist` | Owns production storefront components, not server behavior or tests |
| `test-engineer` | Writes tests without changing production behavior to make them pass |
| `threat-modeler` | Reports trust-boundary risks and security findings; never fixes code |
| `quality-verifier` | Runs the deterministic gate; never verifies work it produced |
| `repair-orchestrator` | Diagnoses failing checks, with a two-attempt repair limit before escalation |
| `release-orchestrator` | Summarizes readiness, remaining risks, and release notes; read-only |
| `github-project-curator` | Prepares idempotent issue/Project deltas; dry-run until connected tools are explicitly configured |

```text
Bounded request -> Plan -> Implement + tests -> Independent review -> Quality gate -> Human merge
```

Not every change needs the whole team. The delivery orchestrator chooses the smallest sufficient
flow, with at most three parallel workers. Skills provide repeatable procedures; prompts are
entry points; hooks apply local deny decisions. None of these replaces GitHub permissions or the
human merge decision.

| Layer | Location | Purpose |
|---|---|---|
| Repository contract | `AGENTS.md`, `.github/copilot-instructions.md` | Commands, architecture, authority boundaries |
| Scoped conventions | `.github/instructions/` | .NET, Blazor, store infrastructure, tests, reviews |
| Agents | `.github/agents/` | 3 orchestrators and 8 specialists |
| Skills | `.github/skills/` | Planning, implementation, review, gate, evidence, demo flow |
| Prompts | `.github/prompts/` | Repeatable issue delivery and verification entry points |
| Hooks | `.github/hooks/`, `eng/agent-hooks/` | Local deny decisions and sanitized audit trail |
| Quality gate | `tools/DeliveryControlCenter.QualityGate/` | Content-addressed deterministic verdict |
| Schemas | `schemas/` | Report, evidence, and ledger contracts |

An agent may plan, edit within its role, run tests, open a branch, and create a pull request. It may
not merge, push to `main`, force push, read credentials, or edit the guardrails. Agent authority ends
at a green pull request. A human authorizes the merge.

The local repository configures Microsoft Learn MCP. GitHub issue/Project/PR tools, an `origin`
remote, and durable evidence/ledger publication are connected-demo prerequisites, not product
runtime dependencies. Run `preflight-github-delivery` before claiming those scenes are available.

Agent profiles inherit the host's selected/default model rather than requiring a fixed model name.
Learn tool grants use explicit `microsoft-learn/<tool>` names and do not grant any GitHub writes.
See [MCP configuration](docs/mcp-configuration.md) for host setup and capability checks.
Confirm all 11 custom agents appear in the host's agent picker and invoke `requirements-planner`
before the demo. If names are unavailable, reload/restart the host after applying the profiles;
using a built-in reviewer instead does not demonstrate custom-agent routing.

AppHost has separate `packages.linux-x64.lock.json`, `packages.win-x64.lock.json`, and
`packages.osx-arm64.lock.json` files because
Aspire selects its Dashboard and orchestration packages for the SDK host's runtime identifier.
The host SDK and hosting integrations use Aspire 13.6.5, the fixed release for
[the Dashboard advisory](https://github.com/advisories/GHSA-4g86-54fm-h9h8) and
[the hosting advisory](https://github.com/advisories/GHSA-f7vh-h5g3-7jrh); NuGet auditing remains enabled.
Maintain the SDK pin in AppHost's project and the hosting pins in `Directory.Packages.props` together.
AppHost explicitly retains the supported package-based `dotnet run` workflow, without CLI-only
features. Only its optional CLI-bundle migration warning (`ASPIRE010`) is suppressed; the gate's
warnings-as-errors policy and security diagnostics are unchanged.
Other SDK host platforms require a reviewed lockfile generated with
`dotnet restore src/DeliveryControlCenter.AppHost --force-evaluate` before locked restore can be
used there. Do not regenerate locks during a live demo or disable locked mode to hide a failure.

### Repository access and human control

**This is an owner-maintained repository. Public means readable, not writable.** The intended
human writer and merge decision-maker is [@comeredon](https://github.com/comeredon).
Other people can clone or fork the public repository and propose pull requests; that does not
grant permission to push branches, change files here, or merge.

GitHub settings enforce access, not this README. To preserve owner-controlled writes, the owner
must keep collaborator access restricted and review installed GitHub Apps, write-enabled deploy
keys, and workflow permissions. A write-capable integration acts with its granted authority;
GitHub cannot distinguish the owner typing a command from a tool using the owner's credentials.
Dependabot is an intentional automation exception: it creates update branches and pull requests,
but does not get to decide what merges.

What GitHub enforces today (verified through the GitHub API):

| Control | Setting |
|---|---|
| Collaborators | Only @comeredon (admin); no deploy keys |
| Default-branch ruleset | `owner-only default branch`: no deletion, no force-push, changes via pull request; only the admin role may bypass |
| Fork pull requests | Workflow runs need owner approval for **every** outside contributor |
| Actions token | Read-only by default; cannot approve pull requests |

Required status checks are not yet part of the ruleset because the workflows' branch filters still
need alignment (see below). Agents must never change these settings, enable auto-merge, or merge a
pull request.

### Dependency updates

[`.github/dependabot.yml`](.github/dependabot.yml) configures weekly checks for **NuGet packages**
from the root solution and **GitHub Actions** references. Each ecosystem is limited to five open
version-update pull requests. The configuration follows the repository's default branch rather
than hard-coding `main`; GitHub activates it only after the file reaches that default branch.

Dependabot proposes changes, not automatic merges. Dependabot alerts and automated security
updates are enabled in the repository settings (separate from this YAML). Inspect update jobs under
**Insights → Dependency graph → Dependabot** after merging the configuration to confirm GitHub
has actually run it.

Keep the Aspire SDK and hosting package pins aligned, and review all three AppHost RID lockfiles
when updates affect them. The .NET SDK pin and native PostgreSQL/Redis image tags also need
maintenance; this configuration is not a promise to update every version embedded in scripts.
Changes to protected workflow files remain human-owned, even when Dependabot proposes them.

### Before calling the demo ready

The checked-in workflows filter `main`, while the current default branch is
`chore/refresh-copilot-harness`. A human must align both workflows' push/pull-request filters before
relying on automatic checks, including checks on Dependabot pull requests.
There is no `.github/workflows/copilot-setup-steps.yml`; a human must configure the pinned SDK,
PowerShell, and hook dependencies for repeatable cloud-agent startup. Agents cannot edit workflows.
The human-owned follow-up is [#4](https://github.com/comeredon/copilot-agentic-delivery-center/issues/4).

The hook registration and decision payloads also require human review against the
[GitHub Copilot hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference).
Passing PowerShell decision fixtures does not prove that the host loads the hooks or enforces
their decisions. The determinism fixture likewise needs human hardening: it does not check gate
exit codes/verdicts or distinguish a dirty tree from `HEAD`. Until fixed, use two explicit gate
runs with `--commit unknown` for uncommitted changes, require both to pass, and compare their
canonical hashes and envelope timestamps.
Hook integration is tracked in [#5](https://github.com/comeredon/copilot-agentic-delivery-center/issues/5);
fixture hardening is tracked in [#6](https://github.com/comeredon/copilot-agentic-delivery-center/issues/6).

Verify repository visibility and branch protection in GitHub settings separately; neither a local
gate nor the checked-in files establish those settings. Projects and durable evidence/ledger
publication remain unavailable unless their exact tools and sinks pass preflight.

## Suggested Live Demo

1. Run `preflight-github-delivery` and declare local or connected mode.
2. Open the store and choose a bounded issue from the backlog document or connected Project.
3. Produce numbered acceptance criteria, non-goals, and test mapping.
4. Research a .NET API through Microsoft Learn MCP.
5. Let the delivery orchestrator delegate backend, Blazor, and test work.
6. Ask Rubber Duck to challenge the design, then run test and threat reviewers in parallel.
7. Run the deterministic quality gate twice and compare its canonical hash.
8. Demonstrate the ledger independence invariant; publish evidence only when a connected sink exists.
9. Run guardrail decision fixtures and state that they do not prove host wiring or branch protection.
10. In connected mode, stop at the green pull request for a human merge; otherwise show dry-run
  Project/PR deltas and the missing capabilities.

High-value demo issues are listed in [PLAN.md](PLAN.md) and
[docs/demo/coffee-store-backlog.md](docs/demo/coffee-store-backlog.md).

## Documentation

- [PLAN.md](PLAN.md) — product boundaries, requirements, delivery phases, and demo backlog
- [Coffee store specification](docs/specs/spec-005-coffee-store.md)
- [MCP configuration](docs/mcp-configuration.md)
- [Original gate and guardrail specifications](docs/specs/)