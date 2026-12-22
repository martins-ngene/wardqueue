import { describe, expect, it, vi } from 'vitest';
import { AuditService, SnapshotService } from '../src/audit';
import { AtlassianReadClient, ContextCollector } from '../src/context';
import { AtlassianWriteTransport, ExecutionEngine } from '../src/execution';
import {
  handleExplainBlockedRequest,
  handleExplainPolicy,
  handleGetRequestStatus,
  handleListMyRequests,
  handleListPendingApprovals,
  handleRequestAction,
  handleRovoDecideRequest,
  WardqueueServices,
} from '../src/mcp';
import { createResolverHandlers, PermissionChecker } from '../src/resolvers';
import { InMemoryKvAdapter, WardqueueStore } from '../src/storage';

function buildTestHarness() {
  let currentNow = '2026-12-18T10:00:00.000Z';
  const kv = new InMemoryKvAdapter();
  const store = new WardqueueStore(kv);
  const audit = new AuditService(kv);
  const snapshots = new SnapshotService(kv);

  const readClient: AtlassianReadClient = {
    fetchIssue: vi.fn(async (issueKey) => ({
      key: issueKey,
      summary: 'Stabilize payment retry worker',
      priority: 'High',
      status: 'In Progress',
      projectKey: 'PAY',
      projectLeadAccountId: 'acct-team-lead',
      url: `/browse/${issueKey}`,
    })),
    fetchOpenIncidents: vi.fn(async () => [
      {
        key: 'INC-88',
        summary: 'P1 Payments latency spike',
        priority: 'P1',
        status: 'Investigating',
        url: '/browse/INC-88',
      },
    ]),
    fetchPullRequest: vi.fn(async ({ workspace, repoSlug, prId }) => ({
      workspace,
      repoSlug,
      prId,
      title: 'Fix payment retry backoff',
      sourceBranch: 'fix/pay-231',
      targetBranch: 'main',
      isProtectedBranch: true,
      linesChanged: 900,
      url: `https://bitbucket.org/${workspace}/${repoSlug}/pull-requests/${prId}`,
    })),
    fetchTeamOwnership: vi.fn(async ({ sponsorAccountId }) => ({
      known: true,
      teamId: 'team-payments',
      teamName: 'Payments Team',
      ownerAccountId: 'acct-team-lead',
      memberAccountIds: ['acct-team-lead', 'acct-dev-sponsor'],
      isSponsorMember: sponsorAccountId === 'acct-dev-sponsor',
    })),
  };

  const writeTransport: AtlassianWriteTransport = {
    addJiraComment: vi.fn(async (issueKey) => ({
      issueKey,
      commentId: 'cmt-1',
    })),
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
      mergeCommit: 'abc123merge',
    })),
    triggerBitbucketPipeline: vi.fn(async (p) => ({
      repository: `${p.workspace}/${p.repoSlug}`,
      pipelineUuid: '{pipe-1}',
    })),
  };

  const contextCollector = new ContextCollector(store, readClient);
  const execution = new ExecutionEngine(store, audit, snapshots, writeTransport);

  const services: WardqueueServices = {
    store,
    audit,
    snapshots,
    contextCollector,
    execution,
    clock: () => currentNow,
  };

  const permissions: PermissionChecker = {
    getUserPermissions: vi.fn(async (accountId) => ({
      isJiraAdmin: accountId === 'acct-admin',
      isProjectAdmin: accountId === 'acct-admin' || accountId === 'acct-team-lead',
      canBrowseProject: true,
    })),
  };

  const resolvers = createResolverHandlers({ services, permissions });

  return {
    services,
    resolvers,
    writeTransport,
    readClient,
    setNow: (iso: string) => {
      currentNow = iso;
    },
  };
}

describe('end-to-end MCP tools, Ward Rovo actions, and S1-S8 Custom UI resolvers', () => {
  it('completes the full M3 hero flow: Claude Code merge PR #42 -> HIGH (78) pending -> team lead approves -> PR merged -> agent polls executed', async () => {
    const { services, resolvers, writeTransport, setNow } = buildTestHarness();

    // Pre-seed established Claude Code profile (approvalRate 0.92 >= 0.80)
    await services.store.seedAgentProfile({
      agentId: 'claude-pay',
      displayName: 'Claude Code',
      client: 'claude-code',
      sponsorAccountId: 'acct-dev-sponsor',
      totalRequests: 12,
      approvalRate: 0.92,
      revoked: false,
      lastSeenAt: '2026-12-18T09:00:00.000Z',
    });

    // 1. Dry-run explain_policy first
    const dryRun = await handleExplainPolicy(
      {
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        relatedIssueKey: 'PAY-231',
        payload: { targetBranch: 'main' },
      },
      { accountId: 'acct-dev-sponsor' },
      services
    );
    expect(dryRun.ok).toBe(true);
    if (dryRun.ok) {
      expect(dryRun.dryRun).toBe(true);
      expect(dryRun.projectedStatus).toBe('pending');
      expect(dryRun.riskScore).toBe(78);
      expect(dryRun.riskBand).toBe('high');
    }

    // 2. Submit request_action from Claude Code
    const submitted = await handleRequestAction(
      {
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        relatedIssueKey: 'PAY-231',
        payload: { targetBranch: 'main' },
        reason: 'Fix payment retry jitter after staging verification',
        idempotencyKey: 'claude-pr-42-v1',
        agentId: 'claude-pay',
        agentClient: 'claude-code',
        agentDisplayName: 'Claude Code',
      },
      { accountId: 'acct-dev-sponsor' },
      services
    );

    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;
    expect(submitted.id).toBe('WQ-1');
    expect(submitted.status).toBe('pending');
    expect(submitted.riskScore).toBe(78);
    expect(submitted.riskBand).toBe('high');
    expect(submitted.retryAfterSeconds).toBe(60);

    // @mention comment posted to PAY-231 via ExecutionEngine, PR NOT merged yet
    expect(writeTransport.addJiraComment).toHaveBeenCalledTimes(1);
    expect(writeTransport.mergeBitbucketPullRequest).not.toHaveBeenCalled();

    // 3. Agent polls get_request_status -> still pending
    const poll1 = await handleGetRequestStatus(
      { requestId: 'WQ-1' },
      { accountId: 'acct-dev-sponsor' },
      services
    );
    expect(poll1.ok && poll1.status).toBe('pending');

    // 4. Sponsor checks S2 detail drawer -> cannot self-approve HIGH risk (separation of duties)
    const sponsorDetail = await resolvers.getRequestDetail(
      { requestId: 'WQ-1' },
      { accountId: 'acct-dev-sponsor' }
    );
    expect(sponsorDetail.ok).toBe(true);
    if (sponsorDetail.ok) {
      expect(sponsorDetail.data.canCurrentUserDecide).toBe(false);
      expect(sponsorDetail.data.cannotDecideReason).toContain('Separation of duties');
    }

    // 5. Team lead checks Ward Rovo agent ("What's waiting for my approval?" + "Why was WQ-1 blocked?")
    const rovoList = await handleListPendingApprovals(
      { scope: 'mine' },
      { accountId: 'acct-team-lead' },
      services
    );
    expect(rovoList.ok && rovoList.items.map((i) => i.id)).toEqual(['WQ-1']);

    const rovoWhy = await handleExplainBlockedRequest(
      { requestId: 'WQ-1' },
      { accountId: 'acct-team-lead' },
      services
    );
    expect(rovoWhy.ok && rovoWhy.summary).toContain('INC-88');

    // 6. Team lead approves in S2 Request Detail drawer
    setNow('2026-12-18T10:03:00.000Z');
    const decision = await resolvers.decideRequest(
      {
        requestId: 'WQ-1',
        decision: 'approve',
        note: 'Incident mitigation confirmed; safe to merge.',
      },
      { accountId: 'acct-team-lead' }
    );
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.data.request.status).toBe('executed');
      expect(decision.data.request.executionResult).toMatchObject({
        mergeCommit: 'abc123merge',
      });
    }
    expect(writeTransport.mergeBitbucketPullRequest).toHaveBeenCalledTimes(1);

    // 7. Agent's next poll returns executed with mergeCommit
    const poll2 = await handleGetRequestStatus(
      { requestId: 'WQ-1' },
      { accountId: 'acct-dev-sponsor' },
      services
    );
    expect(poll2.ok).toBe(true);
    if (poll2.ok) {
      expect(poll2.status).toBe('executed');
      expect(poll2.executionResult).toMatchObject({ mergeCommit: 'abc123merge' });
    }

    // 8. List my requests & verify hash-chained audit trail + CSV export
    const myList = await handleListMyRequests(
      {},
      { accountId: 'acct-dev-sponsor' },
      services
    );
    expect(myList.ok && myList.items.length).toBe(1);

    const chainCheck = await services.audit.verifyTrailIntegrity('WQ-1');
    expect(chainCheck.valid).toBe(true);
    expect(chainCheck.eventCount).toBe(6); // submitted, scored, routed, approved, execution_started, executed

    const csvRes = await resolvers.exportAuditCsv(
      { projectKey: 'PAY' },
      { accountId: 'acct-team-lead' }
    );
    expect(csvRes.ok).toBe(true);
    if (csvRes.ok) {
      expect(csvRes.data.rowCount).toBe(6);
      expect(csvRes.data.csv).toContain('WQ-1');
    }
  });

  it('auto-allows low-risk jira.comment immediately and enforces Rovo confirmation prompt', async () => {
    const { services, resolvers } = buildTestHarness();

    await services.store.seedAgentProfile({
      agentId: 'claude-pay',
      displayName: 'Claude Code',
      client: 'claude-code',
      sponsorAccountId: 'acct-dev-sponsor',
      totalRequests: 5,
      approvalRate: 1.0,
      revoked: false,
      lastSeenAt: '2026-12-18T09:00:00.000Z',
    });

    const commentRes = await handleRequestAction(
      {
        actionType: 'jira.comment',
        targetRef: 'PAY-231',
        payload: { body: 'Diagnostic trace attached.' },
        reason: 'Attach CI trace',
        idempotencyKey: 'comment-231-1',
        agentId: 'claude-pay',
        agentClient: 'claude-code',
      },
      { accountId: 'acct-dev-sponsor' },
      services
    );

    expect(commentRes.ok).toBe(true);
    if (commentRes.ok) {
      expect(commentRes.status).toBe('executed');
      expect(commentRes.riskBand).toBe('low');
    }

    // Queue a medium-risk transition to Done and verify Rovo agent asks for confirmation before approving
    const transRes = await handleRequestAction(
      {
        actionType: 'jira.transition',
        targetRef: 'PAY-231',
        payload: { targetStatus: 'Done' },
        reason: 'All tasks finished',
        idempotencyKey: 'trans-231-done',
        agentId: 'claude-pay',
        agentClient: 'claude-code',
      },
      { accountId: 'acct-dev-sponsor' },
      services
    );
    expect(transRes.ok && transRes.status).toBe('pending');
    if (!transRes.ok) return;

    const unconfirmed = await handleRovoDecideRequest(
      { requestId: transRes.id, decision: 'approve', confirmed: false },
      { accountId: 'acct-team-lead' },
      services
    );
    expect(unconfirmed.ok && unconfirmed.requiresConfirmation).toBe(true);

    const confirmed = await handleRovoDecideRequest(
      {
        requestId: transRes.id,
        decision: 'approve',
        confirmed: true,
        note: 'Approved in Rovo chat',
      },
      { accountId: 'acct-team-lead' },
      services
    );
    expect(confirmed.ok && confirmed.request?.status).toBe('executed');

    // Admin S4/S5/S7/S8 resolvers check
    const tplRes = await resolvers.applyPolicyTemplate(
      { template: 'balanced', scope: 'project:PAY' },
      { accountId: 'acct-admin' }
    );
    expect(tplRes.ok && tplRes.data.policies.length).toBeGreaterThanOrEqual(4);

    const setupRes = await resolvers.getSetupConfig(
      {},
      {
        accountId: 'acct-admin',
        appId: 'ari:cloud:ecosystem::app/11111111-2222-3333-4444-555555555555',
      }
    );
    expect(setupRes.ok).toBe(true);
    if (setupRes.ok) {
      expect(setupRes.data.mcpEndpointUrl).toBe(
        'https://mcp.atlassian.com/forge/11111111-2222-3333-4444-555555555555'
      );
      expect(setupRes.data.snippets.claudeCode).toContain('claude mcp add');
    }

    // Forge resolver context carries no appId, so it must come from the Forge runtime
    const runtimeHolder = globalThis as { __forge_runtime__?: unknown };
    const previousRuntime = runtimeHolder.__forge_runtime__;
    runtimeHolder.__forge_runtime__ = {
      appContext: {
        appId: '66666666-7777-4888-9999-000000000000',
        environmentId: '11111111-2222-4333-8444-555555555555',
        installationId: '22222222-3333-4444-8555-666666666666',
      },
      lambdaContext: {},
    };
    try {
      const liveRes = await resolvers.getSetupConfig({}, { accountId: 'acct-admin' });
      expect(liveRes.ok && liveRes.data.mcpEndpointUrl).toBe(
        'https://mcp.atlassian.com/forge/66666666-7777-4888-9999-000000000000'
      );
    } finally {
      runtimeHolder.__forge_runtime__ = previousRuntime;
    }
  });
});
