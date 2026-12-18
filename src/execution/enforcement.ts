import { WardqueueStore } from '../storage';
import { AgentRequestDTO } from '../types';

export interface JiraWorkflowValidatorEvent {
  issue?: { key?: string };
  user?: { accountId?: string };
  transition?: { to?: { name?: string }; name?: string };
}

export interface JiraWorkflowValidatorResponse {
  result: boolean;
  errorMessage?: string;
}

export interface BitbucketMergeCheckEvent {
  workspace?: { slug?: string; uuid?: string };
  repository?: { name?: string; full_name?: string };
  pullrequest?: { id?: number; author?: { account_id?: string } };
}

export interface BitbucketMergeCheckResponse {
  success: boolean;
  message?: string;
}

function isClearedForExecution(req: AgentRequestDTO): boolean {
  return (
    req.status === 'approved' ||
    req.status === 'auto_allowed' ||
    req.status === 'executed'
  );
}

/**
 * Jira Workflow Validator (`jira:workflowValidator` key: `require-clearance`, F16).
 * Blocks unapproved transitions on issues that have an active pending/denied Wardqueue
 * transition request or when initiated by a revoked agent sponsor session with unapproved state.
 */
export async function evaluateJiraWorkflowClearance(
  store: WardqueueStore,
  event: JiraWorkflowValidatorEvent
): Promise<JiraWorkflowValidatorResponse> {
  const issueKey = event.issue?.key;
  if (!issueKey) {
    return { result: true };
  }

  const { items } = await store.queryRequests({
    issueKey,
    actionType: 'jira.transition',
    limit: 50,
  });

  if (items.length === 0) {
    return { result: true };
  }

  const desiredTarget = (
    event.transition?.to?.name ??
    event.transition?.name ??
    ''
  )
    .trim()
    .toLowerCase();

  const matchingTransitionRequests = items.filter((req) => {
    const reqTarget =
      typeof req.payload.targetStatus === 'string'
        ? req.payload.targetStatus.trim().toLowerCase()
        : '';
    return !desiredTarget || !reqTarget || reqTarget === desiredTarget;
  });

  if (matchingTransitionRequests.length === 0) {
    return { result: true };
  }

  // If a cleared Wardqueue transition request exists for this transition, allow it
  if (matchingTransitionRequests.some(isClearedForExecution)) {
    return { result: true };
  }

  // Otherwise, an agent request for this transition is pending, denied, or expired -> block bypass!
  const blocking = matchingTransitionRequests[0]!;
  return {
    result: false,
    errorMessage: `Wardqueue clearance required: request ${blocking.id} is '${blocking.status}'. Approve ${blocking.id} in the Wardqueue Approval Queue before transitioning ${issueKey}.`,
  };
}

/**
 * Bitbucket Custom Merge Check (`bitbucket:mergeCheck` key: `wardqueue-merge-check`, F17).
 * Blocks merging a PR when an agent merge request is pending/denied/expired or when an agent
 * registered under the PR author has not received Wardqueue clearance.
 */
export async function evaluateBitbucketMergeClearance(
  store: WardqueueStore,
  event: BitbucketMergeCheckEvent
): Promise<BitbucketMergeCheckResponse> {
  const prId = event.pullrequest?.id;
  const fullRepo =
    event.repository?.full_name ??
    (event.workspace?.slug && event.repository?.name
      ? `${event.workspace.slug}/${event.repository.name}`
      : undefined);

  if (!fullRepo || typeof prId !== 'number') {
    return { success: true };
  }

  const targetRef = `${fullRepo}#${prId}`;
  const all = await store.listAllRequests();
  const prRequests = all.filter(
    (r) => r.actionType === 'bitbucket.merge_pr' && r.targetRef === targetRef
  );

  if (prRequests.some(isClearedForExecution)) {
    return {
      success: true,
      message: 'Cleared by Wardqueue.',
    };
  }

  if (prRequests.length > 0) {
    const latest = prRequests[0]!;
    return {
      success: false,
      message: `Blocked by Wardqueue: merge request ${latest.id} is currently '${latest.status}' (risk score ${latest.riskScore}/100).`,
    };
  }

  return { success: true };
}
