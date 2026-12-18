import {
  GetRequestStatusOutput,
  McpActionEnvelope,
  toMcpFailure,
  validateGetRequestStatusInput,
  WardqueueError,
} from '../types';
import {
  extractCallerAccountId,
  ForgeInvocationContext,
  WardqueueServices,
} from './container';

const DEFAULT_POLL_SECONDS = 60;

/**
 * Forge Action Handler: `get-request-status` (exposed via `rovo:mcp`).
 */
export async function handleGetRequestStatus(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<GetRequestStatusOutput>> {
  try {
    const callerAccountId = extractCallerAccountId(forgeContext);
    const input = validateGetRequestStatusInput(rawPayload);
    const nowIso = services.clock ? services.clock() : new Date().toISOString();

    let request = await services.store.requireRequest(input.requestId);

    if (
      request.sponsorAccountId !== callerAccountId &&
      request.approverAccountId !== callerAccountId &&
      request.decidedByAccountId !== callerAccountId
    ) {
      throw new WardqueueError({
        code: 'PERMISSION_DENIED',
        message: `You do not have permission to inspect request '${input.requestId}'.`,
      });
    }

    // Lazily transition past-due pending request to 'expired' on poll
    if (
      request.status === 'pending' &&
      Date.parse(nowIso) >= Date.parse(request.expiresAt)
    ) {
      const expired = await services.store.expirePendingRequest(request.id);
      if (expired) {
        request = expired;
        await services.audit.writeEvent({
          requestId: expired.id,
          eventType: 'expired',
          actor: 'system',
          at: nowIso,
          details: { expiresAt: expired.expiresAt, detectedOnPoll: true },
          snapshotHash: expired.payloadHash,
        });
      }
    }

    return {
      ok: true,
      id: request.id,
      status: request.status,
      riskScore: request.riskScore,
      riskBand: request.riskBand,
      ...(request.decidedByAccountId
        ? { decidedByAccountId: request.decidedByAccountId }
        : {}),
      ...(request.decisionNote ? { decisionNote: request.decisionNote } : {}),
      ...(request.executionResult
        ? { executionResult: request.executionResult }
        : {}),
      ...(request.status === 'pending'
        ? { retryAfterSeconds: DEFAULT_POLL_SECONDS }
        : {}),
      expiresAt: request.expiresAt,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}
