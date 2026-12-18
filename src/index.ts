import {
  BitbucketMergeCheckEvent,
  evaluateBitbucketMergeClearance,
  evaluateJiraWorkflowClearance,
  expireStalePendingRequests,
  JiraWorkflowValidatorEvent,
} from './execution';
import {
  createDefaultServices,
  ForgeInvocationContext,
  handleExplainBlockedRequest,
  handleExplainPolicy,
  handleGetRequestStatus,
  handleListMyRequests,
  handleListPendingApprovals,
  handleRequestAction,
  handleRovoDecideRequest,
} from './mcp';
import { buildForgeResolverDefinition } from './resolvers';

const defaultServices = createDefaultServices();

/**
 * Custom UI Resolver Entrypoint (`jira:globalPage`, `jira:issuePanel`, `jira:adminPage`)
 */
export const uiResolverHandler = buildForgeResolverDefinition({
  services: defaultServices,
});

/**
 * Forge Action Entrypoints (`rovo:mcp` tools)
 */
export const requestActionHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleRequestAction(payload, context, defaultServices);

export const getRequestStatusHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleGetRequestStatus(payload, context, defaultServices);

export const listMyRequestsHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleListMyRequests(payload, context, defaultServices);

export const explainPolicyHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleExplainPolicy(payload, context, defaultServices);

/**
 * Ward Rovo Agent Action Entrypoints (`rovo:agent` key: `ward-agent`)
 */
export const listPendingApprovalsHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleListPendingApprovals(payload, context, defaultServices);

export const explainBlockedRequestHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleExplainBlockedRequest(payload, context, defaultServices);

export const rovoDecideRequestHandler = async (
  payload: unknown,
  context?: ForgeInvocationContext
) => handleRovoDecideRequest(payload, context, defaultServices);

/**
 * Scheduled Trigger Entrypoint (`scheduledTrigger` key: `expire-requests`)
 */
export const expireRequestsTriggerHandler = async () =>
  expireStalePendingRequests({
    store: defaultServices.store,
    audit: defaultServices.audit,
    execution: defaultServices.execution,
  });

/**
 * Enforcement Hook Entrypoints (`jira:workflowValidator` & `bitbucket:mergeCheck`)
 */
export const jiraWorkflowValidatorHandler = async (
  event: JiraWorkflowValidatorEvent
) => evaluateJiraWorkflowClearance(defaultServices.store, event);

export const bitbucketMergeCheckHandler = async (
  event: BitbucketMergeCheckEvent
) => evaluateBitbucketMergeClearance(defaultServices.store, event);

export * from './audit';
export * from './context';
export * from './execution';
export * from './mcp';
export * from './policy';
export * from './resolvers';
export * from './storage';
export * from './types';
