# Wardqueue

**No AI agent touches production until a human clears the queue.**

Atlassian Forge app for [Codegeist 2026](https://codegeist2026.devpost.com/).

| | |
|---|---|
| Category | Apps for Software Teams |
| Bonus prize target | Best app with Atlassian MCP (+ Best Agents) |
| Website | [wardqueue.xyz](https://wardqueue.xyz) |
| Deadline | Dec 22, 2026, 12:00 PM PT (9:00 PM WAT) |

## What it does
Wardqueue is an approval queue in Jira for actions requested by AI agents. Teams decide what an agent can do alone, and what must wait for a person.

1. Set policies and freeze windows in the Wardqueue admin page.
2. Connect an agent to the app's MCP endpoint. Setup has settings for Claude Code, Cursor and Rovo Dev, and a button that sends a test request.
3. Each request gets a risk score with the reasons behind it. Risky ones wait in the queue.
4. A person approves or denies the request. An approved action runs, and every step is kept in the audit log.

It also has a Jira issue panel, a policy simulator, an agent directory, and a Ward agent for Rovo.

## Docs
| File | What's in it |
|---|---|
| [OVERVIEW.md](docs/OVERVIEW.md) | Start here: what the app does, how it works, and its limits |
| [screens.md](docs/screens.md) | Every screen and where to find it |
| [risk-model.md](docs/risk-model.md) | Risk score, policies, templates and freeze windows |
| [data-model.md](docs/data-model.md) | What is stored |
| [data-contract.md](docs/data-contract.md) | MCP tools, Rovo actions and backend calls |
| [design-spec.md](docs/design-spec.md) | Design rules and styles |
| [forge-facts.md](docs/forge-facts.md) | Platform rules and current setup |
| [milestones.md](docs/milestones.md) | What is done and what is open |
| [checklists.md](docs/checklists.md) | Build, security, QA and submission checks |
| [AGENTS.md](AGENTS.md) | Rules for coding agents and people working on the code |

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
