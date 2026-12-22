# Wardqueue: Data Model

```mermaid
erDiagram
  AGENT ||--o{ REQUEST : submits
  REQUEST ||--o{ SIGNAL : "is scored by"
  REQUEST ||--|| SNAPSHOT : "is copied to"
  REQUEST ||--o{ AUDIT_EVENT : logs
  POLICY |o--o{ REQUEST : "applies to"
```

| Record | What it is | Main fields |
|---|---|---|
| Agent | One connected agent | name, client, the user it acts for, number of requests, approval rate, revoked, last seen |
| Request | One action an agent asked for, numbered `WQ-1`, `WQ-2` and so on | action, target, content, reason, status, score, risk, approver, decision, result, expiry |
| Signal | One reason behind the score | signal, points, what was found, link |
| Snapshot | A copy of the request as submitted | content, SHA-256 fingerprint |
| Policy | A rule set by an admin | scope, action, conditions, effect, approver |
| Freeze window | A time when risky changes are held or blocked | scope, start, end, weekly repeat, reason |
| Audit event | One step in a request's history | event, who, when, details, its own fingerprint and the previous one |

## Request status

```mermaid
stateDiagram-v2
  [*] --> pending: needs approval
  [*] --> auto_allowed: allowed by score or policy
  [*] --> denied: blocked by a policy or freeze
  pending --> approved: a person approves
  pending --> denied: a person denies
  pending --> expired: no decision within 4 hours
  approved --> executed
  approved --> failed
  auto_allowed --> executed
  auto_allowed --> failed
  failed --> executed: one retry
```

## Storage

Everything is stored in Forge KVS. Updates check that nobody else changed the record first, so when two people decide at the same time, only the first decision counts.

The database tables in `src/storage/sqlSchema.ts` are ready for a later move to Forge SQL. They aren't used yet.
