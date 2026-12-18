import api, { route } from '@forge/api';
import {
  IncidentContextItem,
  IssueContextInfo,
  PullRequestContextInfo,
  TeamOwnershipContextInfo,
} from '../policy';
import { WardqueueStore } from '../storage';
import {
  ActionType,
  AgentProfileDTO,
  extractProjectKey,
  FreezeWindowDTO,
} from '../types';
import {
  fetchTeamOwnershipAsUser,
  InvocationOrigin,
  TeamworkGraphTransport,
} from './teamworkGraph';

/**
 * Read-only Atlassian product context provider interface (Lane C).
 * Contains ONLY read operations; zero Jira/Bitbucket write methods exist here.
 */
export interface AtlassianReadClient {
  fetchIssue(issueKey: string): Promise<IssueContextInfo | undefined>;
  fetchOpenIncidents(projectKey?: string): Promise<IncidentContextItem[]>;
  fetchPullRequest(params: {
    workspace: string;
    repoSlug: string;
    prId: number;
  }): Promise<PullRequestContextInfo | undefined>;
  fetchTeamOwnership(params: {
    projectKey?: string;
    componentName?: string;
    sponsorAccountId: string;
    origin: InvocationOrigin;
  }): Promise<TeamOwnershipContextInfo>;
}

export class ForgeAtlassianReadClient implements AtlassianReadClient {
  constructor(private readonly twgTransport?: TeamworkGraphTransport) {}

  async fetchIssue(issueKey: string): Promise<IssueContextInfo | undefined> {
    const issueRes = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,priority,status,project,components`
      );
    if (!issueRes.ok) {
      return undefined;
    }
    const body = (await issueRes.json()) as {
      key?: string;
      fields?: {
        summary?: string;
        priority?: { name?: string };
        status?: { name?: string };
        project?: { key?: string };
        components?: Array<{ name?: string; lead?: { accountId?: string } }>;
      };
    };

    const projectKey =
      body.fields?.project?.key ?? issueKey.split('-')[0] ?? 'UNKNOWN';
    let projectLeadAccountId: string | undefined;

    const projRes = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/${projectKey}`);
    if (projRes.ok) {
      const projBody = (await projRes.json()) as {
        lead?: { accountId?: string };
      };
      projectLeadAccountId = projBody.lead?.accountId;
    }

    const componentLeadAccountId = body.fields?.components?.find(
      (c) => typeof c.lead?.accountId === 'string'
    )?.lead?.accountId;

    return {
      key: body.key ?? issueKey,
      summary: body.fields?.summary,
      priority: body.fields?.priority?.name,
      status: body.fields?.status?.name,
      projectKey,
      projectLeadAccountId,
      componentLeadAccountId,
      url: `/browse/${body.key ?? issueKey}`,
    };
  }

  async fetchOpenIncidents(_projectKey?: string): Promise<IncidentContextItem[]> {
    const jql =
      'issuetype in ("Incident", "[System] Incident") AND statusCategory != Done AND priority in (Highest, High, P1, P2) ORDER BY created DESC';
    const res = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/search/jql?jql=${jql}&maxResults=10&fields=summary,priority,status`
      );
    if (!res.ok) {
      return [];
    }
    const data = (await res.json()) as {
      issues?: Array<{
        key?: string;
        fields?: {
          summary?: string;
          priority?: { name?: string };
          status?: { name?: string };
        };
      }>;
    };

    return (data.issues ?? [])
      .filter((i): i is Required<Pick<typeof i, 'key'>> & typeof i => Boolean(i.key))
      .map((issue) => ({
        key: issue.key,
        summary: issue.fields?.summary ?? 'Active incident',
        priority: issue.fields?.priority?.name ?? 'P1',
        status: issue.fields?.status?.name ?? 'Open',
        url: `/browse/${issue.key}`,
      }));
  }

  async fetchPullRequest(params: {
    workspace: string;
    repoSlug: string;
    prId: number;
  }): Promise<PullRequestContextInfo | undefined> {
    const { workspace, repoSlug, prId } = params;
    const bitbucketClient = api.asUser() as unknown as {
      requestBitbucket?: (r: ReturnType<typeof route>) => Promise<Response>;
    };
    if (typeof bitbucketClient.requestBitbucket !== 'function') {
      return undefined;
    }

    const prRes = await bitbucketClient.requestBitbucket(
      route`/2.0/repositories/${workspace}/${repoSlug}/pullrequests/${String(prId)}`
    );
    if (!prRes.ok) {
      return undefined;
    }

    const prData = (await prRes.json()) as {
      id?: number;
      title?: string;
      author?: { account_id?: string };
      source?: { branch?: { name?: string } };
      destination?: { branch?: { name?: string } };
      links?: { html?: { href?: string } };
    };

    let linesChanged: number | undefined;
    const diffRes = await bitbucketClient.requestBitbucket(
      route`/2.0/repositories/${workspace}/${repoSlug}/pullrequests/${String(prId)}/diffstat`
    );
    if (diffRes.ok) {
      const diffData = (await diffRes.json()) as {
        values?: Array<{ lines_added?: number; lines_removed?: number }>;
      };
      if (Array.isArray(diffData.values)) {
        linesChanged = diffData.values.reduce(
          (sum, f) => sum + (f.lines_added ?? 0) + (f.lines_removed ?? 0),
          0
        );
      }
    }

    const targetBranch = prData.destination?.branch?.name;
    let isProtectedBranch: boolean | undefined;
    if (targetBranch) {
      const restrictRes = await bitbucketClient.requestBitbucket(
        route`/2.0/repositories/${workspace}/${repoSlug}/branch-restrictions`
      );
      if (restrictRes.ok) {
        const restrictData = (await restrictRes.json()) as {
          values?: Array<{ pattern?: string }>;
        };
        if (Array.isArray(restrictData.values)) {
          isProtectedBranch = restrictData.values.some(
            (r) => r.pattern === targetBranch
          );
        }
      }
    }

    return {
      workspace,
      repoSlug,
      prId,
      title: prData.title,
      sourceBranch: prData.source?.branch?.name,
      targetBranch,
      isProtectedBranch,
      linesChanged,
      authorAccountId: prData.author?.account_id,
      url: prData.links?.html?.href,
    };
  }

  async fetchTeamOwnership(params: {
    projectKey?: string;
    componentName?: string;
    sponsorAccountId: string;
    origin: InvocationOrigin;
  }): Promise<TeamOwnershipContextInfo> {
    return fetchTeamOwnershipAsUser({
      ...params,
      transport: this.twgTransport,
    });
  }
}

export interface CollectedRequestContext {
  issue?: IssueContextInfo;
  openIncidents: IncidentContextItem[];
  freezeWindows: FreezeWindowDTO[];
  pullRequest?: PullRequestContextInfo;
  teamOwnership?: TeamOwnershipContextInfo;
  agentProfile?: AgentProfileDTO;
}

export function parsePullRequestRef(targetRef: string): {
  workspace: string;
  repoSlug: string;
  prId: number;
} | null {
  const match = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)#(\d+)$/.exec(targetRef);
  if (!match) return null;
  return {
    workspace: match[1]!,
    repoSlug: match[2]!,
    prId: Number.parseInt(match[3]!, 10),
  };
}

export class ContextCollector {
  private readonly readClient: AtlassianReadClient;

  constructor(
    private readonly store: WardqueueStore,
    readClient?: AtlassianReadClient
  ) {
    this.readClient = readClient ?? new ForgeAtlassianReadClient();
  }

  async collect(params: {
    actionType: ActionType;
    targetRef: string;
    relatedIssueKey?: string;
    sponsorAccountId: string;
    agentId?: string;
    origin: InvocationOrigin;
  }): Promise<CollectedRequestContext> {
    const issueKey =
      params.relatedIssueKey ??
      (/^[A-Z][A-Z0-9_]{1,19}-\d+$/.test(params.targetRef)
        ? params.targetRef
        : undefined);
    const projectKey = extractProjectKey(
      params.targetRef,
      params.relatedIssueKey
    );
    const prRef = parsePullRequestRef(params.targetRef);

    const [issue, openIncidents, freezeWindows, pullRequest, agentProfile] =
      await Promise.all([
        issueKey
          ? this.readClient.fetchIssue(issueKey).catch(() => undefined)
          : Promise.resolve(undefined),
        this.readClient.fetchOpenIncidents(projectKey).catch(() => []),
        this.store.listFreezeWindows(
          projectKey ? `project:${projectKey}` : undefined
        ),
        prRef
          ? this.readClient.fetchPullRequest(prRef).catch(() => undefined)
          : Promise.resolve(undefined),
        params.agentId
          ? this.store.getAgent(params.agentId)
          : Promise.resolve(undefined),
      ]);

    const teamOwnership =
      params.origin === 'scheduled_trigger'
        ? { known: false }
        : await this.readClient
            .fetchTeamOwnership({
              projectKey: issue?.projectKey ?? projectKey,
              sponsorAccountId: params.sponsorAccountId,
              origin: params.origin,
            })
            .catch(() => ({ known: false }));

    return {
      ...(issue ? { issue } : {}),
      openIncidents,
      freezeWindows,
      ...(pullRequest ? { pullRequest } : {}),
      teamOwnership,
      ...(agentProfile ? { agentProfile } : {}),
    };
  }
}
