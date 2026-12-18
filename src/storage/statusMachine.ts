import { AgentRequestDTO, RequestStatus, WardqueueError } from '../types';

/**
 * Request Status Machine (docs/data-model.md)
 *
 * pending --approve--> approved --execute--> executed
 *    |                     \--fail--> failed (retry allowed once)
 *    |--deny--> denied
 *    |--timeout--> expired
 * (score < 30 or policy allow) --> auto_allowed --execute--> executed | failed
 * (policy deny) --> denied (blocked)
 */

const ALLOWED_TRANSITIONS: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
  pending: ['approved', 'denied', 'expired'],
  auto_allowed: ['executed', 'failed'],
  approved: ['executed', 'failed'],
  denied: [],
  expired: [],
  executed: [],
  failed: ['executed', 'failed'], // retry allowed once (checked via retryCount < 1)
};

export function canTransitionStatus(
  from: RequestStatus,
  to: RequestStatus,
  retryCount = 0
): boolean {
  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    return false;
  }
  if (from === 'failed' && retryCount >= 1) {
    return false;
  }
  return true;
}

export function isExecutableStatus(status: RequestStatus): boolean {
  return status === 'approved' || status === 'auto_allowed';
}

export function isTerminalStatus(status: RequestStatus): boolean {
  return (
    status === 'executed' ||
    status === 'denied' ||
    status === 'expired'
  );
}

export interface DecisionValidationContext {
  request: AgentRequestDTO;
  actorAccountId: string;
  decision: 'approve' | 'deny';
  nowIso: string;
}

export function validateHumanDecision(ctx: DecisionValidationContext): {
  canDecide: boolean;
  errorCode?: 'ALREADY_DECIDED' | 'REQUEST_EXPIRED' | 'SEPARATION_OF_DUTIES';
  reason?: string;
} {
  const { request, actorAccountId, decision, nowIso } = ctx;

  if (request.status !== 'pending') {
    return {
      canDecide: false,
      errorCode: 'ALREADY_DECIDED',
      reason: `Request ${request.id} is already '${request.status}'${
        request.decidedByAccountId ? ` (decided by ${request.decidedByAccountId})` : ''
      }.`,
    };
  }

  if (Date.parse(nowIso) >= Date.parse(request.expiresAt)) {
    return {
      canDecide: false,
      errorCode: 'REQUEST_EXPIRED',
      reason: `Request ${request.id} expired at ${request.expiresAt}. Ask the agent to submit a new request.`,
    };
  }

  // Separation of duties (Section 14.2 & docs/data-contract.md):
  // For HIGH risk requests (score 70-100 or riskBand === 'high'), approver must not equal sponsorAccountId.
  if (
    decision === 'approve' &&
    (request.riskBand === 'high' || request.riskScore >= 70) &&
    actorAccountId === request.sponsorAccountId
  ) {
    return {
      canDecide: false,
      errorCode: 'SEPARATION_OF_DUTIES',
      reason:
        'Separation of duties: high-risk requests (score 70–100) cannot be approved by the agent sponsor.',
    };
  }

  return { canDecide: true };
}

export function assertValidStatusTransition(
  request: AgentRequestDTO,
  nextStatus: RequestStatus
): void {
  const retryCount = request.retryCount ?? 0;
  if (!canTransitionStatus(request.status, nextStatus, retryCount)) {
    if (request.status === 'pending' || isTerminalStatus(request.status)) {
      throw new WardqueueError({
        code: 'ALREADY_DECIDED',
        message: `Cannot transition request ${request.id} from '${request.status}' to '${nextStatus}'.`,
      });
    }
    if (request.status === 'failed' && retryCount >= 1) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        message: `Request ${request.id} has already exhausted its single allowed retry.`,
      });
    }
    throw new WardqueueError({
      code: 'VALIDATION_ERROR',
      message: `Invalid state transition from '${request.status}' to '${nextStatus}' for ${request.id}.`,
    });
  }
}
