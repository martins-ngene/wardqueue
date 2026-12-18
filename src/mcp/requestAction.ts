import {
  buildApprovalRequestMentionAdf,
  routeApprover,
} from '../context';
import { evaluateRequest } from '../policy';
import {
  AgentRequestDTO,
  McpActionEnvelope,
  RequestActionOutput,
  toMcpFailure,
  validateRequestActionInput,
} from '../types';
import {
  extractCallerAccountId,
  ForgeInvocationContext,
  WardqueueServices,
} from './container';

const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * Forge Action Handler: `request-action` (exposed as MCP tool via `rovo:mcp`).
 */
export async function handleRequestAction(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<RequestActionOutput>> {
  try {
    const sponsorAccountId = extractCallerAccountId(forgeContext);
    const input = validateRequestActionInput(rawPayload);
    const nowIso = services.clock ? services.clock() : new Date().toISOString();

    await services.store.recordMcpPing(nowIso);

    // Idempotency check on (sponsorAccountId, idempotencyKey)
    const existing = await services.store.findRequestByIdempotency(
      sponsorAccountId,
      input.idempotencyKey
    );
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        status: existing.status,
        riskScore: existing.riskScore,
        riskBand: existing.riskBand,
        signals: existing.signals,
        ...(existing.status === 'pending'
          ? { retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS }
          : {}),
        ...(existing.executionResult
          ? { executionResult: existing.executionResult }
          : {}),
        message: `Idempotent replay of existing request ${existing.id} (status: ${existing.status}).`,
      };
    }

    const agentClient = input.agentClient ?? 'custom';
    const agentId = input.agentId ?? `${agentClient}:${sponsorAccountId}`;
    const agentDisplayName =
      input.agentDisplayName ??
      (agentClient === 'claude-code'
        ? 'Claude Code'
        : agentClient === 'cursor'
          ? 'Cursor'
          : agentClient === 'rovo-dev'
            ? 'Rovo Dev'
            : agentClient === 'rovo-studio'
              ? 'Rovo Studio Agent'
              : 'Connected MCP Agent');

    // Verify agent is not revoked before reading prior profile state for scoring
    const priorProfile = await services.store.getAgent(agentId);
    const upsertedProfile = await services.store.upsertAgentOnRequest({
      agentId,
      displayName: agentDisplayName,
      client: agentClient,
      sponsorAccountId,
      nowIso,
      incrementRequests: true,
    });

    // Collect live context from Jira, JSM, Bitbucket, TWG (asUser), and freeze windows
    const collected = await services.contextCollector.collect({
      actionType: input.actionType,
      targetRef: input.targetRef,
      relatedIssueKey: input.relatedIssueKey,
      sponsorAccountId,
      agentId,
      origin: 'user_action',
    });

    const policies = await services.store.listPolicies();
    const evaluation = evaluateRequest({
      actionType: input.actionType,
      targetRef: input.targetRef,
      relatedIssueKey: input.relatedIssueKey,
      payload: input.payload,
      context: {
        ...collected,
        // Score against prior established history so an agent's very first request is scored accurately
        agentProfile: priorProfile ?? { ...upsertedProfile, totalRequests: 0 },
      },
      policies,
      nowIso,
    });

    const requestId = await services.store.allocateRequestId();
    const settings = await services.store.getSettings();
    const expiresAt = new Date(
      Date.parse(nowIso) + settings.requestTtlHours * 3600 * 1000
    ).toISOString();

    const snapshot = await services.snapshots.insertSnapshot({
      requestId,
      actionType: input.actionType,
      targetRef: input.targetRef,
      payload: input.payload,
      createdBySponsorAccountId: sponsorAccountId,
      createdAt: nowIso,
    });

    const routed =
      evaluation.decisionStatus === 'pending'
        ? routeApprover({
            strategy: evaluation.requiredApproverStrategy,
            riskBand: evaluation.riskBand,
            riskScore: evaluation.riskScore,
            sponsorAccountId,
            namedApproverAccountId: evaluation.namedApproverAccountId,
            issue: collected.issue,
            teamOwnership: collected.teamOwnership,
          })
        : undefined;

    const initialRequest: AgentRequestDTO = {
      id: requestId,
      agentId,
      agentDisplayName,
      agentClient,
      sponsorAccountId,
      actionType: input.actionType,
      targetRef: input.targetRef,
      ...(input.relatedIssueKey
        ? { relatedIssueKey: input.relatedIssueKey }
        : {}),
      payload: input.payload,
      payloadPreview: evaluation.payloadPreview,
      payloadHash: snapshot.payloadHash,
      reason: input.reason,
      status: evaluation.decisionStatus,
      riskScore: evaluation.riskScore,
      riskBand: evaluation.riskBand,
      signals: evaluation.signals,
      ...(evaluation.matchedPolicy
        ? { matchedPolicyId: evaluation.matchedPolicy.id }
        : {}),
      ...(routed?.approverAccountId
        ? { approverAccountId: routed.approverAccountId }
        : {}),
      ...(routed?.approverTeamName
        ? { approverTeamName: routed.approverTeamName }
        : {}),
      createdAt: nowIso,
      expiresAt,
      idempotencyKey: input.idempotencyKey,
    };

    const { request: persisted, createdNew } =
      await services.store.createRequest(initialRequest);
    if (!createdNew) {
      return {
        ok: true,
        id: persisted.id,
        status: persisted.status,
        riskScore: persisted.riskScore,
        riskBand: persisted.riskBand,
        signals: persisted.signals,
        ...(persisted.status === 'pending'
          ? { retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS }
          : {}),
        ...(persisted.executionResult
          ? { executionResult: persisted.executionResult }
          : {}),
        message: `Idempotent replay of existing request ${persisted.id}.`,
      };
    }

    await services.audit.writeEvent({
      requestId: persisted.id,
      eventType: 'request_submitted',
      actor: agentId,
      at: nowIso,
      details: {
        actionType: persisted.actionType,
        targetRef: persisted.targetRef,
        sponsorAccountId,
        reason: persisted.reason,
      },
      snapshotHash: snapshot.payloadHash,
    });

    await services.audit.writeEvent({
      requestId: persisted.id,
      eventType: 'risk_scored',
      actor: 'system',
      at: nowIso,
      details: {
        riskScore: persisted.riskScore,
        riskBand: persisted.riskBand,
        signalCount: persisted.signals.length,
        matchedPolicyId: persisted.matchedPolicyId ?? null,
      },
      snapshotHash: snapshot.payloadHash,
    });

    if (evaluation.decisionStatus === 'denied') {
      await services.audit.writeEvent({
        requestId: persisted.id,
        eventType: 'denied',
        actor: 'system',
        at: nowIso,
        details: {
          reason: evaluation.explanation,
          matchedPolicyId: persisted.matchedPolicyId ?? null,
        },
        snapshotHash: snapshot.payloadHash,
      });

      return {
        ok: true,
        id: persisted.id,
        status: 'denied',
        riskScore: persisted.riskScore,
        riskBand: 'blocked',
        signals: persisted.signals,
        message: evaluation.explanation,
      };
    }

    if (evaluation.decisionStatus === 'auto_allowed') {
      await services.audit.writeEvent({
        requestId: persisted.id,
        eventType: 'auto_allowed',
        actor: 'system',
        at: nowIso,
        details: { explanation: evaluation.explanation },
        snapshotHash: snapshot.payloadHash,
      });

      const executed = await services.execution.executeClearedRequest({
        requestId: persisted.id,
        actor: 'system',
        nowIso,
      });

      return {
        ok: true,
        id: executed.id,
        status: executed.status,
        riskScore: executed.riskScore,
        riskBand: executed.riskBand,
        signals: executed.signals,
        ...(executed.executionResult
          ? { executionResult: executed.executionResult }
          : {}),
        message: `${evaluation.explanation} Action executed immediately.`,
      };
    }

    // Status is 'pending' -> record routing + deliver idempotent @mention notification
    await services.audit.writeEvent({
      requestId: persisted.id,
      eventType: 'routed_to_approver',
      actor: 'system',
      at: nowIso,
      details: {
        approverAccountId: persisted.approverAccountId ?? null,
        approverTeamName: persisted.approverTeamName ?? null,
        routingSource: routed?.source ?? 'unassigned_queue',
        expiresAt: persisted.expiresAt,
      },
      snapshotHash: snapshot.payloadHash,
    });

    if (persisted.relatedIssueKey) {
      await services.execution.deliverSystemIssueNotification({
        issueKey: persisted.relatedIssueKey,
        adfBody: buildApprovalRequestMentionAdf(persisted),
        idempotencyKey: `approval-mention:${persisted.id}`,
        requestId: persisted.id,
        nowIso,
      });
    }

    return {
      ok: true,
      id: persisted.id,
      status: 'pending',
      riskScore: persisted.riskScore,
      riskBand: persisted.riskBand,
      signals: persisted.signals,
      retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
      message: `${evaluation.explanation} Queued as ${persisted.id}; poll get_request_status every ${DEFAULT_RETRY_AFTER_SECONDS}s.`,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}
