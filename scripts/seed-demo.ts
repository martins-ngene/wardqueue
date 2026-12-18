import { buildPolicyTemplate } from '../src/policy';
import { InMemoryKvAdapter, WardqueueStore } from '../src/storage';
import { AgentProfileDTO, FreezeWindowDTO, PolicyDTO } from '../src/types';

/**
 * Idempotent Demo World Seeder (Section 11.4: Prompt: Demo seed script).
 *
 * Creates or reconciles (without duplicating on repeated runs):
 * - Jira project `PAY` ("Payments") with 12 realistic work items (including High-priority PAY-231)
 * - Active P1 incident (`INC-88` or project incident issue tagged `[SEED:INC-88]` on Payments team)
 * - Recurring weekend freeze window: Friday 16:00 to Monday 08:00 UTC
 * - Balanced policy template for `project:PAY`
 * - 3 connected agent profiles (`claude-code`, `cursor`, `rovo-dev`)
 *
 * Zero hardcoded site URLs or credentials: reads `JIRA_BASE_URL`, `JIRA_USER_EMAIL`,
 * `JIRA_API_TOKEN`, `WARDQUEUE_SPONSOR_ACCOUNT_ID`, and `WARDQUEUE_LEAD_ACCOUNT_ID` from env.
 */

export interface DemoWorkItemSeedSpec {
  seedTag: string;
  summary: string;
  issueType: 'Task' | 'Bug' | 'Story' | 'Incident';
  priority: 'Highest' | 'High' | 'Medium' | 'Low';
  labels: string[];
}

export const DEMO_PAY_WORK_ITEMS: readonly DemoWorkItemSeedSpec[] = [
  {
    seedTag: 'PAY-SEED-01',
    summary: 'Add idempotency header validation on charge capture endpoint',
    issueType: 'Task',
    priority: 'Medium',
    labels: ['payments', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-02',
    summary: 'Update webhook signature rotation documentation',
    issueType: 'Task',
    priority: 'Low',
    labels: ['docs', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-03',
    summary: 'Refactor currency minor-unit rounding helper',
    issueType: 'Task',
    priority: 'Medium',
    labels: ['payments', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-04',
    summary: 'Expose Prometheus counter for settlement batch retries',
    issueType: 'Story',
    priority: 'Low',
    labels: ['observability', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-05',
    summary: 'Backfill missing merchant country ISO codes in staging',
    issueType: 'Task',
    priority: 'Medium',
    labels: ['data', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-06',
    summary: 'Harden 3DS challenge callback timeout handling',
    issueType: 'Bug',
    priority: 'High',
    labels: ['payments', 'checkout', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-07',
    summary: 'Upgrade Stripe & Adyen sandbox SDK fixtures',
    issueType: 'Task',
    priority: 'Low',
    labels: ['dependencies', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-08',
    summary: 'Add ledger reconciliation smoke test to nightly pipeline',
    issueType: 'Task',
    priority: 'Medium',
    labels: ['ci', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-09',
    summary: 'Prevent duplicate refund dispatch on client retry',
    issueType: 'Bug',
    priority: 'High',
    labels: ['payments', 'refunds', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-10',
    summary: 'Clean up deprecated v1 payout status webhook flags',
    issueType: 'Task',
    priority: 'Low',
    labels: ['cleanup', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-SEED-11',
    summary: 'Tune connection pool limits for ledger read replicas',
    issueType: 'Task',
    priority: 'Medium',
    labels: ['database', 'wardqueue-seed'],
  },
  {
    seedTag: 'PAY-231-HERO',
    summary: 'Fix exponential backoff jitter in payment retry worker (PR #42)',
    issueType: 'Bug',
    priority: 'High',
    labels: ['payments', 'hero-flow', 'wardqueue-seed'],
  },
] as const;

export const DEMO_P1_INCIDENT: DemoWorkItemSeedSpec = {
  seedTag: 'INC-88-P1',
  summary: '[INC-88] P1 Payments checkout latency & retry storm',
  issueType: 'Incident',
  priority: 'Highest',
  labels: ['incident', 'p1', 'payments-team', 'wardqueue-seed'],
};

export interface JiraSeedRestClient {
  ensureProject(params: {
    key: string;
    name: string;
    leadAccountId: string;
  }): Promise<{ key: string; created: boolean }>;
  findIssueBySeedTag(
    projectKey: string,
    seedTag: string
  ): Promise<{ key: string } | undefined>;
  createIssue(params: {
    projectKey: string;
    spec: DemoWorkItemSeedSpec;
  }): Promise<{ key: string }>;
}

export interface SeedSummaryRow {
  category: string;
  identifier: string;
  action: 'created' | 'existing' | 'upserted';
  details: string;
}

export interface SeedDemoResult {
  rows: SeedSummaryRow[];
  freezeWindow: FreezeWindowDTO;
  policies: PolicyDTO[];
  agents: AgentProfileDTO[];
}

export async function seedDemoWorld(params: {
  jiraClient?: JiraSeedRestClient;
  store: WardqueueStore;
  sponsorAccountId: string;
  leadAccountId: string;
  incidentProjectKey?: string;
  nowIso?: string;
}): Promise<SeedDemoResult> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const rows: SeedSummaryRow[] = [];
  const payProjectKey = 'PAY';
  const incProjectKey = params.incidentProjectKey ?? 'INC';

  if (params.jiraClient) {
    const payProj = await params.jiraClient.ensureProject({
      key: payProjectKey,
      name: 'Payments',
      leadAccountId: params.leadAccountId,
    });
    rows.push({
      category: 'Jira Project',
      identifier: payProj.key,
      action: payProj.created ? 'created' : 'existing',
      details: 'Payments Software Project (12 work items)',
    });

    for (const item of DEMO_PAY_WORK_ITEMS) {
      const existing = await params.jiraClient.findIssueBySeedTag(
        payProjectKey,
        item.seedTag
      );
      if (existing) {
        rows.push({
          category: 'Work Item',
          identifier: existing.key,
          action: 'existing',
          details: `[${item.priority}] ${item.summary}`,
        });
      } else {
        const created = await params.jiraClient.createIssue({
          projectKey: payProjectKey,
          spec: item,
        });
        rows.push({
          category: 'Work Item',
          identifier: created.key,
          action: 'created',
          details: `[${item.priority}] ${item.summary}`,
        });
      }
    }

    const incProj = await params.jiraClient.ensureProject({
      key: incProjectKey,
      name: 'Incidents',
      leadAccountId: params.leadAccountId,
    });
    rows.push({
      category: 'Incident Project',
      identifier: incProj.key,
      action: incProj.created ? 'created' : 'existing',
      details: 'Payments Operations & Incidents',
    });

    const existingInc = await params.jiraClient.findIssueBySeedTag(
      incProjectKey,
      DEMO_P1_INCIDENT.seedTag
    );
    if (existingInc) {
      rows.push({
        category: 'P1 Incident',
        identifier: existingInc.key,
        action: 'existing',
        details: DEMO_P1_INCIDENT.summary,
      });
    } else {
      const createdInc = await params.jiraClient.createIssue({
        projectKey: incProjectKey,
        spec: DEMO_P1_INCIDENT,
      });
      rows.push({
        category: 'P1 Incident',
        identifier: createdInc.key,
        action: 'created',
        details: DEMO_P1_INCIDENT.summary,
      });
    }
  }

  // Idempotent Freeze Window: Friday 16:00 to Monday 08:00 UTC
  const freezeWindow: FreezeWindowDTO = {
    id: 'fw-pay-weekend-freeze',
    scope: `project:${payProjectKey}`,
    startsAt: '2026-12-18T16:00:00.000Z',
    endsAt: '2026-12-21T08:00:00.000Z',
    recurrenceCronOrRule: 'WEEKLY:FRI@16:00-MON@08:00',
    reason: 'Weekend production freeze (Friday 16:00 to Monday 08:00 UTC)',
    createdByAccountId: params.leadAccountId,
  };
  const existingFreezes = await params.store.listFreezeWindows(
    `project:${payProjectKey}`
  );
  const hadFreeze = existingFreezes.some((w) => w.id === freezeWindow.id);
  await params.store.saveFreezeWindow(freezeWindow);
  rows.push({
    category: 'Freeze Window',
    identifier: freezeWindow.id,
    action: hadFreeze ? 'existing' : 'created',
    details: `${freezeWindow.recurrenceCronOrRule} (${freezeWindow.scope})`,
  });

  // Idempotent Balanced Policies for project:PAY
  const policies = buildPolicyTemplate('balanced', `project:${payProjectKey}`);
  await params.store.replacePoliciesForScope(`project:${payProjectKey}`, policies);
  rows.push({
    category: 'Policy Template',
    identifier: 'balanced (project:PAY)',
    action: 'upserted',
    details: `${policies.length} rules active for project:PAY`,
  });

  // Idempotent 3 Agent Profiles (Claude Code, Cursor, Rovo Dev)
  const agentSpecs: AgentProfileDTO[] = [
    {
      agentId: 'claude-code-payments',
      displayName: 'Claude Code (Payments)',
      client: 'claude-code',
      sponsorAccountId: params.sponsorAccountId,
      totalRequests: 18,
      approvalRate: 0.94,
      revoked: false,
      lastSeenAt: nowIso,
    },
    {
      agentId: 'cursor-checkout',
      displayName: 'Cursor IDE Agent',
      client: 'cursor',
      sponsorAccountId: params.sponsorAccountId,
      totalRequests: 11,
      approvalRate: 0.91,
      revoked: false,
      lastSeenAt: nowIso,
    },
    {
      agentId: 'rovo-dev-triage',
      displayName: 'Rovo Dev CLI',
      client: 'rovo-dev',
      sponsorAccountId: params.leadAccountId,
      totalRequests: 7,
      approvalRate: 1.0,
      revoked: false,
      lastSeenAt: nowIso,
    },
  ];

  for (const agent of agentSpecs) {
    const existingAgent = await params.store.getAgent(agent.agentId);
    await params.store.seedAgentProfile(existingAgent ?? agent);
    rows.push({
      category: 'Agent Profile',
      identifier: agent.agentId,
      action: existingAgent ? 'existing' : 'created',
      details: `${agent.displayName} [${agent.client}] — approval rate ${Math.round(
        (existingAgent ?? agent).approvalRate * 100
      )}%`,
    });
  }

  return {
    rows,
    freezeWindow,
    policies,
    agents: agentSpecs,
  };
}

export function formatSeedSummaryTable(rows: readonly SeedSummaryRow[]): string {
  const headers = ['Category', 'Identifier', 'Action', 'Details'];
  const widths = [18, 26, 10, 56];
  const pad = (text: string, len: number) =>
    text.length > len ? `${text.slice(0, len - 1)}…` : text.padEnd(len, ' ');

  const divider = widths.map((w) => '-'.repeat(w)).join('-+-');
  const lines = [
    headers.map((h, i) => pad(h, widths[i]!)).join(' | '),
    divider,
    ...rows.map((r) =>
      [
        pad(r.category, widths[0]!),
        pad(r.identifier, widths[1]!),
        pad(r.action, widths[2]!),
        pad(r.details, widths[3]!),
      ].join(' | ')
    ),
  ];
  return lines.join('\n');
}

class LiveJiraRestSeedClient implements JiraSeedRestClient {
  private readonly authHeader: string;
  private readonly baseUrl: string;

  constructor(baseUrl: string, email: string, apiToken: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.authHeader = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: this.authHeader,
        ...(init?.headers ?? {}),
      },
    });
  }

  async ensureProject(params: {
    key: string;
    name: string;
    leadAccountId: string;
  }): Promise<{ key: string; created: boolean }> {
    const check = await this.request(`/rest/api/3/project/${params.key}`);
    if (check.ok) {
      return { key: params.key, created: false };
    }

    const createRes = await this.request('/rest/api/3/project', {
      method: 'POST',
      body: JSON.stringify({
        key: params.key,
        name: params.name,
        projectTypeKey: 'software',
        projectTemplateKey:
          'com.pyxis.greenhopper.jira:gh-simplified-agility-kanban',
        leadAccountId: params.leadAccountId,
      }),
    });

    if (!createRes.ok) {
      const txt = await createRes.text();
      throw new Error(
        `Failed to create Jira project ${params.key} (HTTP ${createRes.status}): ${txt}`
      );
    }
    return { key: params.key, created: true };
  }

  async findIssueBySeedTag(
    projectKey: string,
    seedTag: string
  ): Promise<{ key: string } | undefined> {
    const jql = encodeURIComponent(
      `project = "${projectKey}" AND labels = "${seedTag}" ORDER BY created ASC`
    );
    const res = await this.request(
      `/rest/api/3/search/jql?jql=${jql}&maxResults=1&fields=summary`
    );
    if (!res.ok) return undefined;
    const body = (await res.json()) as { issues?: Array<{ key?: string }> };
    const key = body.issues?.[0]?.key;
    return key ? { key } : undefined;
  }

  async createIssue(params: {
    projectKey: string;
    spec: DemoWorkItemSeedSpec;
  }): Promise<{ key: string }> {
    const createBody = (issueTypeName: string) => ({
      fields: {
        project: { key: params.projectKey },
        summary: params.spec.summary,
        issuetype: { name: issueTypeName },
        priority: { name: params.spec.priority },
        labels: [...params.spec.labels, params.spec.seedTag],
      },
    });

    let res = await this.request('/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify(createBody(params.spec.issueType)),
    });

    // Fallback to 'Task' if the target project does not define 'Incident' or 'Bug'
    if (!res.ok && params.spec.issueType !== 'Task') {
      res = await this.request('/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify(createBody('Task')),
      });
    }

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(
        `Failed to create issue ${params.spec.seedTag} (HTTP ${res.status}): ${txt}`
      );
    }

    const data = (await res.json()) as { key: string };
    return { key: data.key };
  }
}

async function main(): Promise<void> {
  const baseUrl = process.env.JIRA_BASE_URL;
  const email = process.env.JIRA_USER_EMAIL;
  const token = process.env.JIRA_API_TOKEN;
  const sponsorAccountId =
    process.env.WARDQUEUE_SPONSOR_ACCOUNT_ID ?? 'sponsor-account-env-unset';
  const leadAccountId =
    process.env.WARDQUEUE_LEAD_ACCOUNT_ID ?? 'lead-account-env-unset';

  const store = new WardqueueStore(new InMemoryKvAdapter());
  const jiraClient =
    baseUrl && email && token
      ? new LiveJiraRestSeedClient(baseUrl, email, token)
      : undefined;

  if (!jiraClient) {
    process.stdout.write(
      'Note: JIRA_BASE_URL / JIRA_USER_EMAIL / JIRA_API_TOKEN not set — running local store seed verification.\n\n'
    );
  }

  const result = await seedDemoWorld({
    jiraClient,
    store,
    sponsorAccountId,
    leadAccountId,
  });

  process.stdout.write(formatSeedSummaryTable(result.rows) + '\n');
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(
      `Seed failed: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  });
}
