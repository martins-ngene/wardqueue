import api from '@forge/api';
import { TeamOwnershipContextInfo } from '../policy';
import { WardqueueError } from '../types';

export type InvocationOrigin = 'user_action' | 'ui_resolver' | 'scheduled_trigger';

/**
 * Curated GraphQL queries for Atlassian Teamwork Graph.
 *
 * Platform invariants (docs/forge-facts.md):
 * 1. Always called via `api.asUser().requestTeamworkGraph(...)` (never asApp).
 * 2. Never called from a scheduledTrigger.
 * 3. Uses typed curated GraphQL root fields (max 25 rows per page) or registered
 *    persisted query IDs — never ad-hoc query languages.
 */
export const CURATED_TWG_TEAM_QUERY = `
  query Wardqueue_TeamContext($teamSearchQuery: String!, $first: Int!) {
    teamSearchV2(query: $teamSearchQuery, first: $first) {
      nodes {
        team {
          id
          displayName
          members(first: 25) {
            nodes {
              member {
                accountId
              }
              role
            }
          }
        }
      }
    }
  }
`;

export interface TeamworkGraphRawResponse {
  data?: Record<string, unknown>;
  errors?: Array<{ message: string }>;
}

export type TeamworkGraphTransport = (
  query: string,
  variables: Record<string, unknown>
) => Promise<TeamworkGraphRawResponse>;

/**
 * Default Forge `asUser` Teamwork Graph transport.
 */
export const forgeAsUserTwgTransport: TeamworkGraphTransport = async (
  query,
  variables
) => {
  const userClient = api.asUser() as unknown as {
    requestTeamworkGraph?: (
      q: string,
      v: Record<string, unknown>
    ) => Promise<TeamworkGraphRawResponse | Response>;
  };

  if (typeof userClient.requestTeamworkGraph !== 'function') {
    throw new WardqueueError({
      code: 'TWG_UNAVAILABLE',
      message: 'Teamwork Graph API is not available in this runtime environment.',
    });
  }

  const raw = await userClient.requestTeamworkGraph(query, variables);
  if (raw && typeof (raw as Response).json === 'function') {
    return (await (raw as Response).json()) as TeamworkGraphRawResponse;
  }
  return raw as TeamworkGraphRawResponse;
};

interface ParsedTeamNode {
  id?: string;
  displayName?: string;
  ownerAccountId?: string;
  memberAccountIds: string[];
}

function parseCuratedTeamNodes(data?: Record<string, unknown>): ParsedTeamNode[] {
  if (!data) return [];
  const search = data.teamSearchV2 as
    | {
        nodes?: Array<{
          team?: {
            id?: string;
            displayName?: string;
            members?: {
              nodes?: Array<{
                member?: { accountId?: string };
                role?: string;
              }>;
            };
          };
        }>;
      }
    | undefined;

  const nodes = search?.nodes ?? [];
  const parsed: ParsedTeamNode[] = [];

  for (const entry of nodes) {
    const team = entry.team;
    if (!team) continue;
    const memberNodes = team.members?.nodes ?? [];
    const memberAccountIds: string[] = [];
    let ownerAccountId: string | undefined;

    for (const m of memberNodes) {
      const acct = m.member?.accountId;
      if (typeof acct === 'string' && acct.length > 0) {
        memberAccountIds.push(acct);
        const role = (m.role ?? '').toUpperCase();
        if (!ownerAccountId && (role === 'ADMIN' || role === 'LEAD' || role === 'OWNER')) {
          ownerAccountId = acct;
        }
      }
    }

    if (!ownerAccountId && memberAccountIds.length > 0) {
      ownerAccountId = memberAccountIds[0];
    }

    parsed.push({
      id: team.id,
      displayName: team.displayName,
      ownerAccountId,
      memberAccountIds,
    });
  }

  return parsed;
}

export async function fetchTeamOwnershipAsUser(params: {
  projectKey?: string;
  componentName?: string;
  sponsorAccountId: string;
  origin: InvocationOrigin;
  transport?: TeamworkGraphTransport;
}): Promise<TeamOwnershipContextInfo> {
  if (params.origin === 'scheduled_trigger') {
    throw new WardqueueError({
      code: 'TWG_UNAVAILABLE',
      message:
        'Teamwork Graph requires an interactive user context and is forbidden inside scheduled triggers.',
    });
  }

  const searchHint = params.componentName || params.projectKey;
  if (!searchHint) {
    return { known: false };
  }

  const transport = params.transport ?? forgeAsUserTwgTransport;

  try {
    const response = await transport(CURATED_TWG_TEAM_QUERY, {
      teamSearchQuery: searchHint,
      first: 25,
    });

    if (response.errors && response.errors.length > 0) {
      return { known: false };
    }

    const teams = parseCuratedTeamNodes(response.data);
    const primary = teams[0];
    if (!primary) {
      return { known: false };
    }

    const isSponsorMember = primary.memberAccountIds.includes(
      params.sponsorAccountId
    );

    return {
      known: true,
      teamId: primary.id,
      teamName: primary.displayName,
      ownerAccountId: primary.ownerAccountId,
      memberAccountIds: primary.memberAccountIds,
      isSponsorMember,
    };
  } catch {
    // Graceful fallback per docs/PLAN.md Section 16 (falls back to Jira project lead + component lead)
    return { known: false };
  }
}
