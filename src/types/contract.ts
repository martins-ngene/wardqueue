/**
 * Shared Domain Types & Data Contract (matches docs/data-contract.md)
 */

export const ACTION_TYPES = [
  'jira.comment',
  'jira.update_fields',
  'jira.transition',
  'jira.assign',
  'bitbucket.merge_pr',
  'bitbucket.trigger_pipeline',
  'jsm.resolve_incident',
] as const;

export type ActionType = (typeof ACTION_TYPES)[number];

export const RISK_BANDS = ['low', 'medium', 'high', 'blocked'] as const;
export type RiskBand = (typeof RISK_BANDS)[number];

export const REQUEST_STATUSES = [
  'pending',
  'auto_allowed',
  'approved',
  'denied',
  'expired',
  'executed',
  'failed',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const POLICY_EFFECTS = ['allow', 'require_approval', 'deny'] as const;
export type PolicyEffect = (typeof POLICY_EFFECTS)[number];

export const APPROVER_STRATEGIES = ['owner', 'project_lead', 'named'] as const;
export type ApproverStrategy = (typeof APPROVER_STRATEGIES)[number];

export const AGENT_CLIENT_TYPES = [
  'claude-code',
  'cursor',
  'rovo-dev',
  'rovo-studio',
  'custom',
] as const;
export type AgentClientType = (typeof AGENT_CLIENT_TYPES)[number];

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'PERMISSION_DENIED',
  'SEPARATION_OF_DUTIES',
  'ALREADY_DECIDED',
  'REQUEST_EXPIRED',
  'AGENT_REVOKED',
  'EXECUTION_FAILED',
  'TWG_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const RISK_SIGNAL_NAMES = [
  'protected_branch',
  'active_incident',
  'freeze_window',
  'high_priority_issue',
  'irreversible_action',
  'low_agent_approval_rate',
  'outside_owning_team',
  'large_change',
  'low_risk_action',
] as const;
export type RiskSignalName = (typeof RISK_SIGNAL_NAMES)[number];

export const AUDIT_EVENT_TYPES = [
  'request_submitted',
  'risk_scored',
  'auto_allowed',
  'routed_to_approver',
  'approved',
  'denied',
  'expired',
  'execution_started',
  'executed',
  'execution_failed',
] as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export interface RiskSignalDTO {
  id?: string;
  signal: RiskSignalName;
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
  payloadHash?: string; // canonical SHA-256 snapshot digest verified before execution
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
  eventType: AuditEventType;
  actor: string; // accountId, agentId, or "system"
  at: string;
  details: Record<string, unknown>;
  snapshotHash?: string;
  prevEventHash?: string;
  eventHash?: string;
}

export interface RequestPayloadSnapshotDTO {
  snapshotId: string;
  requestId: string;
  actionType: ActionType;
  targetRef: string;
  canonicalPayloadJson: string;
  payloadHash: string;
  createdAt: string;
  createdBySponsorAccountId: string;
}

/**
 * Resolver Envelope (Custom UI <-> Backend)
 */
export interface ResolverSuccess<T> {
  ok: true;
  data: T;
}

export interface ResolverFailure {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    field?: string;
  };
}

export type ResolverEnvelope<T> = ResolverSuccess<T> | ResolverFailure;

/**
 * MCP Action Error Shape (Agent-actionable, never leaks stack traces)
 */
export interface McpActionFailure {
  ok: false;
  error: {
    code: ErrorCode;
    field?: string;
    problem: string;
    example?: unknown;
  };
}

export type McpActionEnvelope<T extends Record<string, unknown>> =
  | ({ ok: true } & T)
  | McpActionFailure;

/**
 * MCP & Rovo Action Input / Output Contracts
 */
export interface RequestActionInput {
  actionType: ActionType;
  targetRef: string;
  relatedIssueKey?: string;
  payload: Record<string, unknown>;
  reason: string;
  idempotencyKey: string;
  agentId?: string;
  agentClient?: AgentClientType;
  agentDisplayName?: string;
}

export interface RequestActionOutput {
  id: string;
  status: RequestStatus;
  riskScore: number;
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  retryAfterSeconds?: number;
  executionResult?: Record<string, unknown>;
  message: string;
}

export interface GetRequestStatusInput {
  requestId: string;
}

export interface GetRequestStatusOutput {
  id: string;
  status: RequestStatus;
  riskScore: number;
  riskBand: RiskBand;
  decidedByAccountId?: string;
  decisionNote?: string;
  executionResult?: Record<string, unknown>;
  retryAfterSeconds?: number;
  expiresAt: string;
}

export interface ListMyRequestsInput {
  status?: RequestStatus;
  agentId?: string;
  limit?: number;
  cursor?: string;
}

export interface ListMyRequestsOutput {
  items: AgentRequestDTO[];
  nextCursor: string | null;
}

export interface ExplainPolicyInput {
  actionType: ActionType;
  targetRef: string;
  relatedIssueKey?: string;
  payload?: Record<string, unknown>;
}

export interface ExplainPolicyOutput {
  dryRun: true;
  projectedStatus: 'auto_allowed' | 'pending' | 'denied';
  riskScore: number;
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  matchedPolicyId?: string;
  requiredApproverStrategy: ApproverStrategy;
  explanation: string;
}

export interface ListPendingApprovalsInput {
  scope?: 'mine' | 'all';
  limit?: number;
}

export interface ListPendingApprovalsOutput {
  items: AgentRequestDTO[];
}

export interface ExplainBlockedRequestInput {
  requestId: string;
}

export interface ExplainBlockedRequestOutput {
  id: string;
  status: RequestStatus;
  riskScore: number;
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  matchedPolicyId?: string;
  decisionNote?: string;
  summary: string;
}

export interface RovoDecideRequestInput {
  requestId: string;
  decision: 'approve' | 'deny';
  confirmed: boolean;
  note?: string;
}

export interface RovoDecideRequestOutput {
  requiresConfirmation: boolean;
  confirmationPrompt?: string;
  request?: AgentRequestDTO;
  message: string;
}

/**
 * Custom UI Resolver Inputs & Outputs (S1-S8)
 */
export interface ListRequestsInput {
  tab: 'mine' | 'pending' | 'all' | 'history';
  projectKey?: string;
  actionType?: ActionType;
  riskBand?: RiskBand;
  agentId?: string;
  cursor?: string;
  limit?: number;
}

export interface ListRequestsOutput {
  items: AgentRequestDTO[];
  nextCursor: string | null;
  counts: {
    mine: number;
    pending: number;
  };
}

export interface GetRequestDetailInput {
  requestId: string;
}

export interface GetRequestDetailOutput {
  request: AgentRequestDTO;
  auditTrail: AuditEventDTO[];
  canCurrentUserDecide: boolean;
  cannotDecideReason?: string;
}

export interface ListIssueRequestsInput {
  issueKey: string;
}

export interface ListIssueRequestsOutput {
  items: AgentRequestDTO[];
}

export interface DecideRequestInput {
  requestId: string;
  decision: 'approve' | 'deny';
  note?: string;
}

export interface DecideRequestOutput {
  request: AgentRequestDTO;
}

export interface BulkApproveLowRiskInput {
  requestIds: string[];
  note?: string;
}

export interface BulkApproveLowRiskOutput {
  approvedIds: string[];
  skipped: Array<{ id: string; reason: string }>;
}

export interface RetryFailedExecutionInput {
  requestId: string;
}

export interface RetryFailedExecutionOutput {
  request: AgentRequestDTO;
}

export interface ListPoliciesInput {
  scope?: string;
}

export interface ListPoliciesOutput {
  policies: PolicyDTO[];
}

export interface SavePolicyInput {
  policy: Omit<PolicyDTO, 'id'> & { id?: string };
}

export interface SavePolicyOutput {
  policy: PolicyDTO;
}

export interface DeletePolicyInput {
  policyId: string;
}

export interface DeletePolicyOutput {
  deleted: true;
}

export type PolicyTemplateName = 'strict' | 'balanced' | 'startup';

export interface ApplyPolicyTemplateInput {
  template: PolicyTemplateName;
  scope?: string;
}

export interface ApplyPolicyTemplateOutput {
  policies: PolicyDTO[];
}

export interface SimulateRequestInput {
  actionType: ActionType;
  targetRef: string;
  relatedIssueKey?: string;
  payload?: Record<string, unknown>;
  agentId?: string;
}

export interface SimulateRequestOutput {
  projectedStatus: 'auto_allowed' | 'pending' | 'denied';
  riskScore: number;
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  matchedPolicy?: PolicyDTO;
  routedApprover?: string;
}

export interface ListFreezeWindowsInput {
  scope?: string;
}

export interface ListFreezeWindowsOutput {
  windows: FreezeWindowDTO[];
}

export interface SaveFreezeWindowInput {
  window: Omit<FreezeWindowDTO, 'id' | 'createdByAccountId'> & { id?: string };
}

export interface SaveFreezeWindowOutput {
  window: FreezeWindowDTO;
}

export interface DeleteFreezeWindowInput {
  windowId: string;
}

export interface DeleteFreezeWindowOutput {
  deleted: true;
}

export interface ListAuditEventsInput {
  requestId?: string;
  actor?: string;
  eventType?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface ListAuditEventsOutput {
  items: AuditEventDTO[];
  nextCursor: string | null;
}

export interface ExportAuditCsvInput {
  from?: string;
  to?: string;
  projectKey?: string;
}

export interface ExportAuditCsvOutput {
  filename: string;
  csv: string;
  rowCount: number;
}

export interface ListAgentsOutput {
  agents: AgentProfileDTO[];
}

export interface RevokeAgentInput {
  agentId: string;
  revoked: boolean;
}

export interface RevokeAgentOutput {
  agent: AgentProfileDTO;
}

export interface GetSetupConfigOutput {
  appId: string;
  mcpEndpointUrl: string;
  snippets: {
    claudeCode: string;
    cursor: string;
    rovoDev: string;
  };
  lastPingAt?: string;
}

export interface SendSetupTestRequestInput {
  issueKey: string;
}

export interface SendSetupTestRequestOutput {
  request: AgentRequestDTO;
}
