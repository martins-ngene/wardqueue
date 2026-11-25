# Wardqueue: Product & Build Plan

**No AI agent touches production until a human clears the queue.**

| Item | Detail |
|---|---|
| Hackathon | Atlassian Codegeist 2026 (codegeist2026.devpost.com) |
| Category | Apps for Software Teams |
| Bonus prize target | Best app with Atlassian MCP (primary). Also enter: Best Agents |
| Domain | wardqueue.xyz |
| Platform | Atlassian Forge (Runs on Atlassian), Jira + Bitbucket + Rovo |
| Team | Backend Lead (BE), Frontend Engineer (FE), Designer (DS), plus coding agents |
| Hard deadline | Dec 22, 2026, 12:00 PM PT (9:00 PM WAT). No edits after this. |
| Document status | v1.0, Nov 25, 2026 |

**Google Docs:** the same file pastes into Google Docs. turn on Tools → Preferences → "Enable Markdown", then use Edit → "Paste from Markdown". Diagrams are in docs/diagrams/.

---

## 1. The Problem

AI coding agents (Claude Code, Cursor, Rovo Dev, Copilot) no longer just write code. They now act directly inside Jira and Bitbucket: they merge pull requests, move work items to Done, resolve incidents, and trigger deployment pipelines.

Teams today have only two settings:

- **Full trust:** the agent gets a human's permissions and can do anything that human can. A single bad merge during an incident or a change freeze becomes a production outage.
- **No trust:** the agent is blocked from acting, so the team loses most of the productivity gain.

Nothing in between understands context. Merging a docs typo on a Tuesday afternoon is not the same as merging to main during an active P1 incident. Current permission systems treat them identically.

## 2. The Solution

Wardqueue is a context-aware approval gate for AI agents, built on Forge and exposed as MCP tools.

1. Agents request privileged actions through Wardqueue's MCP tools instead of calling Jira or Bitbucket directly.
2. Wardqueue scores each request using live Atlassian context: open incidents, change freezes, target branch, work item priority, service owners from the Teamwork Graph, and the agent's track record.
3. Low-risk actions run immediately. Medium and high-risk actions wait in a queue for the right human approver. Policy violations are denied with an explanation.
4. On approval, Wardqueue performs the action itself, so it is guaranteed to match what was approved. Every step is written to an audit log.
5. Enforcement hooks (a Jira workflow validator and a Bitbucket merge check) block agents that try to bypass the queue.

**One-line pitch for judges:** "Wardqueue gives AI agents a safe way into your Atlassian workspace. It works like a change-advisory board that runs in seconds and knows the context of every request."

## 3. Target Users

| Persona | Pain | What Wardqueue gives them |
|---|---|---|
| Engineering lead | Afraid to let agents merge or deploy | Safe autonomy with clear rules |
| Platform / DevOps engineer | Agents trigger pipelines during freezes | Freeze windows and blocking enforced automatically |
| Security / compliance | No audit trail of what agents did | An audit log of every request, decision and execution, exportable |
| Individual developer | Babysitting their agent's every step | Low-risk work flows on its own; only risky actions need a click |

## 4. Why This Wins

| Judging criterion (20% each) | How Wardqueue scores |
|---|---|
| Technological implementation | Real MCP tools via `rovo:mcp`, a real policy engine, real execution with idempotency, Teamwork Graph context, enforcement hooks. Nothing is hardcoded. |
| Design | One clear flow (request → queue → approve → executed) with polished Custom UI inside Jira |
| Potential impact | Governing AI agents is one of the most urgent problems for software teams in 2026 |
| Innovation | Agent governance based on context and risk, not static permissions |
| Presentation | The demo is easy to follow: an agent is blocked during an incident, approved, and the action runs |

---

## 5. Architecture

![wardqueue-1-architecture.png](diagrams/wardqueue-1-architecture.png)

**Simplified text version:**

```
 AI agent (Claude Code / Cursor / Rovo Dev)
        |  MCP call: request_action(...)
        v
 Atlassian MCP endpoint: mcp.atlassian.com/forge/<appId>
        |  (rovo:mcp module exposes Forge actions as tools)
        v
 +--------------------- Wardqueue (Forge) ----------------------+
 |  MCP tools --> Policy engine --> Risk scorer <-- Context      |
 |                   |       |                     (Jira, TWG,  |
 |              low risk   needs approval           JSM, BB)    |
 |                   |       v                                  |
 |                   |   Approver router --> Queue UI --> Human |
 |                   v                          |    approve     |
 |            Execution engine <---------------+                |
 |                   |                                          |
 |              Audit log  <-->  Forge SQL / KVS                |
 +--------------------------------------------------------------+
        |  enforcement: Jira workflow validator, Bitbucket merge check
        v
 Jira / Bitbucket (the action runs only after it is cleared)
```

### 5.1 Forge modules (planned manifest)

| Module | Key | Purpose |
|---|---|---|
| `rovo:mcp` | `wardqueue-mcp` | Exposes Wardqueue actions as MCP tools for external agents |
| `action` | `request-action` | Submit a privileged action for evaluation |
| `action` | `get-request-status` | The agent polls for a decision or result |
| `action` | `list-my-requests` | The agent or user lists recent requests |
| `action` | `explain-policy` | The agent asks "what would happen if I did X?" (dry run) |
| `rovo:agent` | `ward-agent` | "Ward" agent in Rovo chat for approvers |
| `jira:globalPage` | `approval-queue` | S1 Approval Queue, Audit Log, Agent Directory |
| `jira:issuePanel` | `issue-requests` | S3 requests linked to the current work item |
| `jira:adminPage` | `wardqueue-admin` | S4 Policies, S5 Freeze Windows, S8 Setup |
| `jira:workflowValidator` | `require-clearance` | Blocks transitions that an agent made without approval (stretch, see spikes) |
| Bitbucket merge check | `wardqueue-merge-check` | Blocks merging agent-authored PRs without approval (stretch, see spikes) |
| `scheduledTrigger` | `expire-requests` | Expires stale pending requests and sends SLA reminders |
| `function` / resolvers | various | Backend logic |

**Important platform facts (checked Nov 25, 2026):**

- `rovo:mcp` turns Forge `action` modules into MCP tools. Each installed app exposes its tools at `https://mcp.atlassian.com/forge/<appId>`. Access for external MCP clients is in Preview.
- The Teamwork Graph API is GraphQL, read-only, and in Preview. It **always runs as the current user** (`api.asUser().requestTeamworkGraph()` in the backend, or `requestTeamworkGraph()` from `@forge/bridge` in the UI). It cannot be called as the app.
- New apps **cannot send raw Cypher**. Use curated queries (no registration, at most 25 rows per page) or persisted Cypher queries (registered ahead of time, then called by key).
- Teamwork Graph scopes follow the pattern `read:graph:<object>:<product>`, for example `read:graph:issue:jira`.

### 5.2 Risk scoring model

The score is deterministic and explainable: the sum of the weighted signals, capped at 100. Every signal is stored with its evidence link, so approvers can see exactly why a request scored what it did.

| Signal | Source | Weight | Example |
|---|---|---|---|
| Target is a protected branch (main/release) | Request payload, repo settings | +25 | Merge to `main` |
| Active P1/P2 incident on the same service or team | JSM / Jira incident issues | +30 | INC-88 open, P1 |
| Inside a freeze window | Wardqueue freeze windows | +40 (or deny via policy) | Friday 16:00 – Monday 08:00 |
| Work item priority Highest/High | Jira | +10 | PAY-231 is High |
| Action is irreversible (delete, force-push, resolve incident) | Action type | +20 | `jira.delete_issue` |
| Agent approval rate below 80% (last 20 requests) | Agent profile | +10 | New or unreliable agent |
| Requester is not on the owning team | Teamwork Graph (team membership) | +10 | Agent sponsor outside the team |
| Large change (diff size or many fields changed) | Payload | +5 to +15 | 1,200-line PR |
| Low-risk action type (comment, label, link) | Action type | −20 | Add a comment |

**Bands:** 0–29 = auto-allow; 30–69 = approval by 1 approver; 70–100 = approval by the owner or project lead; any policy `deny` = blocked, whatever the score.

### 5.3 Supported actions (MVP)

| Action type | Executes via | Default policy |
|---|---|---|
| `jira.comment` | Jira REST | Auto-allow |
| `jira.update_fields` | Jira REST | Score-based |
| `jira.transition` | Jira REST (transitions) | Score-based; transitions to Done/Closed need approval |
| `jira.assign` | Jira REST | Auto-allow |
| `bitbucket.merge_pr` | Bitbucket REST | Approval if the target is a protected branch |
| `bitbucket.trigger_pipeline` | Bitbucket REST | Approval for production environments |
| `jsm.resolve_incident` (stretch) | JSM REST | Always needs approval |

---

## 6. Features

### 6.1 Must-have (MVP, needed for submission)

| ID | Feature | Description | Owner |
|---|---|---|---|
| F1 | MCP tool surface | 4 tools (`request_action`, `get_request_status`, `list_my_requests`, `explain_policy`) with strict JSON schemas and helpful error messages for agents | BE |
| F2 | Risk scoring engine | Weighted signals (5.2), stored per request, deterministic and unit-tested | BE |
| F3 | Context collector | Fetches Jira issue, open incidents, freeze windows, owner team (TWG curated queries), agent history | BE |
| F4 | Approval Queue page | List of pending, mine and all requests, filters, SLA timer, risk badge, bulk approve for low-risk items | FE + DS |
| F5 | Request Detail drawer | Risk breakdown bar, evidence links, payload preview ("what will change"), approve/deny with note | FE + DS |
| F6 | Issue panel | Agent requests on this work item, with inline approve | FE |
| F7 | Approver routing | Owner team via TWG → project lead → fallback approver; @mention notification on the work item | BE |
| F8 | Execution engine | Runs the approved action as the app, with an idempotency key; result stored and returned to the agent | BE |
| F9 | Audit log | Append-only event log, timeline UI, CSV export | BE + FE |
| F10 | Policies admin | Rules table (scope, action, condition, effect), 3 templates ("Strict", "Balanced", "Startup"), "test a request" simulator | FE + BE |
| F11 | Freeze windows | One-off and recurring windows per project | FE + BE |
| F12 | Setup & Connect page | Copyable MCP URL, ready-made config snippets for Claude Code, Cursor and Rovo Dev, connection health check | FE + DS |
| F13 | Request expiry | Pending requests expire after the configured time (default 4h); the agent is told | BE |

### 6.2 Should-have (strong differentiators, build after M3)

| ID | Feature | Description |
|---|---|---|
| F14 | "Ward" Rovo agent | "What's waiting for my approval?", "Why was WQ-17 blocked?", "Approve WQ-17" (asks for confirmation) |
| F15 | Agent Directory | Every agent, its sponsor (the human who connected it), request volume, approval rate, revoke button |
| F16 | Jira workflow validator | Blocks a transition that an agent made outside Wardqueue |
| F17 | Bitbucket merge check | Blocks merging an agent-authored PR until Wardqueue approves it |
| F18 | Agent trust score | The agent's approval rate feeds back into its risk score, so trust is earned over time |

### 6.3 Stretch (only if ahead)

- Dashboard of agent activity metrics (requests per day, time to approve, percentage auto-allowed).
- Approval quorum (2 approvers for a score of 90 or more).
- "Ask the agent" button: the approver sends a question back to the agent through the request status.
- Slack or Teams notifications. Skip unless everything else is done.

### 6.4 Explicitly out of scope

- Building our own MCP server outside Forge. Use `rovo:mcp` only, because it is what the bonus prize asks for.
- Calling the Teamwork Graph from scheduled jobs (it can't run as the app).
- Hardcoded demo data in production code paths.

---

## 7. Main User Flow

![wardqueue-2-flow.png](diagrams/wardqueue-2-flow.png)

**Steps in words:**

1. Claude Code is working on PAY-231 and wants to merge PR #42 into `main`. It calls `request_action` through the Wardqueue MCP endpoint, with a reason.
2. Wardqueue collects context: incident INC-88 (P1) is open for the Payments team, the target is `main`, and PAY-231 is High priority.
3. The risk score is 78 (HIGH), so the request needs the owner's approval. It is saved as WQ-17, and the Payments team lead is mentioned on PAY-231.
4. Claude Code receives `{status: "pending", id: "WQ-17", retryAfterSeconds: 60}` and keeps polling.
5. The team lead opens the Approval Queue, reads the risk breakdown and evidence, and approves with a note.
6. The execution engine merges the PR and stores the merge commit.
7. Claude Code's next poll returns `executed` with the result. Every step is in the audit log.

---

## 8. Data Model

![wardqueue-3-data-model.png](diagrams/wardqueue-3-data-model.png)

| Entity | Purpose | Key fields |
|---|---|---|
| AgentProfile | One record per connected agent | agent_id, client, sponsor_account_id, approval_rate |
| AgentRequest | One record per action request | id (WQ-n), action_type, target_ref, payload, status, risk_score, risk_band, idempotency_key |
| RiskSignal | Why a request scored what it did | signal, weight, observed_value, contribution, evidence_url |
| Policy | Admin-defined rules | scope, action_type, conditions, effect, approver_strategy |
| FreezeWindow | Times when risky actions are blocked | scope, starts_at, ends_at, reason |
| AuditEvent | Append-only history | request_id, event_type, actor, at, details |

**Request status machine:**

```
 pending --approve--> approved --execute--> executed
    |                     \--fail--> failed (retry allowed once)
    |--deny--> denied
    |--timeout--> expired
 (score < 30 or policy allow) --> auto_allowed --execute--> executed
 (policy deny) --> denied (blocked)
```

**Storage choice:** Forge SQL for requests, signals and audit, because you need relational queries and filters. Use Forge KVS for settings. Confirm Forge SQL's current availability and limits in the M0 spike. If it is a blocker, use Custom Entities in KVS with indexes on status, approver and created_at.

---

## 9. Screens & UX (for DS and FE)

![wardqueue-4-screens.png](diagrams/wardqueue-4-screens.png)

| Screen | Module | Key elements | Priority |
|---|---|---|---|
| S1 Approval Queue | jira:globalPage | Tabs: Needs my approval, All pending, History. Columns: ID, agent, action, target, risk badge, age/SLA, approver. Bulk approve for low risk | Must |
| S2 Request Detail drawer | in S1 / S3 | Risk score gauge, signal breakdown bars with evidence links, payload preview (diff / "will transition PAY-231 → Done"), Approve / Deny + note | Must |
| S3 Issue Panel | jira:issuePanel | Compact list of requests for this work item, status chips, inline approve | Must |
| S4 Policies | jira:adminPage | Rules table, add-rule form, templates, "Test a request" simulator | Must |
| S5 Freeze Windows | jira:adminPage | List + simple calendar, recurring rule builder | Must |
| S6 Audit Log | jira:globalPage tab | Timeline, filters, CSV export | Must |
| S7 Agent Directory | jira:globalPage tab | Agent cards: client, sponsor, approval rate, last seen, revoke | Should |
| S8 Setup & Connect | jira:adminPage | MCP URL copy, per-client config snippets, "Send test request" button | Must |

**Design principles:**

- Match the Atlassian Design System (tokens, typography, spacing) so the app looks native.
- Risk colours: green 0–29, yellow 30–69, red 70–100, grey for blocked. Always pair a colour with a text label for accessibility.
- Every pending request answers three questions at a glance: **What** will happen, **why** it's risky, **who** asked.
- Empty states teach. For example, an empty queue says: "No agents have asked for anything yet. Connect one in Setup."
- Design loading, error, expired and "already decided by someone else" states for every screen.

---

## 10. Roles & Responsibilities

| Area | Backend Lead (BE) | Frontend Engineer (FE) | Designer (DS) |
|---|---|---|---|
| Architecture & manifest | Owns | Reviews | — |
| MCP tools, policy, scoring, execution | Owns | — | — |
| TWG queries & persisted query registration | Owns | Consumes via resolvers | — |
| Data contract (resolver API + types) | Co-owns | Co-owns | Reviews naming in UI |
| Custom UI screens | Reviews | Owns | Reviews pixel quality |
| Design system, screens, states | — | Reviews feasibility | Owns |
| Setup page snippets & docs | Writes content | Builds | Designs |
| Demo data seeding | Owns | Helps | — |
| Landing page wardqueue.xyz | Deploys | Builds | Designs |
| Video | Records technical parts | Records UI parts | Owns storyboard + edit |
| Devpost write-up | Owns | Reviews | Provides visuals |

**Working agreements:**

- One repo, `main` always deployable to the dev environment.
- Each person runs their own coding agents. Agents work in separate folders (see 11.3) so they don't overwrite each other.
- Daily 15-minute sync: milestone status, blockers, decisions.
- Any decision that changes the data contract is announced in the team channel and recorded in `docs/data-contract.md` before code changes.

---

## 11. Agent Delegation Plan

This section is the team's playbook for using coding agents. The rule: **agents write the code, humans own the decisions and the review.**

### 11.1 What agents do and what humans keep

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

### 11.2 Context files every agent reads first

Create these in M0 and keep them current:

| File | Contents |
|---|---|
| `AGENTS.md` (and `CLAUDE.md` pointing to it) | Product summary, folder ownership, coding rules, "never do" list, how to run, deploy and test |
| `docs/data-contract.md` | Every resolver and action: name, input schema, output schema, errors |
| `docs/data-model.md` | Tables and fields (section 8) |
| `docs/risk-model.md` | Signals, weights, bands (section 5.2) |
| `docs/design-spec.md` | Tokens, components, screen specs, states (from DS) |
| `docs/forge-facts.md` | The platform facts in 5.1 plus anything found in the spikes |

**Connect every coding agent to the Forge MCP Server** (`https://mcp.atlassian.com/v1/forge/mcp`). It gives agents current Forge docs, module catalogues and manifest guidance, which cuts down on made-up module names.

### 11.3 Parallel lanes (folder ownership)

| Lane | Folder | Human owner | Agent tasks |
|---|---|---|---|
| A: MCP + actions | `src/mcp/` | BE | Action handlers, input validation, agent-friendly errors |
| B: Policy + scoring | `src/policy/` | BE | Rules evaluator, scorer, unit tests |
| C: Context | `src/context/` | BE | Jira, JSM and TWG fetchers, caching |
| D: Execution + audit | `src/execution/`, `src/audit/` | BE | Executors per action type, idempotency, audit writer |
| E: UI | `static/queue-ui/`, `static/admin-ui/` | FE | Screens, components, bridge calls |
| F: Landing | `site/` | FE/DS | Landing page, docs pages |

Agents may only change files in their lane's folder, plus tests. Shared files (`manifest.yml`, `docs/*`) are edited by humans only.

### 11.4 Ready-to-use prompts

**Prompt: MCP action handler (Lane A)**

```
Read AGENTS.md, docs/data-contract.md and docs/forge-facts.md.
Implement the Forge action handler for `request_action` in src/mcp/requestAction.ts.
- Validate input against the schema in docs/data-contract.md; on invalid input return
  a structured error the calling AI agent can act on (field, problem, example).
- Call evaluateRequest() from src/policy (do not implement scoring here).
- Persist via src/audit/writeEvent and the requests repository.
- Return {status, id, riskScore, riskBand, retryAfterSeconds, message}.
- No network calls except through existing context modules. No hardcoded data.
Write unit tests with mocked dependencies. Use the Forge MCP Server for any Forge API questions.
```

**Prompt: Risk scorer (Lane B)**

```
Implement src/policy/score.ts exactly per docs/risk-model.md.
Pure function: score(context, request) -> {score, band, signals[]}.
Each signal includes weight, observedValue, contribution, evidenceUrl.
Cap at 100, floor at 0. Policy "deny" overrides score.
Write table-driven tests covering every signal and every band boundary (29/30, 69/70).
```

**Prompt: Approval Queue screen (Lane E)**

```
Read docs/design-spec.md (screen S1 and S2) and docs/data-contract.md.
Build the Approval Queue in static/queue-ui using React + Atlassian Design System components.
Data only via @forge/bridge invoke() calls listed in the data contract.
Implement loading, empty, error and "already decided" states.
Risk badge: colour + text label. Keyboard accessible. No mock data in production build;
put fixtures in src/__fixtures__ and use them only in Storybook/tests.
```

**Prompt: Demo seed script**

```
Write scripts/seed-demo.ts that creates, in the dev site via REST:
project PAY with 12 work items, incident INC-88 (P1, Payments team),
a freeze window for Friday 16:00 to Monday 08:00, and 3 agent profiles.
Idempotent: running twice must not duplicate. Print a summary table at the end.
```

### 11.5 Review gates (a human must check before merging)

- [ ] Manifest scopes: only the scopes the feature needs; no new scopes without a BE sign-off.
- [ ] Every Jira or Bitbucket write goes through the execution engine with an idempotency key.
- [ ] No action runs before its status is `approved` or `auto_allowed` (check the code path).
- [ ] Teamwork Graph calls run `asUser` only, and never inside scheduled triggers.
- [ ] Errors returned to agents are structured and never leak stack traces.
- [ ] No hardcoded IDs, account IDs, site URLs or demo data outside fixtures.
- [ ] UI states: loading, empty, error, permission-denied.
- [ ] Tests pass; `forge lint` is clean.

### 11.6 Known agent pitfalls on Forge

- Inventing module names or using old ones. Make them check the Forge MCP Server.
- Calling `fetch` to arbitrary URLs. Forge blocks egress unless it is declared, and egress affects "Runs on Atlassian" eligibility.
- Using Node APIs or packages that don't work in the Forge runtime, or long synchronous work that hits invocation time limits. Use async events for slow jobs.
- Sending raw Cypher to the Teamwork Graph. It is rejected for new apps.
- Calling the Teamwork Graph `asApp`. It is not supported.
- Generating "demo mode" branches that return fake data. Judges penalise hardcoded demos.
- Changing scopes without redeploying and running `forge install --upgrade`. Scope changes are major version changes.

---

## 12. Milestones

Each person sets their own target dates. The only fixed date is the submission deadline. A milestone is done only when **every** exit criterion is ticked.

![wardqueue-5-milestones.png](diagrams/wardqueue-5-milestones.png)

### M0: Setup, spikes & shared foundation

- **Owners:** All
- **Depends on:** nothing
- **Target date:** ________

**Exit criteria:**

- [ ] Developer site(s) created; Jira Software + JSM + Bitbucket workspace connected
- [ ] Forge app created, deployed and installed on the dev site; "hello" tool reachable via `rovo:mcp` from Claude Code or Cursor
- [ ] Spike 1: an external MCP client can call a Forge action tool end to end (Preview access confirmed)
- [ ] Spike 2: TWG curated query works from a resolver as the user (for example, the user's team or team members)
- [ ] Spike 3: Forge SQL available on the dev site (or fallback to KVS decided)
- [ ] Spike 4: can a Forge app add a Bitbucket merge check and a Jira workflow validator in the same app? Write down the answer in `docs/forge-facts.md`
- [ ] Repo created with lanes, `AGENTS.md`, docs skeletons; agents connected to the Forge MCP Server
- [ ] wardqueue.xyz purchased; DNS on Cloudflare

### M1: Core backend & data contract

- **Owners:** BE (lead), FE (contract review)
- **Depends on:** M0
- **Target date:** ________

**Exit criteria:**

- [ ] `docs/data-contract.md` frozen v1 (all resolvers and actions with schemas), signed off by FE
- [ ] All 4 MCP tools implemented with validation and structured errors
- [ ] Scoring engine implemented with tests covering every signal and band boundary
- [ ] Context collector working for Jira issue, incidents, freeze windows and owner team
- [ ] Requests, signals and audit persisted; status machine enforced
- [ ] Seed script creates the demo world

### M2: Core UI

- **Owners:** DS (M2a), FE (M2b)
- **Depends on:** M0 for design; M1's contract for build
- **Target date (design):** ________   **Target date (build):** ________

**Exit criteria:**

- [ ] DS: S1, S2, S3, S4, S8 designed including all states; tokens documented in `docs/design-spec.md`
- [ ] FE: S1 Approval Queue + S2 Detail drawer working against real resolvers
- [ ] FE: S3 Issue Panel working
- [ ] Accessibility pass: keyboard navigation, labels, contrast

### M3: End-to-end working flow (the most important milestone)

- **Owners:** All
- **Depends on:** M1 + M2
- **Target date:** ________

**Exit criteria:**

- [ ] From Claude Code: request a merge → blocked as HIGH → visible in queue → approved in Jira → PR actually merged → agent sees `executed`
- [ ] Low-risk comment request auto-allowed and executed
- [ ] Freeze window request denied with explanation
- [ ] Expiry works
- [ ] Audit log shows the full history of all three
- [ ] Demo recorded roughly on a phone as a safety net

### M4: Bonus-prize depth & differentiators

- **Owners:** BE + FE
- **Depends on:** M3
- **Target date:** ________

**Exit criteria:**

- [ ] Approver routing via TWG (owner team → lead → fallback) working
- [ ] Policies admin + templates + "test a request" simulator
- [ ] Freeze windows admin
- [ ] Setup & Connect page with working snippets for at least 2 clients
- [ ] Ward Rovo agent answers "what's pending for me?" and "why was WQ-n blocked?"
- [ ] At least one enforcement hook (workflow validator or merge check) working, or documented as not possible with a reason

### M5: Polish, QA & install link

- **Owners:** All
- **Depends on:** M4
- **Target date:** ________

**Exit criteria:**

- [ ] QA checklist (section 14) fully passed
- [ ] Installation link generated (Forge distribution) and tested on a **fresh** site that isn't the dev site
- [ ] Install instructions written and tested by someone who didn't build the app
- [ ] Forge LLM usage (if any) capped and monitored
- [ ] Production deploy (`forge deploy -e production`)

### M6: Video, landing page & submission

- **Owners:** DS (video lead), BE (Devpost lead), FE (landing)
- **Depends on:** M5
- **Target date:** ________ (must be before Dec 22, 12:00 PM PT)

**Exit criteria:**

- [ ] Video under 5 minutes, public on YouTube, shows the MCP bonus specifics
- [ ] wardqueue.xyz live with video embed, install link, docs, privacy, support
- [ ] Devpost form complete: category, bonus prizes, install link, instructions, technology explanation
- [ ] Submitted at least 24 hours before the deadline

---

## 13. Domain & Web Presence: wardqueue.xyz

**Purpose:** the Forge app runs inside Atlassian. The domain is for judges, docs and trust.

| Path | Content | Owner |
|---|---|---|
| `/` | Hero ("No AI agent touches production until a human clears the queue."), 60-second video, how it works in 3 steps, install button | DS + FE |
| `/docs/setup` | Install the app, connect an agent, first policy | BE |
| `/docs/agents` | Config snippets for Claude Code, Cursor, Rovo Dev (copied from S8) | BE |
| `/docs/policies` | Risk model explained, templates | BE |
| `/privacy` | Privacy policy: what data is stored (request metadata, audit), where (Atlassian-hosted), retention | BE |
| `/terms` | Simple terms of use | BE |
| `/support` | Contact form or email | FE |

**Setup checklist:**

- [ ] Buy wardqueue.xyz (check availability first)
- [ ] Cloudflare DNS + Cloudflare Pages for the static site
- [ ] Email routing: support@wardqueue.xyz → team inbox
- [ ] OG image and favicon from DS
- [ ] Link from Devpost and from the app's Setup page

---

## 14. Checklists

### 14.1 Build quality

- [ ] All resolvers validate input and return typed errors
- [ ] No hardcoded demo data in production code
- [ ] Idempotency on every execution
- [ ] Unit tests: scoring, policy evaluation, status machine
- [ ] `forge lint` clean; no unused scopes

### 14.2 Security & trust

- [ ] Agents can never execute without `approved` or `auto_allowed`
- [ ] Approver cannot be the same person as the agent's sponsor for HIGH requests (separation of duties)
- [ ] Audit events are append-only (no update or delete paths)
- [ ] App stays "Runs on Atlassian" eligible (no undeclared egress)
- [ ] Permission checks: only allowed users can approve, change policies or revoke agents

### 14.3 QA (run on a fresh site)

- [ ] Install from the link with no errors
- [ ] Connect Claude Code using only the Setup page instructions
- [ ] Auto-allow, approve, deny, expire and freeze-blocked paths all work
- [ ] Two approvers act at once → second sees "already decided"
- [ ] Every screen's empty, loading and error states checked
- [ ] Works in light and dark Jira themes

### 14.4 Demo readiness

- [ ] Seed script runs cleanly on the demo site
- [ ] Demo accounts: developer (agent sponsor), team lead (approver), admin
- [ ] Browser zoom and window size set for recording; notifications off

### 14.5 Devpost submission

- [ ] Title: Wardqueue
- [ ] Tagline
- [ ] Category: Apps for Software Teams
- [ ] Bonus prizes: Best app with Atlassian MCP (+ Best Agents)
- [ ] Installation link + step-by-step instructions + test accounts if needed
- [ ] Explanation of how it meets the Forge requirement (modules, products used)
- [ ] YouTube link (public, under 5 min)
- [ ] Screenshots (DS)
- [ ] Built with: Forge, Rovo, rovo:mcp, Teamwork Graph, Jira, Bitbucket, JSM

---

## 15. Demo Video Script (target 4:30)

| Time | Scene | What viewers see | Message |
|---|---|---|---|
| 0:00–0:30 | The problem | Split screen: an agent merging to main during an incident, a red alert | "Agents act in production now. Permissions are all-or-nothing." |
| 0:30–0:50 | Introducing Wardqueue | Logo, tagline, 3-step diagram | "Context-aware approval for AI agents, built on Forge MCP." |
| 0:50–1:20 | Connect an agent | S8 Setup page → paste MCP URL into Claude Code | "One URL. Works with any MCP client." |
| 1:20–1:45 | Low risk flows | The agent adds a comment → auto-allowed instantly | "Safe work isn't slowed down." |
| 1:45–2:50 | The hero moment | The agent asks to merge PR #42 → HIGH (P1 incident, main branch) → the team lead is notified in Jira → opens S2, sees the evidence → approves → PR merged → the agent continues | "The right human, the right context, seconds not hours." |
| 2:50–3:15 | Freeze window | Friday deploy request → denied with explanation | "Policies enforced automatically." |
| 3:15–3:40 | Ward agent | Rovo chat: "What's waiting for me?" | "Approvers live in Rovo too." |
| 3:40–4:05 | Audit & admin | Audit timeline, CSV export, policy simulator | "Every agent action is accountable." |
| 4:05–4:30 | Close | Architecture slide (rovo:mcp, TWG, Forge SQL), wardqueue.xyz | "Wardqueue: safe autonomy for AI agents." |

---

## 16. Risks & Fallbacks

| Risk | Likelihood | Impact | Fallback |
|---|---|---|---|
| External MCP client access to `rovo:mcp` is limited (Preview) | Medium | High | Demo with Rovo Studio agents (also supported). Keep the external client as a bonus. Confirm in M0 Spike 1 |
| TWG curated queries don't cover "service owner" | Medium | Medium | Register a persisted query early (registration has a delay), or fall back to project lead + component lead via Jira REST |
| Enforcement hooks not possible in one app | Medium | Medium | Ship the queue as the enforcement path; explain in the video that agents connect only via Wardqueue; show the hooks as the roadmap |
| Forge SQL limits | Low | Medium | KVS Custom Entities with indexes |
| Bitbucket merge via REST permissions | Medium | High | Do the spike in M0; fallback demo action is Jira transition to Done |
| Running out of time | Medium | High | M3 is the bar. Cut the should-have items before polish |
| Forge LLM costs | Low | Low | Scoring is rule-based; LLM is optional (for example, plain-language summaries only) |

---

## 17. Glossary

- **Agent sponsor:** the human whose MCP connection the agent uses. Responsible for the agent.
- **Clearance:** the approved state that lets an action run.
- **Risk band:** low, medium, high or blocked, derived from the score and policy.
- **TWG:** Teamwork Graph, Atlassian's graph of people, teams, work and tools.
- **Runs on Atlassian (RoA):** a Forge badge for apps with no external data egress.

---

## Appendix A: Diagram Sources (Mermaid)

These are the sources for the PNG images. To edit a diagram: paste the code into https://mermaid.live, change it, and export a new PNG. Or ask Claude to re-render it.

### A.1 Architecture (wardqueue-1-architecture.png)

```mermaid
flowchart LR
  subgraph AG["AI coding agents (outside Atlassian)"]
    CC["Claude Code / Cursor"]
    RD["Rovo Dev CLI"]
    RA["Rovo Studio agents"]
  end
  subgraph MCPI["Atlassian MCP infrastructure"]
    EP["mcp.atlassian.com/forge/&lt;appId&gt;<br/>(rovo:mcp module)"]
  end
  subgraph FORGE["Wardqueue Forge app (Runs on Atlassian)"]
    T["MCP tools = Forge actions<br/>request_action · get_request_status<br/>list_my_requests · explain_policy"]
    PE["Policy engine<br/>rules + freeze windows"]
    RS["Risk scorer<br/>weighted signals 0-100"]
    CTX["Context collector"]
    RT["Approver router"]
    EX["Execution engine<br/>idempotent, asApp"]
    AU["Audit writer"]
    ST[("Forge SQL / KVS<br/>requests · signals · policies · audit")]
    UI["Custom UI<br/>Queue page · Issue panel · Admin"]
    WA["Rovo agent 'Ward'"]
    EN["Enforcement<br/>workflow validator · merge check"]
  end
  subgraph ATL["Atlassian data"]
    JI["Jira REST<br/>issues, transitions"]
    TWG["Teamwork Graph API<br/>teams, owners, deploys (asUser)"]
    JSM["JSM incidents"]
    BB["Bitbucket PRs / pipelines"]
  end
  HUM(["Human approver"])
  CC & RD & RA --> EP --> T
  T --> PE --> RS
  RS --> CTX
  CTX --> JI & TWG & JSM & BB
  PE -->|low risk| EX
  PE -->|needs approval| RT --> UI
  UI --> HUM
  HUM -->|approve / deny| UI --> EX
  EX --> JI & BB
  T & PE & EX --> AU --> ST
  UI <--> ST
  WA <--> ST
  EN -. blocks unapproved .-> JI & BB
```

### A.2 Main user flow (sequence) (wardqueue-2-flow.png)

```mermaid
sequenceDiagram
  autonumber
  participant A as AI agent (Claude Code)
  participant M as Atlassian MCP
  participant W as Wardqueue action
  participant C as Context (Jira, TWG, JSM)
  participant S as Store
  participant H as Approver (Jira UI)
  participant X as Execution engine
  A->>M: request_action(merge PR #42 to main, reason)
  M->>W: invoke action as connecting user
  W->>C: fetch issue, open incidents, owner team, freeze window
  C-->>W: context signals
  W->>W: score risk = 78 (HIGH): active P1 incident, prod branch
  W->>S: save request WQ-17 (pending) + signals
  W->>H: notify owner (mention on issue + queue badge)
  W-->>A: {status: pending, id: WQ-17, retryAfter: 60s}
  loop every 60s
    A->>M: get_request_status(WQ-17)
    M->>W: invoke
    W-->>A: pending
  end
  H->>S: approve WQ-17 with note
  S->>X: execute approved action
  X->>X: idempotency check
  X-->>S: executed, merge commit abc123
  A->>M: get_request_status(WQ-17)
  W-->>A: {status: executed, result}
  Note over S: Every step appended to audit log
```

### A.3 Data model (wardqueue-3-data-model.png)

```mermaid
erDiagram
  AGENT_PROFILE ||--o{ AGENT_REQUEST : submits
  AGENT_REQUEST ||--|{ RISK_SIGNAL : "scored by"
  AGENT_REQUEST ||--o{ AUDIT_EVENT : "logged as"
  POLICY ||--o{ AGENT_REQUEST : "matched"
  FREEZE_WINDOW }o--o{ POLICY : "applies to"
  AGENT_PROFILE {
    string agent_id PK
    string display_name
    string client "claude-code|cursor|rovo-dev"
    string sponsor_account_id
    int total_requests
    float approval_rate
    datetime last_seen
  }
  AGENT_REQUEST {
    string id PK "WQ-17"
    string agent_id FK
    string sponsor_account_id
    string action_type "jira.transition|bitbucket.merge|..."
    string target_ref "PAY-231 / repo#42"
    json payload
    string reason
    string status "pending|auto_allowed|approved|denied|expired|executed|failed"
    int risk_score
    string risk_band "low|medium|high|blocked"
    string policy_id FK
    string approver_account_id
    string decided_by
    string decision_note
    datetime created_at
    datetime expires_at
    json execution_result
    string idempotency_key
  }
  RISK_SIGNAL {
    string id PK
    string request_id FK
    string signal "open_incident|prod_branch|freeze|..."
    int weight
    string observed_value
    int contribution
    string evidence_url
  }
  POLICY {
    string id PK
    string scope "project|repo|global"
    string action_type
    json conditions
    string effect "allow|require_approval|deny"
    int approval_threshold
    string approver_strategy "owner|project_lead|named"
    bool enabled
  }
  FREEZE_WINDOW {
    string id PK
    string scope
    datetime starts_at
    datetime ends_at
    string reason
  }
  AUDIT_EVENT {
    string id PK
    string request_id FK
    string event_type
    string actor
    datetime at
    json details
  }
```

### A.4 Screen map (wardqueue-4-screens.png)

```mermaid
flowchart TB
  NAV["Jira sidebar / Apps menu"] --> Q["S1 Approval Queue<br/>jira:globalPage<br/>pending · mine · all · filters · SLA timers"]
  Q --> D["S2 Request Detail drawer<br/>risk breakdown · evidence links · payload diff<br/>Approve / Deny / Ask agent"]
  ISS["Jira issue view"] --> P["S3 Issue Panel<br/>agent requests on this issue · inline approve"]
  P --> D
  ADM["Jira admin / Apps"] --> POL["S4 Policies<br/>rules table · templates · test a request"]
  ADM --> FR["S5 Freeze Windows<br/>calendar · recurring windows"]
  ADM --> SET["S8 Setup & Connect<br/>MCP URL · client snippets · health check"]
  Q --> AUD["S6 Audit Log<br/>timeline · filters · CSV export"]
  Q --> AGD["S7 Agent Directory<br/>agents · sponsors · approval rate · revoke"]
  ROVO["Rovo chat"] --> WARD["Ward agent<br/>what's pending? why blocked? approve WQ-17"]
  WARD -.-> D
  classDef core fill:#0C66E4,color:#fff,stroke:#0C66E4
  class Q,D,P core
```

### A.5 Milestone dependencies (wardqueue-5-milestones.png)

```mermaid
flowchart LR
  M0["M0 Setup + spikes<br/>ALL"] --> M1["M1 MCP tools + store + scoring<br/>Backend"]
  M0 --> M2D["M2a Screens designed<br/>Design"]
  M1 --> DC{{"Data contract frozen"}}
  DC --> M2["M2b Queue + Panel UI<br/>Frontend"]
  M2D --> M2
  M1 --> M3["M3 End-to-end:<br/>agent → queue → approve → execute"]
  M2 --> M3
  M3 --> M4["M4 Bonus + depth:<br/>routing, Ward agent, enforcement, admin"]
  M4 --> M5["M5 Polish, QA,<br/>install link on fresh site"]
  M5 --> M6["M6 Video + landing +<br/>Devpost submit"]
  style M3 fill:#DCFFF1,stroke:#1F845A
  style M6 fill:#FFF7D6,stroke:#B38600
```
