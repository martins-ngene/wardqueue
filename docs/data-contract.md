# Wardqueue: Data Contract (v1.0)

Every MCP tool, Rovo action, and call between the screens and the backend, as the app has them today. The types are in `src/types/contract.ts`. Record any change here before changing the code.

## Conventions
- **Names:** `camelCase` resolver keys (`@forge/bridge` `invoke(key, payload)`); `kebab-case` action keys in `manifest.yml` (`request-action`, `get-request-status`, `list-my-requests`, `explain-policy`).
- **Resolver envelope:** `{ ok: true, data: T }` or `{ ok: false, error: { code: ErrorCode, message: string, field?: string } }`.
- **MCP action error shape (agent-actionable):** `{ ok: false, error: { code: ErrorCode, field?: string, problem: string, example?: unknown } }` — never leak stack traces.
- **Timestamps & IDs:** ISO-8601 UTC strings (`YYYY-MM-DDTHH:mm:ss.sssZ`). Request IDs follow `WQ-<number>`.
- **Security invariants:**
  1. No Jira/Bitbucket/JSM write runs unless `status` is `approved` or `auto_allowed`, and always through `src/execution/` with an `idempotencyKey`.
  2. For `high` risk requests (score 70–100), `decidedBy` **must not** equal `sponsorAccountId` (separation of duties).
  3. Audit events are append-only (`src/audit/`).

## Shared Domain Types

```ts
export type ActionType =
  | 'jira.comment'
  | 'jira.update_fields'
  | 'jira.transition'
  | 'jira.assign'
  | 'bitbucket.merge_pr'
  | 'bitbucket.trigger_pipeline'
  | 'jsm.resolve_incident';

export type RiskBand = 'low' | 'medium' | 'high' | 'blocked';
export type RequestStatus =
  | 'pending'
  | 'auto_allowed'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'executed'
  | 'failed';

export type PolicyEffect = 'allow' | 'require_approval' | 'deny';
export type ApproverStrategy = 'owner' | 'project_lead' | 'named';
export type AgentClientType = 'claude-code' | 'cursor' | 'rovo-dev' | 'rovo-studio' | 'custom';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'SEPARATION_OF_DUTIES'
  | 'ALREADY_DECIDED'
  | 'REQUEST_EXPIRED'
  | 'AGENT_REVOKED'
  | 'EXECUTION_FAILED'
  | 'TWG_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface RiskSignalDTO {
  id?: string;
  signal:
    | 'protected_branch'
    | 'active_incident'
    | 'freeze_window'
    | 'high_priority_issue'
    | 'irreversible_action'
    | 'low_agent_approval_rate'
    | 'outside_owning_team'
    | 'large_change'
    | 'low_risk_action';
  weight: number;
  observedValue: string;
  contribution: number;
  evidenceUrl?: string;
}

export interface AgentRequestDTO {
  id: string; // e.g. "WQ-17"
  agentId: string;
  agentDisplayName: string;
  agentClient: AgentClientType;
  sponsorAccountId: string;
  actionType: ActionType;
  targetRef: string; // e.g. "PAY-231" or "lumen-pay/api#42"
  relatedIssueKey?: string;
  payload: Record<string, unknown>;
  payloadPreview: string; // human-readable summary ("Merge PR #42 -> main")
  payloadHash?: string; // SHA-256 of the request, checked before it runs
  reason: string;
  status: RequestStatus;
  riskScore: number; // 0..100
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  matchedPolicyId?: string;
  approverAccountId?: string;
  approverTeamName?: string;
  decidedByAccountId?: string;
  decisionNote?: string;
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  executedAt?: string;
  executionResult?: Record<string, unknown>;
  retryCount?: number;
  idempotencyKey: string;
}

export interface PolicyDTO {
  id: string;
  name: string;
  scope: string; // "global" | "project:PAY" | "repo:..."
  actionType: ActionType | '*';
  conditions: Record<string, unknown>;
  effect: PolicyEffect;
  approvalThreshold?: number;
  approverStrategy: ApproverStrategy;
  namedApproverAccountId?: string;
  enabled: boolean;
}

export interface FreezeWindowDTO {
  id: string;
  scope: string; // "global" | "project:PAY"
  startsAt: string;
  endsAt: string;
  recurrenceCronOrRule?: string;
  reason: string;
  createdByAccountId: string;
}

export interface AgentProfileDTO {
  agentId: string;
  displayName: string;
  client: AgentClientType;
  sponsorAccountId: string;
  totalRequests: number;
  approvalRate: number; // 0..1
  revoked: boolean;
  lastSeenAt: string;
}

export interface AuditEventDTO {
  id: string;
  requestId: string;
  eventType:
    | 'request_submitted'
    | 'risk_scored'
    | 'auto_allowed'
    | 'routed_to_approver'
    | 'approved'
    | 'denied'
    | 'expired'
    | 'execution_started'
    | 'executed'
    | 'execution_failed';
  actor: string; // accountId, agentId, or "system"
  at: string;
  details: Record<string, unknown>;
  snapshotHash?: string;
  prevEventHash?: string;
  eventHash?: string;
}
```

## Actions (`rovo:mcp` Tools & `ward-agent` Rovo Actions)

| Key (`manifest.yml`) | Input Schema | Output | Notes |
|---|---|---|---|
| `request-action` | `{ actionType: ActionType, targetRef: string, relatedIssueKey?: string, payload: Record<string, unknown>, reason: string, idempotencyKey: string, agentId?: string, agentClient?: AgentClientType, agentDisplayName?: string }` | `{ ok: true, id: string, status: RequestStatus, riskScore: number, riskBand: RiskBand, signals: RiskSignalDTO[], retryAfterSeconds?: number, executionResult?: Record<string, unknown>, message: string }` | Runs `asUser` (sponsor). Scores risk, evaluates policy/freeze windows, auto-executes if `auto_allowed`, queues + mentions approver if `pending`, or returns `denied`. Idempotent on `(sponsorAccountId, idempotencyKey)`. |
| `get-request-status` | `{ requestId: string }` | `{ ok: true, id: string, status: RequestStatus, riskScore: number, riskBand: RiskBand, decidedByAccountId?: string, decisionNote?: string, executionResult?: Record<string, unknown>, retryAfterSeconds?: number, expiresAt: string }` | Polled by external MCP client until terminal (`executed`, `denied`, `expired`, `failed`). |
| `list-my-requests` | `{ status?: RequestStatus, agentId?: string, limit?: number, cursor?: string }` | `{ ok: true, items: AgentRequestDTO[], nextCursor: string \| null }` | Lists recent requests for the calling user/agent sponsor. |
| `explain-policy` | `{ actionType: ActionType, targetRef: string, relatedIssueKey?: string, payload?: Record<string, unknown> }` | `{ ok: true, dryRun: true, projectedStatus: 'auto_allowed' \| 'pending' \| 'denied', riskScore: number, riskBand: RiskBand, signals: RiskSignalDTO[], matchedPolicyId?: string, requiredApproverStrategy: ApproverStrategy, explanation: string }` | Side-effect-free dry run ("what would happen if I did X?"). |
| `list-pending-approvals` *(Ward)* | `{ scope?: 'mine' \| 'all', limit?: number }` | `{ ok: true, items: AgentRequestDTO[] }` | Powers Ward Rovo chat queries ("What's waiting for my approval?"). |
| `explain-blocked-request` *(Ward)* | `{ requestId: string }` | `{ ok: true, id: string, status: RequestStatus, riskScore: number, riskBand: RiskBand, signals: RiskSignalDTO[], matchedPolicyId?: string, decisionNote?: string, summary: string }` | Explains why a request was held or blocked. |
| `rovo-decide-request` *(Ward)* | `{ requestId: string, decision: 'approve' \| 'deny', confirmed: boolean, note?: string }` | `{ ok: true, requiresConfirmation: boolean, confirmationPrompt?: string, request?: AgentRequestDTO, message: string }` | Asks for confirmation first, and decides only when `confirmed` is true. |

The Bitbucket action types are accepted and scored, but they can't run in this version because no Bitbucket workspace is connected.

## Resolvers (Custom UI ↔ Backend)

| Key | Input | Output (`data`) | Errors | Used by |
|---|---|---|---|---|
| `listRequests` | `{ tab: 'mine' \| 'pending' \| 'all' \| 'history', projectKey?: string, actionType?: ActionType, riskBand?: RiskBand, agentId?: string, cursor?: string, limit?: number }` | `{ items: AgentRequestDTO[], nextCursor: string \| null, counts: { mine: number, pending: number } }` | `VALIDATION_ERROR`, `PERMISSION_DENIED` | S1 |
| `getRequestDetail` | `{ requestId: string }` | `{ request: AgentRequestDTO, auditTrail: AuditEventDTO[], canCurrentUserDecide: boolean, cannotDecideReason?: string }` | `NOT_FOUND`, `PERMISSION_DENIED` | S2, S3 |
| `listIssueRequests` | `{ issueKey: string }` | `{ items: AgentRequestDTO[] }` | `NOT_FOUND`, `PERMISSION_DENIED` | S3 |
| `decideRequest` | `{ requestId: string, decision: 'approve' \| 'deny', note?: string }` | `{ request: AgentRequestDTO }` | `NOT_FOUND`, `ALREADY_DECIDED`, `REQUEST_EXPIRED`, `SEPARATION_OF_DUTIES`, `PERMISSION_DENIED`, `EXECUTION_FAILED` | S1, S2, S3 |
| `bulkApproveLowRisk` | `{ requestIds: string[], note?: string }` | `{ approvedIds: string[], skipped: Array<{ id: string, reason: string }> }` | `VALIDATION_ERROR`, `PERMISSION_DENIED` | S1 |
| `retryFailedExecution` | `{ requestId: string }` | `{ request: AgentRequestDTO }` | `NOT_FOUND`, `VALIDATION_ERROR`, `EXECUTION_FAILED` | S2 |
| `listPolicies` | `{ scope?: string }` | `{ policies: PolicyDTO[] }` | `PERMISSION_DENIED` | S4 |
| `savePolicy` | `{ policy: Omit<PolicyDTO, 'id'> & { id?: string } }` | `{ policy: PolicyDTO }` | `VALIDATION_ERROR`, `PERMISSION_DENIED` | S4 |
| `deletePolicy` | `{ policyId: string }` | `{ deleted: true }` | `NOT_FOUND`, `PERMISSION_DENIED` | S4 |
| `applyPolicyTemplate` | `{ template: 'strict' \| 'balanced' \| 'startup', scope?: string }` | `{ policies: PolicyDTO[] }` | `VALIDATION_ERROR`, `PERMISSION_DENIED` | S4 |
| `simulateRequest` | `{ actionType: ActionType, targetRef: string, relatedIssueKey?: string, payload?: Record<string, unknown>, agentId?: string }` | `{ projectedStatus: 'auto_allowed' \| 'pending' \| 'denied', riskScore: number, riskBand: RiskBand, signals: RiskSignalDTO[], matchedPolicy?: PolicyDTO, routedApprover?: string }` | `VALIDATION_ERROR` | S4 |
| `listFreezeWindows` | `{ scope?: string }` | `{ windows: FreezeWindowDTO[] }` | `PERMISSION_DENIED` | S5 |
| `saveFreezeWindow` | `{ window: Omit<FreezeWindowDTO, 'id' \| 'createdByAccountId'> & { id?: string } }` | `{ window: FreezeWindowDTO }` | `VALIDATION_ERROR`, `PERMISSION_DENIED` | S5 |
| `deleteFreezeWindow` | `{ windowId: string }` | `{ deleted: true }` | `NOT_FOUND`, `PERMISSION_DENIED` | S5 |
| `listAuditEvents` | `{ requestId?: string, actor?: string, eventType?: string, from?: string, to?: string, cursor?: string, limit?: number }` | `{ items: AuditEventDTO[], nextCursor: string \| null }` | `PERMISSION_DENIED` | S6 |
| `exportAuditCsv` | `{ from?: string, to?: string, projectKey?: string }` | `{ filename: string, csv: string, rowCount: number }` | `PERMISSION_DENIED` | S6 |
| `listAgents` | `{}` | `{ agents: AgentProfileDTO[] }` | `PERMISSION_DENIED` | S7 |
| `revokeAgent` | `{ agentId: string, revoked: boolean }` | `{ agent: AgentProfileDTO }` | `NOT_FOUND`, `PERMISSION_DENIED` | S7 |
| `getSetupConfig` | `{}` | `{ appId: string, mcpEndpointUrl: string, snippets: { claudeCode: string, cursor: string, rovoDev: string }, lastPingAt?: string }` | `PERMISSION_DENIED` | S8 |
| `sendSetupTestRequest` | `{ issueKey: string }` | `{ request: AgentRequestDTO }` | `VALIDATION_ERROR`, `NOT_FOUND` | S8 |

## Changelog
| Version | Date | Change | By |
|---|---|---|---|
| v0 | Nov 25, 2026 | Skeleton created | Team |
| v0.9 | Nov 25, 2026 | Populated M0/M1 draft DTOs, MCP/Rovo actions, and S1–S8 resolvers from the product plan | Martins Ngene |
| v1.0 | Dec 22, 2026 | Matched to the finished app: added two Ward actions, request and audit fingerprints, and the retry count | Martins Ngene |
