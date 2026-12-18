import { describe, expect, it } from 'vitest';
import {
  buildApprovalRequestMentionAdf,
  CURATED_TWG_TEAM_QUERY,
  fetchTeamOwnershipAsUser,
  parsePullRequestRef,
  routeApprover,
} from '../src/context';
import { AgentRequestDTO } from '../src/types';

describe('Teamwork Graph asUser fetcher, approver routing, and ADF notifications', () => {
  it('forbids Teamwork Graph calls from scheduled_trigger and parses curated GraphQL responses', async () => {
    await expect(
      fetchTeamOwnershipAsUser({
        projectKey: 'PAY',
        sponsorAccountId: 'acct-dev-1',
        origin: 'scheduled_trigger',
      })
    ).rejects.toMatchObject({ code: 'TWG_UNAVAILABLE' });

    const ownership = await fetchTeamOwnershipAsUser({
      projectKey: 'PAY',
      sponsorAccountId: 'acct-dev-1',
      origin: 'user_action',
      transport: async (query, variables) => {
        expect(query).toBe(CURATED_TWG_TEAM_QUERY);
        expect(variables).toEqual({ teamSearchQuery: 'PAY', first: 25 });
        return {
          data: {
            teamSearchV2: {
              nodes: [
                {
                  team: {
                    id: 'ari:cloud:identity::team/payments',
                    displayName: 'Payments Team',
                    members: {
                      nodes: [
                        { member: { accountId: 'acct-lead-1' }, role: 'LEAD' },
                        { member: { accountId: 'acct-eng-2' }, role: 'MEMBER' },
                      ],
                    },
                  },
                },
              ],
            },
          },
        };
      },
    });

    expect(ownership.known).toBe(true);
    expect(ownership.teamName).toBe('Payments Team');
    expect(ownership.ownerAccountId).toBe('acct-lead-1');
    expect(ownership.isSponsorMember).toBe(false);
  });

  it('routes owner -> project_lead -> fallback and skips sponsorAccountId on HIGH risk (separation of duties)', () => {
    // TWG owner is sponsorAccountId on HIGH risk -> skips owner and escalates to project lead
    const routed = routeApprover({
      strategy: 'owner',
      riskBand: 'high',
      riskScore: 78,
      sponsorAccountId: 'acct-sponsor',
      teamOwnership: {
        known: true,
        teamName: 'Payments',
        ownerAccountId: 'acct-sponsor',
        memberAccountIds: ['acct-sponsor'],
      },
      issue: {
        key: 'PAY-231',
        projectKey: 'PAY',
        projectLeadAccountId: 'acct-proj-lead',
      },
    });

    expect(routed.approverAccountId).toBe('acct-proj-lead');
    expect(routed.source).toBe('jira_project_lead');
  });

  it('parses Bitbucket PR target refs and builds valid ADF v1 @mention payloads', () => {
    expect(parsePullRequestRef('lumen-pay/api#42')).toEqual({
      workspace: 'lumen-pay',
      repoSlug: 'api',
      prId: 42,
    });
    expect(parsePullRequestRef('PAY-231')).toBeNull();

    const sampleReq: AgentRequestDTO = {
      id: 'WQ-17',
      agentId: 'claude-1',
      agentDisplayName: 'Claude Code',
      agentClient: 'claude-code',
      sponsorAccountId: 'acct-dev-1',
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { targetBranch: 'main' },
      payloadPreview: 'Merge PR #42 (lumen-pay/api) -> main',
      reason: 'Fix checkout timeout',
      status: 'pending',
      riskScore: 78,
      riskBand: 'high',
      signals: [
        {
          signal: 'active_incident',
          weight: 30,
          observedValue: 'INC-88 open (P1)',
          contribution: 30,
        },
      ],
      approverAccountId: 'acct-lead-1',
      createdAt: '2026-12-18T10:00:00.000Z',
      expiresAt: '2026-12-18T14:00:00.000Z',
      idempotencyKey: 'idem-17',
    };

    const adf = buildApprovalRequestMentionAdf(sampleReq);
    expect(adf.version).toBe(1);
    expect(adf.type).toBe('doc');
    expect(JSON.stringify(adf)).toContain('"id":"acct-lead-1"');
    expect(JSON.stringify(adf)).toContain('WQ-17');
  });
});
