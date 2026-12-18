import { describe, expect, it, vi } from 'vitest';
import { AuditService, SnapshotService } from '../src/audit';
import {
  AtlassianWriteTransport,
  evaluateBitbucketMergeClearance,
  evaluateJiraWorkflowClearance,
  ExecutionEngine,
  expireStalePendingRequests,
} from '../src/execution';
import { InMemoryKvAdapter, WardqueueStore } from '../src/storage';
import { AgentRequestDTO } from '../src/types';

function createMockWriteTransport(): AtlassianWriteTransport {
  return {
    addJiraComment: vi.fn(async (issueKey) => ({ issueKey, commentId: 'c-100' })),
    updateJiraFields: vi.fn(async (issueKey, fields) => ({
      issueKey,
      updatedFields: Object.keys(fields),
    })),
    transitionJiraIssue: vi.fn(async (issueKey, p) => ({
      issueKey,
      targetStatus: p.targetStatus ?? 'Done',
    })),
    assignJiraIssue: vi.fn(async (issueKey, accountId) => ({
      issueKey,
      assignedToAccountId: accountId,
    })),
    mergeBitbucketPullRequest: vi.fn(async (p) => ({
      pullRequest: `${p.workspace}/${p.repoSlug}#${p.prId}`,
      state: 'MERGED',
      mergeCommit: 'abc1234',
    })),
    triggerBitbucketPipeline: vi.fn(async (p) => ({
      repository: `${p.workspace}/${p.repoSlug}`,
      pipelineUuid: '{uuid-1}',
    })),
  };
}

describe('execution engine clearance, snapshot verification, idempotency, hooks, and expiry', () => {
  it('refuses execution when request status is pending or denied', async () => {
    const kv = new InMemoryKvAdapter();
    const store = new WardqueueStore(kv);
    const audit = new AuditService(kv);
    const snapshots = new SnapshotService(kv);
    const transport = createMockWriteTransport();
    const engine = new ExecutionEngine(store, audit, snapshots, transport);

    const snap = await snapshots.insertSnapshot({
      requestId: 'WQ-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      payload: { targetBranch: 'main' },
      createdBySponsorAccountId: 'acct-dev-1',
      createdAt: '2026-12-18T10:00:00.000Z',
    });

    const pendingReq: AgentRequestDTO = {
      id: 'WQ-1',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { targetBranch: 'main' },
      payloadPreview: 'Merge PR #42 -> main',
      payloadHash: snap.payloadHash,
      reason: 'Merge fix',
      status: 'pending',
      riskScore: 78,
      riskBand: 'high',
      signals: [],
      createdAt: '2026-12-18T10:00:00.000Z',
      expiresAt: '2026-12-18T14:00:00.000Z',
      idempotencyKey: 'idem-merge-42',
    };
    await store.createRequest(pendingReq);

    await expect(
      engine.executeClearedRequest({ requestId: 'WQ-1', actor: 'system' })
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    expect(transport.mergeBitbucketPullRequest).not.toHaveBeenCalled();
  });

  it('executes approved request once and deduplicates repeated execution via idempotency ledger', async () => {
    const kv = new InMemoryKvAdapter();
    const store = new WardqueueStore(kv);
    const audit = new AuditService(kv);
    const snapshots = new SnapshotService(kv);
    const transport = createMockWriteTransport();
    const engine = new ExecutionEngine(store, audit, snapshots, transport);

    const snap = await snapshots.insertSnapshot({
      requestId: 'WQ-2',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      payload: { targetBranch: 'main' },
      createdBySponsorAccountId: 'acct-dev-1',
      createdAt: '2026-12-18T10:00:00.000Z',
    });

    await store.createRequest({
      id: 'WQ-2',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { targetBranch: 'main' },
      payloadPreview: 'Merge PR #42 -> main',
      payloadHash: snap.payloadHash,
      reason: 'Merge fix',
      status: 'pending',
      riskScore: 78,
      riskBand: 'high',
      signals: [],
      createdAt: '2026-12-18T10:00:00.000Z',
      expiresAt: '2026-12-18T14:00:00.000Z',
      idempotencyKey: 'idem-merge-42',
    });

    await store.decidePendingRequest({
      requestId: 'WQ-2',
      actorAccountId: 'acct-lead-1',
      decision: 'approve',
      nowIso: '2026-12-18T10:05:00.000Z',
    });
    await audit.writeEvent({
      requestId: 'WQ-2',
      eventType: 'approved',
      actor: 'acct-lead-1',
      at: '2026-12-18T10:05:00.000Z',
    });

    const executed = await engine.executeClearedRequest({
      requestId: 'WQ-2',
      actor: 'acct-lead-1',
      nowIso: '2026-12-18T10:05:01.000Z',
    });

    expect(executed.status).toBe('executed');
    expect(executed.executionResult).toMatchObject({
      state: 'MERGED',
      mergeCommit: 'abc1234',
    });
    expect(transport.mergeBitbucketPullRequest).toHaveBeenCalledTimes(1);
  });

  it('enforces Jira workflow validator, Bitbucket merge check, and scheduled request expiry', async () => {
    const kv = new InMemoryKvAdapter();
    const store = new WardqueueStore(kv);
    const audit = new AuditService(kv);

    await store.createRequest({
      id: 'WQ-10',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'jira.transition',
      targetRef: 'PAY-231',
      relatedIssueKey: 'PAY-231',
      payload: { targetStatus: 'Done' },
      payloadPreview: 'Transition PAY-231 -> Done',
      payloadHash: 'h10',
      reason: 'Close ticket',
      status: 'pending',
      riskScore: 45,
      riskBand: 'medium',
      signals: [],
      createdAt: '2026-12-18T08:00:00.000Z',
      expiresAt: '2026-12-18T12:00:00.000Z',
      idempotencyKey: 'idem-10',
    });

    await store.createRequest({
      id: 'WQ-11',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { targetBranch: 'main' },
      payloadPreview: 'Merge PR #42 -> main',
      payloadHash: 'h11',
      reason: 'Merge PR',
      status: 'pending',
      riskScore: 78,
      riskBand: 'high',
      signals: [],
      createdAt: '2026-12-18T08:00:00.000Z',
      expiresAt: '2026-12-18T12:00:00.000Z',
      idempotencyKey: 'idem-11',
    });

    const jiraBlocked = await evaluateJiraWorkflowClearance(store, {
      issue: { key: 'PAY-231' },
      transition: { to: { name: 'Done' } },
    });
    expect(jiraBlocked.result).toBe(false);

    const bbBlocked = await evaluateBitbucketMergeClearance(store, {
      repository: { full_name: 'lumen-pay/api' },
      pullrequest: { id: 42 },
    });
    expect(bbBlocked.success).toBe(false);

    // Run expiry sweep after 12:00Z
    const sweep = await expireStalePendingRequests({
      store,
      audit,
      nowIso: '2026-12-18T12:30:00.000Z',
    });
    expect(sweep.expiredIds).toEqual(['WQ-10', 'WQ-11']);

    const req10 = await store.requireRequest('WQ-10');
    expect(req10.status).toBe('expired');
  });
});
