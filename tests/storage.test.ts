import { describe, expect, it } from 'vitest';
import {
  canTransitionStatus,
  InMemoryKvAdapter,
  runSqlMigrations,
  SQL_MIGRATIONS,
  WardqueueStore,
} from '../src/storage';
import { AgentRequestDTO } from '../src/types';

function makePendingRequest(overrides: Partial<AgentRequestDTO> = {}): AgentRequestDTO {
  return {
    id: 'WQ-1',
    agentId: 'claude-code-1',
    agentDisplayName: 'Claude Code',
    agentClient: 'claude-code',
    sponsorAccountId: 'acct-dev-1',
    actionType: 'bitbucket.merge_pr',
    targetRef: 'lumen-pay/api#42',
    relatedIssueKey: 'PAY-231',
    payload: { targetBranch: 'main' },
    payloadPreview: 'Merge PR #42 -> main',
    payloadHash: 'abc123hash',
    reason: 'Merge hotfix',
    status: 'pending',
    riskScore: 78,
    riskBand: 'high',
    signals: [],
    approverAccountId: 'acct-lead-1',
    createdAt: '2026-12-18T10:00:00.000Z',
    expiresAt: '2026-12-18T14:00:00.000Z',
    idempotencyKey: 'idem-1',
    ...overrides,
  };
}

describe('storage layer, SQL migrations, and request status machine', () => {
  it('applies all SQL DDL migrations cleanly and forbids UPDATE/DELETE in migrations', async () => {
    const executed: string[] = [];
    const versions = await runSqlMigrations({
      executeDDL: async (sql) => {
        executed.push(sql);
      },
    });
    expect(versions).toEqual([1, 2]);
    expect(executed.length).toBe(
      SQL_MIGRATIONS.reduce((acc, m) => acc + m.upSql.length, 0)
    );
    for (const stmt of executed) {
      expect(stmt.toUpperCase()).not.toContain('DELETE ');
      expect(stmt.toUpperCase()).not.toContain('UPDATE ');
    }
  });

  it('blocks overwrite or removal of immutable audit/snapshot keys in KvAdapter', async () => {
    const kv = new InMemoryKvAdapter();
    expect(await kv.insertIfAbsent('wq:snapshot:WQ-1', { hash: 'h1' })).toBe(true);
    expect(await kv.insertIfAbsent('wq:snapshot:WQ-1', { hash: 'h2' })).toBe(false);

    await expect(kv.set('wq:snapshot:WQ-1', { hash: 'h2' })).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    await expect(kv.removeMutable('wq:audit:evt-1')).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
  });

  it('enforces request status machine transitions and single-retry limit', () => {
    expect(canTransitionStatus('pending', 'approved')).toBe(true);
    expect(canTransitionStatus('pending', 'executed')).toBe(false);
    expect(canTransitionStatus('approved', 'executed')).toBe(true);
    expect(canTransitionStatus('denied', 'approved')).toBe(false);
    expect(canTransitionStatus('failed', 'executed', 0)).toBe(true);
    expect(canTransitionStatus('failed', 'executed', 1)).toBe(false);
  });

  it('enforces idempotency on (sponsorAccountId, idempotencyKey) and separation of duties on high-risk approval', async () => {
    const store = new WardqueueStore(new InMemoryKvAdapter());
    const id = await store.allocateRequestId();
    expect(id).toBe('WQ-1');

    const req = makePendingRequest({ id });
    const first = await store.createRequest(req);
    expect(first.createdNew).toBe(true);

    const duplicate = await store.createRequest({ ...req, id: 'WQ-2' });
    expect(duplicate.createdNew).toBe(false);
    expect(duplicate.request.id).toBe('WQ-1');

    // Sponsor trying to self-approve HIGH risk request -> SEPARATION_OF_DUTIES
    await expect(
      store.decidePendingRequest({
        requestId: 'WQ-1',
        actorAccountId: 'acct-dev-1',
        decision: 'approve',
        nowIso: '2026-12-18T11:00:00.000Z',
      })
    ).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES' });

    // Team lead approves -> succeeds
    const approved = await store.decidePendingRequest({
      requestId: 'WQ-1',
      actorAccountId: 'acct-lead-1',
      decision: 'approve',
      note: 'Verified incident mitigation',
      nowIso: '2026-12-18T11:05:00.000Z',
    });
    expect(approved.status).toBe('approved');

    // Second approver acting on already-approved request -> ALREADY_DECIDED
    await expect(
      store.decidePendingRequest({
        requestId: 'WQ-1',
        actorAccountId: 'acct-lead-2',
        decision: 'approve',
        nowIso: '2026-12-18T11:05:01.000Z',
      })
    ).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
  });

  it('tracks rolling 20-request agent approval rate and blocks revoked agents', async () => {
    const store = new WardqueueStore(new InMemoryKvAdapter());
    await store.upsertAgentOnRequest({
      agentId: 'cursor-1',
      displayName: 'Cursor Agent',
      client: 'cursor',
      sponsorAccountId: 'acct-dev-1',
      nowIso: '2026-12-18T10:00:00.000Z',
      incrementRequests: true,
    });

    await store.recordAgentDecisionOutcome('cursor-1', 'approved');
    await store.recordAgentDecisionOutcome('cursor-1', 'denied');
    const profile = await store.getAgent('cursor-1');
    expect(profile?.approvalRate).toBe(0.5);

    await store.setAgentRevoked('cursor-1', true);
    await expect(
      store.upsertAgentOnRequest({
        agentId: 'cursor-1',
        displayName: 'Cursor Agent',
        client: 'cursor',
        sponsorAccountId: 'acct-dev-1',
        nowIso: '2026-12-18T10:10:00.000Z',
        incrementRequests: true,
      })
    ).rejects.toMatchObject({ code: 'AGENT_REVOKED' });
  });
});
