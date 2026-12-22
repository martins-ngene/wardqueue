# Wardqueue: How It Works

**No AI agent touches production until a human clears the queue.**

Wardqueue is an Atlassian Forge app for Jira. AI agents ask Wardqueue to do something instead of doing it themselves. Safe requests run at once, risky ones wait for a person, and every step is recorded. This page describes the app as it is built today.

## The problem

AI agents can now change work items, resolve incidents and start deployments. Teams have to choose between giving an agent a person's full access and blocking it completely. Neither choice takes into account what is happening at that moment, such as an open incident or a change freeze.

## Who it is for

| Person | What Wardqueue gives them |
|---|---|
| Engineering lead | Clear rules for what an agent may do alone |
| Platform or DevOps engineer | Freeze windows that are applied automatically |
| Security or compliance | A record of every request, decision and result |
| Developer | An agent that can keep working, with a stop only for risky actions |

## The main flow

1. **Ask.** An agent calls `request-action` with the action, the target and a reason.
2. **Score.** Wardqueue gives the request a risk score from 0 to 100 and lists the reasons.
3. **Decide.** Policies and freeze windows are applied. The request is allowed, sent to a person, or blocked with an explanation.
4. **Approve.** The approver sees it in the Wardqueue page or on the Jira work item. If the request is linked to a work item, Wardqueue also adds a comment there that mentions the approver.
5. **Run.** After approval, Wardqueue performs the action itself. It first checks that the request hasn't changed since it was submitted.
6. **Record.** Every step goes into the audit log.

A request that nobody decides expires after 4 hours.

## Architecture

```mermaid
flowchart LR
  AGENT["AI agent<br/>Claude Code, Cursor, Rovo Dev"]
  MCP["Atlassian MCP endpoint"]
  TEST["Send test request<br/>on the Setup page"]
  subgraph APP["Wardqueue on Forge"]
    TOOLS["Request tools"]
    CTX["Live context<br/>priority, incidents, team"]
    SCORE["Risk score<br/>9 signals"]
    POL["Policies and<br/>freeze windows"]
    QUEUE["Approval queue"]
    EXEC["Runs the action<br/>once"]
    AUDIT["Audit log"]
    KVS[("Forge KVS")]
  end
  HUMAN(["A person decides"])
  JIRA["Jira"]
  AGENT --> MCP --> TOOLS
  TEST --> TOOLS
  TOOLS --> CTX --> SCORE --> POL
  POL -->|allowed| EXEC
  POL -->|needs approval| QUEUE --> HUMAN -->|approved| EXEC
  POL -->|blocked| AUDIT
  EXEC --> JIRA
  EXEC --> AUDIT
  AUDIT --> KVS
  QUEUE --> KVS
```

### Forge modules

| Module | Key | What it is |
|---|---|---|
| `rovo:mcp` | `wardqueue-mcp` | Offers the four request tools to outside agents |
| `action` | `request-action`, `get-request-status`, `list-my-requests`, `explain-policy` | The four request tools |
| `rovo:agent` | `ward-agent` | Ward, the agent for approvers in Rovo Chat |
| `action` | `list-pending-approvals`, `explain-blocked-request`, `rovo-decide-request` | The actions Ward can use |
| `jira:globalPage` | `approval-queue` | Wardqueue: approval queue, audit log and agent directory |
| `jira:issuePanel` | `issue-requests` | Wardqueue Requests: the requests for one work item |
| `jira:adminPage` | `wardqueue-admin` | Wardqueue Policies & Setup |
| `jira:workflowValidator` | `require-clearance` | Blocks a transition that has an uncleared agent request |
| `scheduledTrigger` | `expire-requests` | Expires old requests, every five minutes |

### Code map

| Folder | What it does |
|---|---|
| `src/mcp/` | Request tools and Ward's actions |
| `src/policy/` | Risk score, policies, freeze windows and templates |
| `src/context/` | Reads Jira, incidents and teams, and chooses the approver |
| `src/execution/` | Runs approved actions, expires old requests, and the workflow validator |
| `src/audit/` | Audit log, request copies and CSV export |
| `src/storage/` | Storage and status rules |
| `src/resolvers/` | The calls between the screens and the backend |
| `static/` | The queue page, issue panel and admin page |
| `site/` | The wardqueue.xyz website |

## What an agent can ask for

| Action | Available in this version |
|---|---|
| Add a comment to a work item | Yes |
| Change fields on a work item | Yes |
| Move a work item to another status | Yes |
| Assign a work item | Yes |
| Resolve an incident | Yes. It always needs a person's approval, unless a policy says otherwise |
| Merge a Bitbucket pull request | No. It can be scored, but not run |
| Start a Bitbucket pipeline | No. It can be scored, but not run |

## Who approves

Wardqueue looks for an approver in this order, depending on the policy: the person named in the policy, the owning team's lead or another member from the Teamwork Graph, the Jira project lead, then the component lead. If nobody is found, the request waits in the queue without an assigned approver.

- The assigned approver, a project admin or a Jira admin can decide.
- If there is no assigned approver, anyone who can browse the project can decide.
- For high-risk requests, the person whose account the agent uses can't approve.

## Security and trust

- An action runs only when its status is **approved** or **auto-allowed**.
- Each action has a key that stops it from running twice.
- A SHA-256 fingerprint of the request is checked before it runs.
- Audit events are only ever added. Each one includes the fingerprint of the one before it, so a change to the history can be detected.
- An admin can revoke an agent, which stops its requests from running.
- The app declares no external network access.

## What is not in this version

- **Bitbucket.** No Bitbucket workspace is connected, so merges and pipelines can't run. The merge check is written, but switched off in `manifest.yml`.
- **A confirmed run from an outside agent.** Setup gives connection details for Claude Code, Cursor and Rovo Dev, and outside access to Atlassian's MCP endpoint is in Preview. The demo used the **Send test request** button, which goes through the same request code.
- **A live check of Ward in Rovo Chat.** The agent and its actions are deployed with the app, but this check is still open.

## More detail

- [risk-model.md](risk-model.md): the risk score, policies and freeze windows
- [data-model.md](data-model.md): what is stored
- [data-contract.md](data-contract.md): every tool and backend call
- [screens.md](screens.md): every screen
- [milestones.md](milestones.md): what is done and what is open
