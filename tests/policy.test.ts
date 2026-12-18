import { describe, expect, it } from 'vitest';
import {
  buildPolicyTemplate,
  evaluateRequest,
  matchesWeeklyRecurrenceRule,
  scoreRequest,
  scoreToRiskBand,
  ScoringContext,
} from '../src/policy';

function emptyContext(overrides: Partial<ScoringContext> = {}): ScoringContext {
  return {
    openIncidents: [],
    activeFreezeWindows: [],
    ...overrides,
  };
}

describe('risk scoring engine, band boundaries, freeze windows, and policy evaluator', () => {
  it('covers all 9 risk signals with exact weights and clamps [0, 100]', () => {
    const table: Array<{
      name: string;
      ctx: ScoringContext;
      actionType: Parameters<typeof scoreRequest>[1]['actionType'];
      targetRef: string;
      payload: Record<string, unknown>;
      expectedScore: number;
      expectedBand: 'low' | 'medium' | 'high';
      expectedSignal: string;
    }> = [
      {
        name: 'protected_branch (+25)',
        ctx: emptyContext(),
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        payload: { targetBranch: 'main' },
        expectedScore: 25,
        expectedBand: 'low',
        expectedSignal: 'protected_branch',
      },
      {
        name: 'active_incident (+30)',
        ctx: emptyContext({
          openIncidents: [
            {
              key: 'INC-88',
              summary: 'Checkout timeout',
              priority: 'P1',
              status: 'Open',
              url: '/browse/INC-88',
            },
          ],
        }),
        actionType: 'jira.update_fields',
        targetRef: 'PAY-231',
        payload: { fields: { summary: 'Update' } },
        expectedScore: 30,
        expectedBand: 'medium',
        expectedSignal: 'active_incident',
      },
      {
        name: 'freeze_window (+40)',
        ctx: emptyContext({
          activeFreezeWindows: [
            {
              id: 'fw-1',
              scope: 'global',
              startsAt: '2026-12-18T16:00:00.000Z',
              endsAt: '2026-12-21T08:00:00.000Z',
              reason: 'Weekend change freeze',
              createdByAccountId: 'acct-admin',
            },
          ],
        }),
        actionType: 'jira.update_fields',
        targetRef: 'PAY-231',
        payload: { fields: { summary: 'Update' } },
        expectedScore: 40,
        expectedBand: 'medium',
        expectedSignal: 'freeze_window',
      },
      {
        name: 'high_priority_issue (+10)',
        ctx: emptyContext({
          issue: { key: 'PAY-231', projectKey: 'PAY', priority: 'High' },
        }),
        actionType: 'jira.update_fields',
        targetRef: 'PAY-231',
        payload: { fields: { summary: 'Update' } },
        expectedScore: 10,
        expectedBand: 'low',
        expectedSignal: 'high_priority_issue',
      },
      {
        name: 'irreversible_action (+20)',
        ctx: emptyContext(),
        actionType: 'jsm.resolve_incident',
        targetRef: 'INC-88',
        payload: { resolutionNote: 'Resolved' },
        expectedScore: 20,
        expectedBand: 'low',
        expectedSignal: 'irreversible_action',
      },
      {
        name: 'low_agent_approval_rate (+10)',
        ctx: emptyContext({
          agentProfile: {
            agentId: 'a1',
            displayName: 'Flaky Bot',
            client: 'custom',
            sponsorAccountId: 'u1',
            totalRequests: 10,
            approvalRate: 0.6,
            revoked: false,
            lastSeenAt: '2026-12-18T10:00:00.000Z',
          },
        }),
        actionType: 'jira.update_fields',
        targetRef: 'PAY-231',
        payload: { fields: { summary: 'Update' } },
        expectedScore: 10,
        expectedBand: 'low',
        expectedSignal: 'low_agent_approval_rate',
      },
      {
        name: 'outside_owning_team (+10)',
        ctx: emptyContext({
          teamOwnership: {
            known: true,
            teamName: 'Payments',
            isSponsorMember: false,
          },
        }),
        actionType: 'jira.update_fields',
        targetRef: 'PAY-231',
        payload: { fields: { summary: 'Update' } },
        expectedScore: 10,
        expectedBand: 'low',
        expectedSignal: 'outside_owning_team',
      },
      {
        name: 'large_change (+15 for 1200-line PR)',
        ctx: emptyContext({
          pullRequest: {
            workspace: 'lumen-pay',
            repoSlug: 'api',
            prId: 42,
            linesChanged: 1200,
          },
        }),
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        payload: { targetBranch: 'feature/x' },
        expectedScore: 15,
        expectedBand: 'low',
        expectedSignal: 'large_change',
      },
      {
        name: 'low_risk_action (-20 floored at 0)',
        ctx: emptyContext(),
        actionType: 'jira.comment',
        targetRef: 'PAY-231',
        payload: { body: 'Tests passed.' },
        expectedScore: 0,
        expectedBand: 'low',
        expectedSignal: 'low_risk_action',
      },
    ];

    for (const row of table) {
      const res = scoreRequest(row.ctx, {
        actionType: row.actionType,
        targetRef: row.targetRef,
        payload: row.payload,
      });
      expect(res.score, row.name).toBe(row.expectedScore);
      expect(res.band, row.name).toBe(row.expectedBand);
      expect(
        res.signals.map((s) => s.signal),
        row.name
      ).toContain(row.expectedSignal);
    }
  });

  it('verifies exact band boundaries (0, 29, 30, 69, 70, 100) and hero flow score = 78 (HIGH)', () => {
    expect(scoreToRiskBand(0)).toBe('low');
    expect(scoreToRiskBand(29)).toBe('low');
    expect(scoreToRiskBand(30)).toBe('medium');
    expect(scoreToRiskBand(69)).toBe('medium');
    expect(scoreToRiskBand(70)).toBe('high');
    expect(scoreToRiskBand(100)).toBe('high');

    // Hero flow from docs/PLAN.md Section 7:
    // PR #42 -> main (+25), open incident INC-88 P1 (+30), PAY-231 High priority (+10), 900-line diff (+13) = 78 (HIGH)
    const hero = scoreRequest(
      emptyContext({
        issue: {
          key: 'PAY-231',
          projectKey: 'PAY',
          priority: 'High',
          url: '/browse/PAY-231',
        },
        openIncidents: [
          {
            key: 'INC-88',
            summary: 'Payments latency spike',
            priority: 'P1',
            status: 'Investigating',
            url: '/browse/INC-88',
          },
        ],
        pullRequest: {
          workspace: 'lumen-pay',
          repoSlug: 'api',
          prId: 42,
          targetBranch: 'main',
          isProtectedBranch: true,
          linesChanged: 900,
          url: 'https://bitbucket.org/lumen-pay/api/pull-requests/42',
        },
      }),
      {
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        payload: { targetBranch: 'main' },
      }
    );

    expect(hero.score).toBe(78);
    expect(hero.band).toBe('high');
  });

  it('caps combined risk signals at 100', () => {
    const maxed = scoreRequest(
      emptyContext({
        issue: { key: 'PAY-231', projectKey: 'PAY', priority: 'Highest' },
        openIncidents: [
          { key: 'INC-88', summary: 'Outage', priority: 'P1', status: 'Open' },
        ],
        activeFreezeWindows: [
          {
            id: 'fw-1',
            scope: 'global',
            startsAt: '2026-12-18T00:00:00.000Z',
            endsAt: '2026-12-22T00:00:00.000Z',
            reason: 'Holiday freeze',
            createdByAccountId: 'admin',
          },
        ],
        teamOwnership: { known: true, isSponsorMember: false, teamName: 'Payments' },
      }),
      {
        actionType: 'bitbucket.merge_pr',
        targetRef: 'lumen-pay/api#42',
        payload: { targetBranch: 'main', force: true, linesChanged: 1500 },
      }
    );

    expect(maxed.score).toBe(100);
    expect(maxed.band).toBe('high');
  });

  it('evaluates weekly recurring freeze window rules across weekend wrap-around', () => {
    const rule = 'WEEKLY:FRI@16:00-MON@08:00';
    // Friday 17:30 UTC -> inside freeze
    expect(
      matchesWeeklyRecurrenceRule(rule, new Date('2026-12-18T17:30:00.000Z'))
    ).toBe(true);
    // Sunday 12:00 UTC -> inside freeze
    expect(
      matchesWeeklyRecurrenceRule(rule, new Date('2026-12-20T12:00:00.000Z'))
    ).toBe(true);
    // Tuesday 14:00 UTC -> outside freeze
    expect(
      matchesWeeklyRecurrenceRule(rule, new Date('2026-12-15T14:00:00.000Z'))
    ).toBe(false);
  });

  it('enforces policy deny override (blocked) during freeze window and builds all 3 templates', () => {
    const balanced = buildPolicyTemplate('balanced', 'project:PAY');
    const strict = buildPolicyTemplate('strict', 'global');
    const startup = buildPolicyTemplate('startup', 'global');
    expect(balanced.length).toBeGreaterThanOrEqual(4);
    expect(strict.length).toBeGreaterThanOrEqual(4);
    expect(startup.length).toBeGreaterThanOrEqual(3);

    const denied = evaluateRequest({
      actionType: 'bitbucket.trigger_pipeline',
      targetRef: 'lumen-pay/api',
      relatedIssueKey: 'PAY-231',
      payload: { refName: 'main', environment: 'production' },
      context: {
        openIncidents: [],
        freezeWindows: [
          {
            id: 'fw-weekend',
            scope: 'project:PAY',
            startsAt: '2026-12-01T00:00:00.000Z',
            endsAt: '2026-12-01T01:00:00.000Z',
            recurrenceCronOrRule: 'WEEKLY:FRI@16:00-MON@08:00',
            reason: 'Weekend production freeze',
            createdByAccountId: 'acct-admin',
          },
        ],
      },
      policies: balanced,
      nowIso: '2026-12-18T18:00:00.000Z', // Friday 18:00 UTC
    });

    expect(denied.decisionStatus).toBe('denied');
    expect(denied.riskBand).toBe('blocked');
    expect(denied.explanation).toContain('Block protected merges and production deploys');
  });
});
