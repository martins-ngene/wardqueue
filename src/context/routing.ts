import { IssueContextInfo, TeamOwnershipContextInfo } from '../policy';
import { ApproverStrategy, RiskBand } from '../types';

export interface ApproverRoutingInput {
  strategy: ApproverStrategy;
  riskBand: RiskBand;
  riskScore: number;
  sponsorAccountId: string;
  namedApproverAccountId?: string;
  fallbackApproverAccountId?: string;
  issue?: IssueContextInfo;
  teamOwnership?: TeamOwnershipContextInfo;
}

export interface ApproverRoutingResult {
  approverAccountId?: string;
  approverTeamName?: string;
  source:
    | 'named_policy'
    | 'teamwork_graph_owner'
    | 'teamwork_graph_member'
    | 'jira_project_lead'
    | 'jira_component_lead'
    | 'fallback'
    | 'unassigned_queue';
}

/**
 * Approver Router (F7):
 * Chain: Owner team via Teamwork Graph -> Jira project lead -> Jira component lead -> fallback approver.
 * Respects Separation of Duties for HIGH risk requests (score >= 70): skips candidates equal to sponsorAccountId.
 */
export function routeApprover(
  input: ApproverRoutingInput
): ApproverRoutingResult {
  const requiresSeparationOfDuties =
    input.riskBand === 'high' || input.riskScore >= 70;

  const isEligible = (accountId?: string): accountId is string => {
    if (!accountId || accountId.trim().length === 0) return false;
    if (requiresSeparationOfDuties && accountId === input.sponsorAccountId) {
      return false;
    }
    return true;
  };

  if (input.strategy === 'named' && isEligible(input.namedApproverAccountId)) {
    return {
      approverAccountId: input.namedApproverAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'named_policy',
    };
  }

  // Primary for 'owner' strategy (or high risk): Teamwork Graph owning team
  if (input.strategy === 'owner' || requiresSeparationOfDuties) {
    if (isEligible(input.teamOwnership?.ownerAccountId)) {
      return {
        approverAccountId: input.teamOwnership!.ownerAccountId,
        approverTeamName: input.teamOwnership?.teamName,
        source: 'teamwork_graph_owner',
      };
    }

    const otherMember = input.teamOwnership?.memberAccountIds?.find((id) =>
      isEligible(id)
    );
    if (otherMember) {
      return {
        approverAccountId: otherMember,
        approverTeamName: input.teamOwnership?.teamName,
        source: 'teamwork_graph_member',
      };
    }
  }

  // Project lead via Jira REST
  if (isEligible(input.issue?.projectLeadAccountId)) {
    return {
      approverAccountId: input.issue!.projectLeadAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'jira_project_lead',
    };
  }

  // Component lead via Jira REST
  if (isEligible(input.issue?.componentLeadAccountId)) {
    return {
      approverAccountId: input.issue!.componentLeadAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'jira_component_lead',
    };
  }

  // If strategy was project_lead and projectLead was ineligible, check TWG owner next
  if (isEligible(input.teamOwnership?.ownerAccountId)) {
    return {
      approverAccountId: input.teamOwnership!.ownerAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'teamwork_graph_owner',
    };
  }

  if (isEligible(input.namedApproverAccountId)) {
    return {
      approverAccountId: input.namedApproverAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'named_policy',
    };
  }

  if (isEligible(input.fallbackApproverAccountId)) {
    return {
      approverAccountId: input.fallbackApproverAccountId,
      approverTeamName: input.teamOwnership?.teamName,
      source: 'fallback',
    };
  }

  return {
    approverTeamName: input.teamOwnership?.teamName,
    source: 'unassigned_queue',
  };
}
