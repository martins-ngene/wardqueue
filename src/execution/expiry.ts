import { AuditService } from '../audit';
import { buildRequestExpiredNoticeAdf } from '../context';
import { WardqueueStore } from '../storage';
import { ExecutionEngine } from './engine';

export interface ExpirySweepSummary {
  checkedCount: number;
  expiredIds: string[];
  sweptAt: string;
}

/**
 * Scheduled Trigger Handler (`scheduledTrigger` key: `expire-requests`, F13).
 *
 * Platform invariant: NEVER calls Teamwork Graph (scheduled jobs run without a user context).
 * Transitions stale `pending` requests past `expiresAt` to `expired`, writes audit events,
 * and posts idempotent expiry notices via ExecutionEngine.
 */
export async function expireStalePendingRequests(params: {
  store: WardqueueStore;
  audit: AuditService;
  execution?: ExecutionEngine;
  nowIso?: string;
}): Promise<ExpirySweepSummary> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const { items: pending } = await params.store.queryRequests({
    status: 'pending',
    limit: 500,
  });

  const expiredIds: string[] = [];

  for (const req of pending) {
    if (nowMs < Date.parse(req.expiresAt)) {
      continue;
    }

    const expired = await params.store.expirePendingRequest(req.id);
    if (!expired) {
      continue;
    }

    expiredIds.push(expired.id);

    await params.audit.writeEvent({
      requestId: expired.id,
      eventType: 'expired',
      actor: 'system',
      at: nowIso,
      details: {
        expiresAt: expired.expiresAt,
        sweptAt: nowIso,
      },
      snapshotHash: expired.payloadHash,
    });

    if (params.execution && expired.relatedIssueKey) {
      await params.execution.deliverSystemIssueNotification({
        issueKey: expired.relatedIssueKey,
        adfBody: buildRequestExpiredNoticeAdf(expired),
        idempotencyKey: `expire-notice:${expired.id}`,
        requestId: expired.id,
        nowIso,
      });
    }
  }

  return {
    checkedCount: pending.length,
    expiredIds,
    sweptAt: nowIso,
  };
}
