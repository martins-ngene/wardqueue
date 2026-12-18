import { describe, expect, it } from 'vitest';
import {
  DEMO_PAY_WORK_ITEMS,
  formatSeedSummaryTable,
  JiraSeedRestClient,
  seedDemoWorld,
} from '../scripts/seed-demo';
import { InMemoryKvAdapter, WardqueueStore } from '../src/storage';

class InMemoryJiraSeedClient implements JiraSeedRestClient {
  public readonly projects = new Set<string>();
  public readonly issuesByProjectTag = new Map<string, string>();
  private seqByProject = new Map<string, number>();

  async ensureProject(params: {
    key: string;
    name: string;
    leadAccountId: string;
  }): Promise<{ key: string; created: boolean }> {
    if (this.projects.has(params.key)) {
      return { key: params.key, created: false };
    }
    this.projects.add(params.key);
    return { key: params.key, created: true };
  }

  async findIssueBySeedTag(
    projectKey: string,
    seedTag: string
  ): Promise<{ key: string } | undefined> {
    const existing = this.issuesByProjectTag.get(`${projectKey}:${seedTag}`);
    return existing ? { key: existing } : undefined;
  }

  async createIssue(params: {
    projectKey: string;
    spec: { seedTag: string };
  }): Promise<{ key: string }> {
    const next = (this.seqByProject.get(params.projectKey) ?? 0) + 1;
    this.seqByProject.set(params.projectKey, next);
    const key =
      params.spec.seedTag === 'INC-88-P1'
        ? 'INC-88'
        : params.spec.seedTag === 'PAY-231-HERO'
          ? 'PAY-231'
          : `${params.projectKey}-${next}`;
    this.issuesByProjectTag.set(
      `${params.projectKey}:${params.spec.seedTag}`,
      key
    );
    return { key };
  }
}

describe('idempotent demo seed script (scripts/seed-demo.ts)', () => {
  it('seeds project PAY with 12 work items, P1 incident INC-88, weekend freeze, and 3 agents without duplicating on re-run', async () => {
    const store = new WardqueueStore(new InMemoryKvAdapter());
    const jiraClient = new InMemoryJiraSeedClient();

    expect(DEMO_PAY_WORK_ITEMS.length).toBe(12);

    const firstRun = await seedDemoWorld({
      jiraClient,
      store,
      sponsorAccountId: 'acct-dev-1',
      leadAccountId: 'acct-lead-1',
      nowIso: '2026-12-18T10:00:00.000Z',
    });

    expect(
      firstRun.rows.filter((r) => r.action === 'created').length
    ).toBe(1 + 12 + 1 + 1 + 1 + 3); // PAY + 12 items + INC + INC-88 + freeze + 3 agents

    // Run a second time -> zero new 'created' entries!
    const secondRun = await seedDemoWorld({
      jiraClient,
      store,
      sponsorAccountId: 'acct-dev-1',
      leadAccountId: 'acct-lead-1',
      nowIso: '2026-12-18T10:05:00.000Z',
    });

    expect(secondRun.rows.filter((r) => r.action === 'created').length).toBe(0);
    expect((await store.listAgents()).length).toBe(3);
    expect((await store.listFreezeWindows('project:PAY')).length).toBe(1);

    const table = formatSeedSummaryTable(secondRun.rows);
    expect(table).toContain('PAY-231');
    expect(table).toContain('INC-88');
    expect(table).toContain('claude-code-payments');
  });
});
