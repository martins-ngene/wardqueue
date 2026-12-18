import { AuditService, SnapshotService } from '../audit';
import { AdfDocument } from '../context';
import { isExecutableStatus, WardqueueStore } from '../storage';
import { AgentRequestDTO, sanitizeErrorMessage, WardqueueError } from '../types';
import {
  AtlassianWriteTransport,
  dispatchActionByType,
  ForgeAtlassianWriteTransport,
} from './executors';

const EXEC_LEDGER_KEY = (actionType: string, idempotencyKey: string) =>
  `wq:exec-ledger:${actionType}:${idempotencyKey}`;

export interface ExecutionLedgerRecord {
  requestId: string;
  actionType: string;
  idempotencyKey: string;
  executedAt: string;
  result: Record<string, unknown>;
}

/**
 * Idempotent Execution Engine (Lane D, Section 6.1 F8).
 *
 * Security invariants enforced here:
 * 1. Refuses to execute unless status is `approved` or `auto_allowed` (or single-retry of a previously cleared `failed` request).
 * 2. Refuses to execute if the agent profile has been revoked.
 * 3. Verifies immutable SHA-256 payload snapshot before calling Jira/Bitbucket/JSM.
 * 4. Guarantees idempotency via insert-only `wq:exec-ledger:*` keyed on `(actionType, idempotencyKey)`.
 * 5. Records every step (`execution_started`, `executed` / `execution_failed`) in the append-only audit log.
 */
export class ExecutionEngine {
  private readonly transport: AtlassianWriteTransport;

  constructor(
    private readonly store: WardqueueStore,
    private readonly audit: AuditService,
    private readonly snapshots: SnapshotService,
    transport?: AtlassianWriteTransport
  ) {
    this.transport = transport ?? new ForgeAtlassianWriteTransport();
  }

  async executeClearedRequest(params: {
    requestId: string;
    actor: string;
    nowIso?: string;
    isRetry?: boolean;
  }): Promise<AgentRequestDTO> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const request = await this.store.requireRequest(params.requestId);

    if (!request.idempotencyKey || request.idempotencyKey.trim().length === 0) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'idempotencyKey',
        message: 'Execution requires a non-empty idempotencyKey.',
      });
    }

    // Invariant 1: Strict clearance check
    if (params.isRetry) {
      if (request.status !== 'failed') {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          message: `Only requests in 'failed' status can be retried (current status: '${request.status}').`,
        });
      }
      if ((request.retryCount ?? 0) >= 1) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          message: `Request '${request.id}' has already used its single allowed retry.`,
        });
      }
      const trail = await this.audit.getTrailForRequest(request.id);
      const hadClearance = trail.some(
        (evt) => evt.eventType === 'approved' || evt.eventType === 'auto_allowed'
      );
      if (!hadClearance) {
        throw new WardqueueError({
          code: 'PERMISSION_DENIED',
          message: `Request '${request.id}' has no recorded approval or auto-allow clearance and cannot execute.`,
        });
      }
    } else if (!isExecutableStatus(request.status)) {
      throw new WardqueueError({
        code: 'PERMISSION_DENIED',
        message: `Refusing execution: request '${request.id}' status is '${request.status}' (must be 'approved' or 'auto_allowed').`,
      });
    }

    // Invariant 2: Agent revocation check
    const agent = await this.store.getAgent(request.agentId);
    if (agent?.revoked) {
      throw new WardqueueError({
        code: 'AGENT_REVOKED',
        message: `Agent '${request.agentId}' is revoked; execution aborted.`,
      });
    }

    // Invariant 3: Verify SHA-256 payload snapshot matches approved payload
    await this.snapshots.verifyRequestMatchesSnapshot(request);

    // Invariant 4: Idempotency ledger check before side effects
    const ledgerKey = EXEC_LEDGER_KEY(
      request.actionType,
      `${request.sponsorAccountId}:${request.idempotencyKey}`
    );
    const existingLedger =
      await this.store.kv.get<ExecutionLedgerRecord>(ledgerKey);
    if (existingLedger) {
      if (request.status !== 'executed') {
        return this.store.recordExecutionOutcome({
          requestId: request.id,
          succeeded: true,
          result: { ...existingLedger.result, deduplicated: true },
          nowIso,
          isRetry: params.isRetry,
        });
      }
      return request;
    }

    await this.audit.writeEvent({
      requestId: request.id,
      eventType: 'execution_started',
      actor: params.actor,
      at: nowIso,
      details: {
        actionType: request.actionType,
        targetRef: request.targetRef,
        idempotencyKey: request.idempotencyKey,
        isRetry: Boolean(params.isRetry),
      },
      snapshotHash: request.payloadHash,
    });

    try {
      const result = await dispatchActionByType({
        actionType: request.actionType,
        targetRef: request.targetRef,
        payload: request.payload,
        requestId: request.id,
        transport: this.transport,
      });

      await this.store.kv.insertIfAbsent<ExecutionLedgerRecord>(ledgerKey, {
        requestId: request.id,
        actionType: request.actionType,
        idempotencyKey: request.idempotencyKey,
        executedAt: nowIso,
        result,
      });

      const updated = await this.store.recordExecutionOutcome({
        requestId: request.id,
        succeeded: true,
        result,
        nowIso,
        isRetry: params.isRetry,
      });

      await this.audit.writeEvent({
        requestId: request.id,
        eventType: 'executed',
        actor: 'system',
        at: nowIso,
        details: { result },
        snapshotHash: request.payloadHash,
      });

      return updated;
    } catch (err) {
      const safeError =
        err instanceof WardqueueError
          ? err.message
          : sanitizeErrorMessage(
              err instanceof Error ? err.message : 'Execution failed'
            );

      const failurePayload = { error: safeError };
      await this.store.recordExecutionOutcome({
        requestId: request.id,
        succeeded: false,
        result: failurePayload,
        nowIso,
        isRetry: params.isRetry,
      });

      await this.audit.writeEvent({
        requestId: request.id,
        eventType: 'execution_failed',
        actor: 'system',
        at: nowIso,
        details: failurePayload,
        snapshotHash: request.payloadHash,
      });

      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: safeError,
      });
    }
  }

  /**
   * Idempotent delivery of Wardqueue's own Jira `@mention` and expiry notifications.
   * Ensures every single Jira write in the app goes through the execution engine with an idempotency key.
   */
  async deliverSystemIssueNotification(params: {
    issueKey: string;
    adfBody: AdfDocument;
    idempotencyKey: string;
    requestId: string;
    nowIso?: string;
  }): Promise<{ delivered: boolean; deduplicated?: boolean }> {
    if (!params.idempotencyKey || params.idempotencyKey.trim().length === 0) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'idempotencyKey',
        message: 'Notification delivery requires a non-empty idempotencyKey.',
      });
    }

    const nowIso = params.nowIso ?? new Date().toISOString();
    const ledgerKey = EXEC_LEDGER_KEY('system.notify', params.idempotencyKey);
    const existing = await this.store.kv.get<ExecutionLedgerRecord>(ledgerKey);
    if (existing) {
      return { delivered: true, deduplicated: true };
    }

    try {
      const result = await this.transport.addJiraComment(
        params.issueKey,
        params.adfBody
      );
      await this.store.kv.insertIfAbsent<ExecutionLedgerRecord>(ledgerKey, {
        requestId: params.requestId,
        actionType: 'system.notify',
        idempotencyKey: params.idempotencyKey,
        executedAt: nowIso,
        result,
      });
      return { delivered: true };
    } catch {
      // Notifications are best-effort and must not crash request queueing if the issue forbids comments
      return { delivered: false };
    }
  }
}
