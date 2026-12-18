import {
  ACTION_TYPES,
  ActionType,
  AGENT_CLIENT_TYPES,
  AgentClientType,
  APPROVER_STRATEGIES,
  ApproverStrategy,
  ExplainPolicyInput,
  GetRequestStatusInput,
  ListMyRequestsInput,
  POLICY_EFFECTS,
  PolicyEffect,
  PolicyTemplateName,
  REQUEST_STATUSES,
  RequestActionInput,
  RequestStatus,
  RISK_BANDS,
  RiskBand,
} from './contract';
import { WardqueueError } from './errors';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,19}-\d+$/;
const PR_REF_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+$/;
const REPO_REF_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const REQUEST_ID_PATTERN = /^WQ-\d+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertPlainObject(
  value: unknown,
  field = 'input'
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' must be a JSON object.`,
      example: {},
    });
  }
  return value;
}

export function assertNonEmptyString(
  value: unknown,
  field: string,
  example?: string,
  maxLength = 2000
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' must be a non-empty string.`,
      example: example ?? 'PAY-231',
    });
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' exceeds maximum length of ${maxLength} characters.`,
      example,
    });
  }
  return trimmed;
}

export function assertActionType(value: unknown, field = 'actionType'): ActionType {
  if (typeof value !== 'string' || !(ACTION_TYPES as readonly string[]).includes(value)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Unsupported actionType. Must be one of: ${ACTION_TYPES.join(', ')}.`,
      example: 'bitbucket.merge_pr',
    });
  }
  return value as ActionType;
}

export function assertRequestStatus(
  value: unknown,
  field = 'status'
): RequestStatus {
  if (
    typeof value !== 'string' ||
    !(REQUEST_STATUSES as readonly string[]).includes(value)
  ) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Invalid status. Must be one of: ${REQUEST_STATUSES.join(', ')}.`,
      example: 'pending',
    });
  }
  return value as RequestStatus;
}

export function assertRiskBand(value: unknown, field = 'riskBand'): RiskBand {
  if (typeof value !== 'string' || !(RISK_BANDS as readonly string[]).includes(value)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Invalid riskBand. Must be one of: ${RISK_BANDS.join(', ')}.`,
      example: 'high',
    });
  }
  return value as RiskBand;
}

export function assertPolicyEffect(value: unknown, field = 'effect'): PolicyEffect {
  if (
    typeof value !== 'string' ||
    !(POLICY_EFFECTS as readonly string[]).includes(value)
  ) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Invalid policy effect. Must be one of: ${POLICY_EFFECTS.join(', ')}.`,
      example: 'require_approval',
    });
  }
  return value as PolicyEffect;
}

export function assertApproverStrategy(
  value: unknown,
  field = 'approverStrategy'
): ApproverStrategy {
  if (
    typeof value !== 'string' ||
    !(APPROVER_STRATEGIES as readonly string[]).includes(value)
  ) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Invalid approverStrategy. Must be one of: ${APPROVER_STRATEGIES.join(', ')}.`,
      example: 'owner',
    });
  }
  return value as ApproverStrategy;
}

export function assertAgentClient(
  value: unknown,
  field = 'agentClient'
): AgentClientType {
  if (
    typeof value !== 'string' ||
    !(AGENT_CLIENT_TYPES as readonly string[]).includes(value)
  ) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Invalid agentClient. Must be one of: ${AGENT_CLIENT_TYPES.join(', ')}.`,
      example: 'claude-code',
    });
  }
  return value as AgentClientType;
}

export function assertIssueKey(value: unknown, field = 'issueKey'): string {
  const str = assertNonEmptyString(value, field, 'PAY-231', 40);
  if (!ISSUE_KEY_PATTERN.test(str)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' must be a valid Jira issue key such as 'PAY-231'.`,
      example: 'PAY-231',
    });
  }
  return str;
}

export function assertRequestId(value: unknown, field = 'requestId'): string {
  const str = assertNonEmptyString(value, field, 'WQ-17', 32);
  if (!REQUEST_ID_PATTERN.test(str)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' must match Wardqueue ID format 'WQ-<number>'.`,
      example: 'WQ-17',
    });
  }
  return str;
}

export function assertIsoTimestamp(value: unknown, field: string): string {
  const str = assertNonEmptyString(value, field, '2026-12-18T16:00:00.000Z', 64);
  if (!ISO_DATE_PATTERN.test(str) || Number.isNaN(Date.parse(str))) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: `Field '${field}' must be a valid ISO-8601 timestamp.`,
      example: '2026-12-18T16:00:00.000Z',
    });
  }
  return new Date(str).toISOString();
}

export function assertTargetRefForAction(
  actionType: ActionType,
  targetRefRaw: unknown
): string {
  const targetRef = assertNonEmptyString(
    targetRefRaw,
    'targetRef',
    actionType.startsWith('bitbucket.') ? 'workspace/repo#42' : 'PAY-231',
    200
  );

  if (actionType === 'bitbucket.merge_pr') {
    if (!PR_REF_PATTERN.test(targetRef)) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'targetRef',
        message:
          "For 'bitbucket.merge_pr', targetRef must have format '<workspace>/<repo>#<prId>'.",
        example: 'lumen-pay/api#42',
      });
    }
    return targetRef;
  }

  if (actionType === 'bitbucket.trigger_pipeline') {
    if (!REPO_REF_PATTERN.test(targetRef) && !PR_REF_PATTERN.test(targetRef)) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'targetRef',
        message:
          "For 'bitbucket.trigger_pipeline', targetRef must have format '<workspace>/<repo>'.",
        example: 'lumen-pay/api',
      });
    }
    return targetRef;
  }

  // Jira & JSM actions target an issue key
  if (!ISSUE_KEY_PATTERN.test(targetRef)) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field: 'targetRef',
      message: `For '${actionType}', targetRef must be a valid issue key such as 'PAY-231'.`,
      example: 'PAY-231',
    });
  }

  return targetRef;
}

export function validateActionPayload(
  actionType: ActionType,
  payloadRaw: unknown
): Record<string, unknown> {
  const payload = assertPlainObject(payloadRaw, 'payload');

  switch (actionType) {
    case 'jira.comment': {
      assertNonEmptyString(
        payload.body,
        'payload.body',
        'Automated diagnostic summary attached.',
        10000
      );
      break;
    }
    case 'jira.update_fields': {
      const fields = assertPlainObject(payload.fields, 'payload.fields');
      if (Object.keys(fields).length === 0) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'payload.fields',
          message: "Field 'payload.fields' must include at least one Jira field to update.",
          example: { summary: 'Updated title', labels: ['triaged'] },
        });
      }
      break;
    }
    case 'jira.transition': {
      if (
        typeof payload.transitionId !== 'string' &&
        typeof payload.targetStatus !== 'string'
      ) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'payload.targetStatus',
          message:
            "Provide either 'payload.targetStatus' (e.g. 'Done') or 'payload.transitionId'.",
          example: { targetStatus: 'Done' },
        });
      }
      break;
    }
    case 'jira.assign': {
      if (
        payload.accountId !== null &&
        (typeof payload.accountId !== 'string' || payload.accountId.trim().length === 0)
      ) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'payload.accountId',
          message:
            "Field 'payload.accountId' must be an Atlassian accountId string or null to unassign.",
          example: { accountId: '5b10ac8d82e05b22cc7d4ef5' },
        });
      }
      break;
    }
    case 'bitbucket.merge_pr': {
      if (
        payload.targetBranch !== undefined &&
        (typeof payload.targetBranch !== 'string' || payload.targetBranch.trim() === '')
      ) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'payload.targetBranch',
          message: "Optional 'payload.targetBranch' must be a non-empty branch name.",
          example: { targetBranch: 'main', mergeStrategy: 'squash' },
        });
      }
      break;
    }
    case 'bitbucket.trigger_pipeline': {
      assertNonEmptyString(
        payload.refName ?? payload.branch,
        'payload.refName',
        'main',
        200
      );
      break;
    }
    case 'jsm.resolve_incident': {
      assertNonEmptyString(
        payload.resolutionNote,
        'payload.resolutionNote',
        'Root cause mitigated and rollback verified.',
        4000
      );
      break;
    }
  }

  return payload;
}

export function validateRequestActionInput(raw: unknown): RequestActionInput {
  const obj = assertPlainObject(raw, 'input');
  const actionType = assertActionType(obj.actionType, 'actionType');
  const targetRef = assertTargetRefForAction(actionType, obj.targetRef);
  const payload = validateActionPayload(actionType, obj.payload);
  const reason = assertNonEmptyString(
    obj.reason,
    'reason',
    'Hotfix verified in staging; merging PR #42 to restore checkout latency.',
    2000
  );
  const idempotencyKey = assertNonEmptyString(
    obj.idempotencyKey,
    'idempotencyKey',
    'claude-pay-231-pr42-v1',
    256
  );

  const relatedIssueKey =
    obj.relatedIssueKey !== undefined && obj.relatedIssueKey !== null && obj.relatedIssueKey !== ''
      ? assertIssueKey(obj.relatedIssueKey, 'relatedIssueKey')
      : ISSUE_KEY_PATTERN.test(targetRef)
        ? targetRef
        : undefined;

  const agentClient =
    obj.agentClient !== undefined
      ? assertAgentClient(obj.agentClient, 'agentClient')
      : undefined;

  const agentId =
    obj.agentId !== undefined
      ? assertNonEmptyString(obj.agentId, 'agentId', 'claude-code-default', 128)
      : undefined;

  const agentDisplayName =
    obj.agentDisplayName !== undefined
      ? assertNonEmptyString(obj.agentDisplayName, 'agentDisplayName', 'Claude Code', 128)
      : undefined;

  return {
    actionType,
    targetRef,
    ...(relatedIssueKey ? { relatedIssueKey } : {}),
    payload,
    reason,
    idempotencyKey,
    ...(agentId ? { agentId } : {}),
    ...(agentClient ? { agentClient } : {}),
    ...(agentDisplayName ? { agentDisplayName } : {}),
  };
}

export function validateGetRequestStatusInput(raw: unknown): GetRequestStatusInput {
  const obj = assertPlainObject(raw, 'input');
  return {
    requestId: assertRequestId(obj.requestId, 'requestId'),
  };
}

export function validateListMyRequestsInput(raw: unknown): ListMyRequestsInput {
  const obj = raw === undefined || raw === null ? {} : assertPlainObject(raw, 'input');
  const status =
    obj.status !== undefined ? assertRequestStatus(obj.status, 'status') : undefined;
  const agentId =
    obj.agentId !== undefined
      ? assertNonEmptyString(obj.agentId, 'agentId', 'claude-code-default', 128)
      : undefined;
  const limit = parseLimit(obj.limit, 25, 100);
  const cursor =
    obj.cursor !== undefined && obj.cursor !== null && obj.cursor !== ''
      ? assertNonEmptyString(obj.cursor, 'cursor', '0', 128)
      : undefined;

  return {
    ...(status ? { status } : {}),
    ...(agentId ? { agentId } : {}),
    limit,
    ...(cursor ? { cursor } : {}),
  };
}

export function validateExplainPolicyInput(raw: unknown): ExplainPolicyInput {
  const obj = assertPlainObject(raw, 'input');
  const actionType = assertActionType(obj.actionType, 'actionType');
  const targetRef = assertTargetRefForAction(actionType, obj.targetRef);
  const relatedIssueKey =
    obj.relatedIssueKey !== undefined && obj.relatedIssueKey !== null && obj.relatedIssueKey !== ''
      ? assertIssueKey(obj.relatedIssueKey, 'relatedIssueKey')
      : ISSUE_KEY_PATTERN.test(targetRef)
        ? targetRef
        : undefined;
  const payload =
    obj.payload !== undefined ? assertPlainObject(obj.payload, 'payload') : {};

  return {
    actionType,
    targetRef,
    ...(relatedIssueKey ? { relatedIssueKey } : {}),
    payload,
  };
}

export function assertPolicyTemplateName(
  value: unknown,
  field = 'template'
): PolicyTemplateName {
  if (value !== 'strict' && value !== 'balanced' && value !== 'startup') {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field,
      message: "Field 'template' must be one of: strict, balanced, startup.",
      example: 'balanced',
    });
  }
  return value;
}

export function parseLimit(
  value: unknown,
  defaultLimit = 25,
  maxLimit = 100
): number {
  if (value === undefined || value === null) {
    return defaultLimit;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > maxLimit) {
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      field: 'limit',
      message: `Field 'limit' must be an integer between 1 and ${maxLimit}.`,
      example: defaultLimit,
    });
  }
  return value;
}

export function extractProjectKey(
  targetRef: string,
  relatedIssueKey?: string
): string | undefined {
  const candidate = relatedIssueKey ?? targetRef;
  const match = /^([A-Z][A-Z0-9_]{1,19})-\d+$/.exec(candidate);
  return match?.[1];
}
