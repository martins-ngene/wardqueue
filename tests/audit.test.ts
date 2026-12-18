import { describe, expect, it } from 'vitest';
import {
  AuditService,
  buildAuditCsvExport,
  computePayloadSnapshotHash,
  escapeCsvCell,
  SnapshotService,
} from '../src/audit';
import { InMemoryKvAdapter } from '../src/storage';
import { AgentRequestDTO } from '../src/types';

describe('append-only audit writer, SHA-256 snapshot service, and CSV exporter', () => {
  it('computes identical SHA-256 snapshot hashes regardless of payload key order and blocks payload tampering', async () => {
    const kv = new InMemoryKvAdapter();
    const snapshots = new SnapshotService(kv);

    const h1 = computePayloadSnapshotHash({
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      payload: { targetBranch: 'main', mergeStrategy: 'squash' },
    });
    const h2 = computePayloadSnapshotHash({
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      payload: { mergeStrategy: 'squash', targetBranch: 'main' },
    });
    expect(h1.payloadHash).toBe(h2.payloadHash);

    const snap = await snapshots.insertSnapshot({
      requestId: 'WQ-17',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      payload: { targetBranch: 'main', mergeStrategy: 'squash' },
      createdBySponsorAccountId: 'acct-dev-1',
      createdAt: '2026-12-18T10:00:00.000Z',
    });

    const validRequest: AgentRequestDTO = {
      id: 'WQ-17',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { mergeStrategy: 'squash', targetBranch: 'main' },
      payloadPreview: 'Merge PR #42 -> main',
      payloadHash: snap.payloadHash,
      reason: 'Fix retry',
      status: 'approved',
      riskScore: 78,
      riskBand: 'high',
      signals: [],
      createdAt: '2026-12-18T10:00:00.000Z',
      expiresAt: '2026-12-18T14:00:00.000Z',
      idempotencyKey: 'idem-17',
    };

    await expect(
      snapshots.verifyRequestMatchesSnapshot(validRequest)
    ).resolves.toBeUndefined();

    // Tamper with targetBranch after approval -> verification rejects execution!
    const tamperedRequest: AgentRequestDTO = {
      ...validRequest,
      payload: { mergeStrategy: 'force', targetBranch: 'release/prod' },
    };
    await expect(
      snapshots.verifyRequestMatchesSnapshot(tamperedRequest)
    ).rejects.toMatchObject({ code: 'EXECUTION_FAILED' });
  });

  it('maintains hash-chained append-only audit trails and verifies chain integrity', async () => {
    const kv = new InMemoryKvAdapter();
    const audit = new AuditService(kv);

    const e1 = await audit.writeEvent({
      requestId: 'WQ-17',
      eventType: 'request_submitted',
      actor: 'claude-1',
      at: '2026-12-18T10:00:00.000Z',
      details: { targetRef: 'lumen-pay/api#42' },
      snapshotHash: 'snap-hash-17',
    });
    const e2 = await audit.writeEvent({
      requestId: 'WQ-17',
      eventType: 'approved',
      actor: 'acct-lead-1',
      at: '2026-12-18T10:02:00.000Z',
      details: { note: 'Cleared after P1 check' },
    });

    expect(e2.prevEventHash).toBe(e1.eventHash);
    const verification = await audit.verifyTrailIntegrity('WQ-17');
    expect(verification).toEqual({ valid: true, eventCount: 2 });
  });

  it('exports RFC-4180 CSV with project filtering and spreadsheet formula neutralization', () => {
    expect(escapeCsvCell('=CMD|" /C calc"!A0')).toBe(`"'=CMD|"" /C calc""!A0"`);

    const reqMap = new Map<string, AgentRequestDTO>([
      [
        'WQ-17',
        {
          id: 'WQ-17',
          agentId: 'claude-1',
          agentDisplayName: 'Claude Code',
          agentClient: 'claude-code',
          sponsorAccountId: 'acct-dev-1',
          actionType: 'bitbucket.merge_pr',
          targetRef: 'lumen-pay/api#42',
          relatedIssueKey: 'PAY-231',
          payload: {},
          payloadPreview: 'Merge PR #42 -> main',
          reason: 'Fix',
          status: 'executed',
          riskScore: 78,
          riskBand: 'high',
          signals: [],
          createdAt: '2026-12-18T10:00:00.000Z',
          expiresAt: '2026-12-18T14:00:00.000Z',
          idempotencyKey: 'idem-17',
        },
      ],
    ]);

    const csvOut = buildAuditCsvExport({
      events: [
        {
          id: 'aud-1',
          requestId: 'WQ-17',
          eventType: 'executed',
          actor: 'system',
          at: '2026-12-18T10:05:00.000Z',
          details: { mergeCommit: 'abc1234' },
          eventHash: 'hash1',
        },
        {
          id: 'aud-2',
          requestId: 'WQ-99',
          eventType: 'request_submitted',
          actor: 'cursor-1',
          at: '2026-12-18T10:06:00.000Z',
          details: { projectKey: 'OPS' },
          eventHash: 'hash2',
        },
      ],
      requestsById: reqMap,
      projectKey: 'PAY',
      generatedAtIso: '2026-12-18T12:00:00.000Z',
    });

    expect(csvOut.filename).toBe('wardqueue-audit-pay-2026-12-18.csv');
    expect(csvOut.rowCount).toBe(1);
    expect(csvOut.csv).toContain('WQ-17');
    expect(csvOut.csv).not.toContain('WQ-99');
  });
});
