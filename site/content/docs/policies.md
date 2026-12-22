# Risk Model & Governance Policies (`/docs/policies`)

Wardqueue evaluates every AI agent action deterministically using live Atlassian workspace context rather than static all-or-nothing permissions.

---

## Weighted Risk Signals (0–100)

Every request is scored by summing its active context signals, floored at `0` and capped at `100`. Each signal is persisted alongside an evidence link so human approvers can inspect the exact reason for a score.

| Signal | Source | Weight | Example |
|---|---|---|---|
| `protected_branch` | Bitbucket repo restrictions / payload | `+25` | Merge PR `#42` into `main` or `release/*` |
| `active_incident` | Open P1/P2 JSM or Jira Incident work items | `+30` | `INC-88` open (`P1`) |
| `freeze_window` | Active Wardqueue freeze windows | `+40` | Friday `16:00` – Monday `08:00` UTC change freeze |
| `high_priority_issue` | Jira work item priority (`Highest` / `High`) | `+10` | `PAY-231` priority is `High` |
| `irreversible_action` | Action type / force parameters | `+20` | `jsm.resolve_incident` or force flag |
| `low_agent_approval_rate` | Rolling last-20 request approval rate `< 80%` (or new unverified agent) | `+10` | Agent approval rate is `65%` |
| `outside_owning_team` | Atlassian Teamwork Graph (`asUser` team membership) | `+10` | Agent sponsor is outside owning team |
| `large_change` | PR diff size or number of Jira fields modified | `+5` to `+15` | `1,200`-line pull request diff |
| `low_risk_action` | Low-impact action (`jira.comment`, `jira.assign`, label/link-only edits) | `-20` | Posting a diagnostic comment on an issue |

---

## Risk Bands & Separation of Duties

| Score / Rule | Risk Band | Outcome |
|---|---|---|
| `0–29` | **Low** | `auto_allowed` — Wardqueue executes the action immediately and records the audit trail. |
| `30–69` | **Medium** | `pending` — Queued for `1` human approver (project lead or designated approver). |
| `70–100` | **High** | `pending` — Routed to the Teamwork Graph service owner or project lead. **Separation of duties** is enforced: the agent's human sponsor cannot self-approve a High-risk request. |
| Policy `deny` | **Blocked** | `denied` — Blocked immediately regardless of numeric score, returning a clear explanation to the agent. |

---

## Payload Snapshot Integrity & Idempotent Execution

1. When an agent submits `request-action`, Wardqueue captures an insert-only canonical **SHA-256 payload snapshot**.
2. Upon approval, Wardqueue's execution engine verifies the stored snapshot hash before executing the Jira, JSM, or Bitbucket API call, guaranteeing that what runs matches what the human approved.
3. Every execution is deduplicated by `(sponsorAccountId, actionType, idempotencyKey)` and logged to a hash-chained, append-only audit trail exportable as CSV.

---

## Policy Templates

- **Strict:** Blocks merges, pipelines, and transitions during freeze windows; requires owner approval for all PR merges, pipeline triggers, and incident resolutions; requires project lead approval for any score `>= 20`.
- **Balanced:** Blocks protected-branch merges and production pipeline triggers during freeze windows; requires human clearance for protected merges, production pipelines, `Done`/`Closed` transitions, and incident resolutions; auto-allows low-risk comments and routine updates (`0–29`).
- **Startup:** Blocks production pipeline triggers during freeze windows; requires owner clearance for protected merges during active P1/P2 incidents; auto-allows non-irreversible routine work scoring `< 50`.

**Not in this version:** no Bitbucket workspace is connected, so Bitbucket merges and pipelines can be scored but not run.
