# AGENTS.md: Wardqueue

Read this file first in every agent session. Then read the docs it points to before writing code.

## Product in one paragraph
**Wardqueue**: No AI agent touches production until a human clears the queue. Built on Atlassian Forge for Codegeist 2026 (Apps for Software Teams; bonus: Best app with Atlassian MCP (+ Best Agents)). Full plan: [docs/PLAN.md](docs/PLAN.md).

## Read before coding
- [docs/forge-facts.md](docs/forge-facts.md): platform facts and spike results (**mandatory**)
- [docs/data-contract.md](docs/data-contract.md): resolver and action schemas
- [docs/data-model.md](docs/data-model.md): entities and status machines
- [docs/risk-model.md](docs/risk-model.md)
- [docs/design-spec.md](docs/design-spec.md) and [docs/screens.md](docs/screens.md): for UI work

## Tooling
- Connect to the **Forge MCP Server**: `https://mcp.atlassian.com/v1/forge/mcp`. Use it for any question about modules, manifest syntax, scopes or APIs. Never guess module names.
- Commands: `forge lint`, `forge deploy`, `forge install --upgrade`, `forge tunnel` (fill in the test command once the project is created).

## Folder ownership (lanes)
Agents change files only in their lane's folder (plus tests). `manifest.yml` and `docs/*` are edited by humans only.

| Folder | Purpose |
|---|---|
| `src/mcp/` | Lane A: MCP tool handlers (Forge actions exposed via rovo:mcp) |
| `src/policy/` | Lane B: policy evaluation + risk scoring (pure functions) |
| `src/context/` | Lane C: context fetchers (Jira, JSM, Teamwork Graph asUser) |
| `src/execution/` | Lane D: executors per action type, idempotency |
| `src/audit/` | Lane D: append-only audit writer |
| `static/queue-ui/` | Lane E: Approval Queue, Detail drawer, Issue panel (Custom UI) |
| `static/admin-ui/` | Lane E: Policies, Freeze windows, Setup & Connect (Custom UI) |
| `site/` | Lane F: wardqueue.xyz landing + docs |
| `scripts/` | Seed and utility scripts |


**Rule:** **agents write the code, humans own the decisions and the review.**

## What agents do and what humans keep

| Delegate to agents | Keep with humans |
|---|---|
| Forge scaffolding, manifest entries from a spec | Manifest **scopes and permissions** (security-critical) |
| Resolver functions from the data contract | Risk weights and policy semantics |
| Forge SQL schema and migrations from the data model | The decision to auto-allow anything |
| Unit tests for the scoring engine (table-driven) | Execution engine review (it acts in production) |
| Custom UI components from DS specs | Final visual polish and UX copy |
| Seed scripts for demo data | Demo script and video |
| CSV export, filters, pagination | Persisted TWG query design and registration |
| Setup-page config snippets | Devpost text and judging narrative |
| Landing page from the design | Submission and install-link testing |


## Review gates (a human must check before merging)

- [ ] Manifest scopes: only the scopes the feature needs; no new scopes without a BE sign-off.
- [ ] Every Jira or Bitbucket write goes through the execution engine with an idempotency key.
- [ ] No action runs before its status is `approved` or `auto_allowed` (check the code path).
- [ ] Teamwork Graph calls run `asUser` only, and never inside scheduled triggers.
- [ ] Errors returned to agents are structured and never leak stack traces.
- [ ] No hardcoded IDs, account IDs, site URLs or demo data outside fixtures.
- [ ] UI states: loading, empty, error, permission-denied.
- [ ] Tests pass; `forge lint` is clean.

## Known agent pitfalls on Forge

- Inventing module names or using old ones. Make them check the Forge MCP Server.
- Calling `fetch` to arbitrary URLs. Forge blocks egress unless it is declared, and egress affects "Runs on Atlassian" eligibility.
- Using Node APIs or packages that don't work in the Forge runtime, or long synchronous work that hits invocation time limits. Use async events for slow jobs.
- Sending raw Cypher to the Teamwork Graph. It is rejected for new apps.
- Calling the Teamwork Graph `asApp`. It is not supported.
- Generating "demo mode" branches that return fake data. Judges penalise hardcoded demos.
- Changing scopes without redeploying and running `forge install --upgrade`. Scope changes are major version changes.

---

