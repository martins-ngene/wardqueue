# Wardqueue: Data Model

![data model](diagrams/wardqueue-3-data-model.png)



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

