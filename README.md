# Wardqueue

**No AI agent touches production until a human clears the queue.**

Atlassian Forge app for [Codegeist 2026](https://codegeist2026.devpost.com/).

| | |
|---|---|
| Category | Apps for Software Teams |
| Bonus prize target | Best app with Atlassian MCP (+ Best Agents) |
| Website | [wardqueue.xyz](https://wardqueue.xyz) |
| Deadline | Dec 22, 2026, 12:00 PM PT (9:00 PM WAT) |

![architecture](docs/diagrams/wardqueue-1-architecture.png)

## What it does
Wardqueue is an approval queue in Jira for actions requested by AI agents. Teams decide what an agent can do alone, and what must wait for a person.

1. Set policies and freeze windows in the Wardqueue admin page.
2. Connect an agent to the app's MCP endpoint. Setup has settings for Claude Code, Cursor and Rovo Dev, and a button that sends a test request.
3. Each request gets a risk score with the reasons behind it. Risky ones wait in the queue.
4. A person approves or denies the request. An approved action runs, and every step is kept in the audit log.

It also has a Jira issue panel, a policy simulator, an agent directory, and a Ward agent for Rovo.

## Start here
1. [docs/PLAN.md](docs/PLAN.md): full product and build plan
2. [docs/milestones.md](docs/milestones.md): original milestone plan, M0–M6
3. [AGENTS.md](AGENTS.md): rules for coding agents (and humans)
4. [docs/forge-facts.md](docs/forge-facts.md): platform facts and spike results

## Docs
| File | What's in it |
|---|---|
| [PLAN.md](docs/PLAN.md) | Everything: problem, features, architecture, roles, delegation, milestones, risks |
| [milestones.md](docs/milestones.md) | M0–M6 exit criteria |
| [data-model.md](docs/data-model.md) | Entities, fields, status machines |
| [data-contract.md](docs/data-contract.md) | Resolver and action schemas |
| [screens.md](docs/screens.md) | Screen list and UX principles |
| [design-spec.md](docs/design-spec.md) | Tokens, components, states (Designer) |
| [risk-model.md](docs/risk-model.md) | Spec |
| [checklists.md](docs/checklists.md) | Build, security, QA, Devpost checklists |
| [diagrams/](docs/diagrams) | PNGs + Mermaid sources |

## Status
- [x] M0 Setup: the Forge app is registered and running in Jira
- [x] M1 Core backend: MCP tools, risk scoring, policies and audit log
- [x] M2 Core UI: approval queue, request details, issue panel and admin page
- [x] M3 End-to-end flow: a Jira comment request is held, approved, carried out and logged
- [x] M4 Differentiators: policy templates, request simulator, freeze windows and agent setup
- [ ] M5 Polish, QA, install link: in production with an install link, final QA checklist still open
- [ ] M6 Video, landing page, submission: website live, submission in progress

Merging Bitbucket pull requests is not available in this version. The merge check is in the code but switched off, because it needs a connected Bitbucket workspace.

## Getting started
You need Node.js 20 or later, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), and an Atlassian site with Jira and Confluence.

Build and check the app:

```sh
npm ci
npm run typecheck && npm test
for app in queue-ui admin-ui; do npm ci --prefix static/$app && npm run build --prefix static/$app; done
```

To run your own copy, register it first. This puts your own app ID in `manifest.yml`. Then deploy and install it:

```sh
forge register
forge deploy
forge install
```

## Team
Per Crucem: Martins (backend and DevOps), Siri (frontend, web and app) and Josh (UI/UX design).
