import {
  assertPlainObject,
  assertRequestId,
  ExplainBlockedRequestOutput,
  ListPendingApprovalsOutput,
  McpActionEnvelope,
  parseLimit,
  RovoDecideRequestOutput,
  toMcpFailure,
  WardqueueError,
} from '../types';
import {
  extractCallerAccountId,
  ForgeInvocationContext,
  WardqueueServices,
} from './container';

/**
 * Ward Rovo Agent Action 1: `list-pending-approvals`
 * Answers: "What's waiting for my approval?" (F14)
 */
export async function handleListPendingApprovals(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<ListPendingApprovalsOutput>> {
  try {
    const callerAccountId = extractCallerAccountId(forgeContext);
    const obj =
      rawPayload === undefined || rawPayload === null
        ? {}
        : assertPlainObject(rawPayload, 'input');

    const scope =
      obj.scope === 'all' || obj.scope === 'mine' ? obj.scope : 'mine';
    const limit = parseLimit(obj.limit, 10, 50);

    const { items } = await services.store.queryRequests({
      tab: scope === 'mine' ? 'mine' : 'pending',
      currentUserAccountId: callerAccountId,
      limit,
    });

    return {
      ok: true,
      items,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}

/**
 * Ward Rovo Agent Action 2: `explain-blocked-request`
 * Answers: "Why was WQ-17 blocked?" (F14)
 */
export async function handleExplainBlockedRequest(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<ExplainBlockedRequestOutput>> {
  try {
    extractCallerAccountId(forgeContext);
    const obj = assertPlainObject(rawPayload, 'input');
    const requestId = assertRequestId(obj.requestId, 'requestId');
    const request = await services.store.requireRequest(requestId);

    const signalLines =
      request.signals.length > 0
        ? request.signals
            .map(
              (s) =>
                `${s.signal} (${s.contribution >= 0 ? `+${s.contribution}` : s.contribution}): ${s.observedValue}`
            )
            .join('; ')
        : 'no elevated risk signals recorded';

    const summary =
      request.status === 'denied'
        ? `${request.id} (${request.payloadPreview}) was denied${
            request.matchedPolicyId
              ? ` by policy ${request.matchedPolicyId}`
              : ''
          }. Score: ${request.riskScore}/100 (${request.riskBand.toUpperCase()}). Signals: ${signalLines}.`
        : request.status === 'pending'
          ? `${request.id} (${request.payloadPreview}) is pending human clearance. Score: ${request.riskScore}/100 (${request.riskBand.toUpperCase()}). Signals: ${signalLines}.`
          : `${request.id} (${request.payloadPreview}) is currently '${request.status}'. Score: ${request.riskScore}/100 (${request.riskBand.toUpperCase()}). Signals: ${signalLines}.`;

    return {
      ok: true,
      id: request.id,
      status: request.status,
      riskScore: request.riskScore,
      riskBand: request.riskBand,
      signals: request.signals,
      ...(request.matchedPolicyId
        ? { matchedPolicyId: request.matchedPolicyId }
        : {}),
      ...(request.decisionNote ? { decisionNote: request.decisionNote } : {}),
      summary,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}

/**
 * Ward Rovo Agent Action 3: `rovo-decide-request`
 * Answers: "Approve WQ-17" (asks for confirmation first per F14!)
 */
export async function handleRovoDecideRequest(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<RovoDecideRequestOutput>> {
  try {
    const callerAccountId = extractCallerAccountId(forgeContext);
    const obj = assertPlainObject(rawPayload, 'input');
    const requestId = assertRequestId(obj.requestId, 'requestId');
    if (obj.decision !== 'approve' && obj.decision !== 'deny') {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'decision',
        message: "Field 'decision' must be 'approve' or 'deny'.",
        example: 'approve',
      });
    }
    const decision = obj.decision;
    const confirmed = obj.confirmed === true;
    const note =
      typeof obj.note === 'string' && obj.note.trim().length > 0
        ? obj.note.trim()
        : undefined;

    const request = await services.store.requireRequest(requestId);

    // Enforce interactive confirmation before executing state change from Rovo chat
    if (!confirmed) {
      return {
        ok: true,
        requiresConfirmation: true,
        confirmationPrompt: `Please confirm you want to ${decision.toUpperCase()} ${request.id}: "${request.payloadPreview}" requested by ${request.agentDisplayName} (risk score ${request.riskScore}/100, ${request.riskBand.toUpperCase()}).`,
        message: 'Awaiting explicit human confirmation before recording decision.',
      };
    }

    if (
      request.approverAccountId &&
      request.approverAccountId !== callerAccountId
    ) {
      throw new WardqueueError({
        code: 'PERMISSION_DENIED',
        message: `Request ${request.id} is routed to approver '${request.approverAccountId}'. Use the Approval Queue as an administrator to override.`,
      });
    }

    const nowIso = services.clock ? services.clock() : new Date().toISOString();
    let updated = await services.store.decidePendingRequest({
      requestId,
      actorAccountId: callerAccountId,
      decision,
      note,
      nowIso,
    });

    await services.audit.writeEvent({
      requestId: updated.id,
      eventType: decision === 'approve' ? 'approved' : 'denied',
      actor: callerAccountId,
      at: nowIso,
      details: {
        channel: 'rovo_ward_agent',
        ...(note ? { note } : {}),
      },
      snapshotHash: updated.payloadHash,
    });

    if (decision === 'approve') {
      updated = await services.execution.executeClearedRequest({
        requestId: updated.id,
        actor: callerAccountId,
        nowIso,
      });
    }

    return {
      ok: true,
      requiresConfirmation: false,
      request: updated,
      message:
        decision === 'approve'
          ? `Approved and executed ${updated.id} (${updated.payloadPreview}).`
          : `Denied ${updated.id} (${updated.payloadPreview}).`,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}
