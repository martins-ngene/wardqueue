import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import { buildAuditCsvExport } from '../audit';
import { routeApprover } from '../context';
import {
  extractAppIdFromContext,
  extractCallerAccountId,
  ForgeInvocationContext,
  handleRequestAction,
  WardqueueServices,
} from '../mcp';
import { buildPolicyTemplate, evaluateRequest } from '../policy';
import { validateHumanDecision } from '../storage';
import {
  ApplyPolicyTemplateOutput,
  assertActionType,
  assertApproverStrategy,
  assertIssueKey,
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPlainObject,
  assertPolicyEffect,
  assertPolicyTemplateName,
  assertRequestId,
  assertRiskBand,
  assertTargetRefForAction,
  BulkApproveLowRiskOutput,
  DecideRequestOutput,
  DeleteFreezeWindowOutput,
  DeletePolicyOutput,
  ExportAuditCsvOutput,
  extractProjectKey,
  FreezeWindowDTO,
  GetRequestDetailOutput,
  GetSetupConfigOutput,
  ListAgentsOutput,
  ListAuditEventsOutput,
  ListFreezeWindowsOutput,
  ListIssueRequestsOutput,
  ListPoliciesOutput,
  ListRequestsOutput,
  parseLimit,
  PolicyDTO,
  ResolverEnvelope,
  RetryFailedExecutionOutput,
  RevokeAgentOutput,
  SaveFreezeWindowOutput,
  SavePolicyOutput,
  SendSetupTestRequestOutput,
  SimulateRequestOutput,
  WardqueueError,
  withResolverEnvelope,
} from '../types';
import {
  assertAdminOrProjectAdmin,
  ForgeJiraPermissionChecker,
  PermissionChecker,
} from './permissions';

export interface ResolverDependencies {
  services: WardqueueServices;
  permissions?: PermissionChecker;
}

export interface ResolverHandlerMap {
  listRequests: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListRequestsOutput>>;
  getRequestDetail: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<GetRequestDetailOutput>>;
  listIssueRequests: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListIssueRequestsOutput>>;
  decideRequest: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<DecideRequestOutput>>;
  bulkApproveLowRisk: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<BulkApproveLowRiskOutput>>;
  retryFailedExecution: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<RetryFailedExecutionOutput>>;
  listPolicies: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListPoliciesOutput>>;
  savePolicy: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<SavePolicyOutput>>;
  deletePolicy: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<DeletePolicyOutput>>;
  applyPolicyTemplate: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ApplyPolicyTemplateOutput>>;
  simulateRequest: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<SimulateRequestOutput>>;
  listFreezeWindows: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListFreezeWindowsOutput>>;
  saveFreezeWindow: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<SaveFreezeWindowOutput>>;
  deleteFreezeWindow: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<DeleteFreezeWindowOutput>>;
  listAuditEvents: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListAuditEventsOutput>>;
  exportAuditCsv: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ExportAuditCsvOutput>>;
  listAgents: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<ListAgentsOutput>>;
  revokeAgent: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<RevokeAgentOutput>>;
  getSetupConfig: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<GetSetupConfigOutput>>;
  sendSetupTestRequest: (
    payload: unknown,
    ctx?: ForgeInvocationContext
  ) => Promise<ResolverEnvelope<SendSetupTestRequestOutput>>;
}

function scopeToProjectKey(scope?: string): string | undefined {
  if (!scope) return undefined;
  const match = /^project:([A-Z][A-Z0-9_]{1,19})$/.exec(scope);
  return match?.[1];
}

export function buildSetupSnippets(mcpEndpointUrl: string): {
  claudeCode: string;
  cursor: string;
  rovoDev: string;
} {
  const claudeCode = `claude mcp add --transport http wardqueue ${mcpEndpointUrl}`;
  const cursor = JSON.stringify(
    {
      mcpServers: {
        wardqueue: {
          url: mcpEndpointUrl,
        },
      },
    },
    null,
    2
  );
  const rovoDev = JSON.stringify(
    {
      mcp: {
        servers: {
          wardqueue: {
            transport: 'http',
            url: mcpEndpointUrl,
          },
        },
      },
    },
    null,
    2
  );

  return { claudeCode, cursor, rovoDev };
}

/**
 * Creates all 20 typed Custom UI resolver handlers matching `docs/data-contract.md` (S1-S8).
 */
export function createResolverHandlers(
  deps: ResolverDependencies
): ResolverHandlerMap {
  const { services } = deps;
  const permissions = deps.permissions ?? new ForgeJiraPermissionChecker();
  const now = () =>
    services.clock ? services.clock() : new Date().toISOString();

  async function canActorDecideRequest(
    actorAccountId: string,
    requestId: string
  ): Promise<{
    canDecide: boolean;
    reason?: string;
    errorCode?: WardqueueError['code'];
  }> {
    const request = await services.store.requireRequest(requestId);
    const decisionCheck = validateHumanDecision({
      request,
      actorAccountId,
      decision: 'approve',
      nowIso: now(),
    });
    if (!decisionCheck.canDecide) {
      return {
        canDecide: false,
        reason: decisionCheck.reason,
        errorCode: decisionCheck.errorCode,
      };
    }

    const projectKey = extractProjectKey(
      request.targetRef,
      request.relatedIssueKey
    );
    const perms = await permissions.getUserPermissions(
      actorAccountId,
      projectKey
    );

    if (!perms.canBrowseProject && !perms.isJiraAdmin && !perms.isProjectAdmin) {
      return {
        canDecide: false,
        reason: 'You do not have permission to access this project.',
        errorCode: 'PERMISSION_DENIED',
      };
    }

    if (
      request.approverAccountId &&
      request.approverAccountId !== actorAccountId &&
      !perms.isJiraAdmin &&
      !perms.isProjectAdmin
    ) {
      return {
        canDecide: false,
        reason: `Routed to designated approver (${request.approverAccountId}) or a project administrator.`,
        errorCode: 'PERMISSION_DENIED',
      };
    }

    return { canDecide: true };
  }

  return {
    // 1. S1 Approval Queue: listRequests
    listRequests: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj =
          raw === undefined || raw === null
            ? { tab: 'pending' }
            : assertPlainObject(raw, 'input');

        const tab = obj.tab;
        if (
          tab !== 'mine' &&
          tab !== 'pending' &&
          tab !== 'all' &&
          tab !== 'history'
        ) {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'tab',
            message: "Field 'tab' must be one of: mine, pending, all, history.",
          });
        }

        const projectKey =
          typeof obj.projectKey === 'string' && obj.projectKey.trim()
            ? obj.projectKey.trim().toUpperCase()
            : undefined;
        const actionType =
          obj.actionType !== undefined
            ? assertActionType(obj.actionType, 'actionType')
            : undefined;
        const riskBand =
          obj.riskBand !== undefined
            ? assertRiskBand(obj.riskBand, 'riskBand')
            : undefined;
        const agentId =
          typeof obj.agentId === 'string' && obj.agentId.trim()
            ? obj.agentId.trim()
            : undefined;
        const cursor =
          typeof obj.cursor === 'string' && obj.cursor.trim()
            ? obj.cursor.trim()
            : undefined;
        const limit = parseLimit(obj.limit, 25, 100);

        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view requests in this workspace.',
          });
        }

        return services.store.queryRequests({
          tab,
          currentUserAccountId: caller,
          projectKey,
          actionType,
          riskBand,
          agentId,
          cursor,
          limit,
        });
      }),

    // 2. S2 / S3: getRequestDetail
    getRequestDetail: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const requestId = assertRequestId(obj.requestId, 'requestId');
        const request = await services.store.requireRequest(requestId);
        const projectKey = extractProjectKey(
          request.targetRef,
          request.relatedIssueKey
        );
        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view this request.',
          });
        }

        const auditTrail = await services.audit.getTrailForRequest(requestId);
        const eligibility = await canActorDecideRequest(caller, requestId);

        return {
          request,
          auditTrail,
          canCurrentUserDecide: eligibility.canDecide,
          ...(eligibility.reason
            ? { cannotDecideReason: eligibility.reason }
            : {}),
        };
      }),

    // 3. S3 Issue Panel: listIssueRequests
    listIssueRequests: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const issueKey = assertIssueKey(obj.issueKey, 'issueKey');
        const projectKey = extractProjectKey(issueKey);
        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: `You do not have permission to view issue ${issueKey}.`,
          });
        }

        const { items } = await services.store.queryRequests({
          issueKey,
          limit: 50,
        });
        return { items };
      }),

    // 4. S1, S2, S3: decideRequest
    decideRequest: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const requestId = assertRequestId(obj.requestId, 'requestId');
        if (obj.decision !== 'approve' && obj.decision !== 'deny') {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'decision',
            message: "Field 'decision' must be 'approve' or 'deny'.",
          });
        }
        const decision = obj.decision;
        const note =
          typeof obj.note === 'string' && obj.note.trim().length > 0
            ? obj.note.trim().slice(0, 2000)
            : undefined;

        const targetReq = await services.store.requireRequest(requestId);
        const projectKey = extractProjectKey(
          targetReq.targetRef,
          targetReq.relatedIssueKey
        );
        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (!perms.canBrowseProject && !perms.isJiraAdmin && !perms.isProjectAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to decide requests in this project.',
          });
        }
        if (
          targetReq.approverAccountId &&
          targetReq.approverAccountId !== caller &&
          !perms.isJiraAdmin &&
          !perms.isProjectAdmin
        ) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: `Only designated approver '${targetReq.approverAccountId}' or a project administrator can decide ${requestId}.`,
          });
        }

        const nowIso = now();
        let decided = await services.store.decidePendingRequest({
          requestId,
          actorAccountId: caller,
          decision,
          note,
          nowIso,
        });

        await services.audit.writeEvent({
          requestId: decided.id,
          eventType: decision === 'approve' ? 'approved' : 'denied',
          actor: caller,
          at: nowIso,
          details: {
            ...(note ? { note } : {}),
          },
          snapshotHash: decided.payloadHash,
        });

        if (decision === 'approve') {
          decided = await services.execution.executeClearedRequest({
            requestId: decided.id,
            actor: caller,
            nowIso,
          });
        }

        return { request: decided };
      }),

    // 5. S1: bulkApproveLowRisk
    bulkApproveLowRisk: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        if (!Array.isArray(obj.requestIds) || obj.requestIds.length === 0) {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'requestIds',
            message: "Field 'requestIds' must be a non-empty array of request IDs.",
          });
        }
        if (obj.requestIds.length > 50) {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'requestIds',
            message: 'Bulk approve accepts at most 50 requestIds at a time.',
          });
        }

        const note =
          typeof obj.note === 'string' && obj.note.trim()
            ? obj.note.trim().slice(0, 1000)
            : 'Bulk approved';

        const approvedIds: string[] = [];
        const skipped: Array<{ id: string; reason: string }> = [];

        for (const rawId of obj.requestIds) {
          const id = assertRequestId(rawId, 'requestIds[]');
          const req = await services.store.getRequest(id);
          if (!req) {
            skipped.push({ id, reason: 'Request not found' });
            continue;
          }

          if (req.riskBand === 'high' || req.riskScore >= 70) {
            skipped.push({
              id,
              reason: 'High-risk requests require individual review in the detail drawer',
            });
            continue;
          }

          const eligibility = await canActorDecideRequest(caller, id);
          if (!eligibility.canDecide) {
            skipped.push({
              id,
              reason: eligibility.reason ?? 'Not eligible to approve',
            });
            continue;
          }

          try {
            const nowIso = now();
            const approved = await services.store.decidePendingRequest({
              requestId: id,
              actorAccountId: caller,
              decision: 'approve',
              note,
              nowIso,
            });
            await services.audit.writeEvent({
              requestId: approved.id,
              eventType: 'approved',
              actor: caller,
              at: nowIso,
              details: { bulk: true, note },
              snapshotHash: approved.payloadHash,
            });
            await services.execution.executeClearedRequest({
              requestId: approved.id,
              actor: caller,
              nowIso,
            });
            approvedIds.push(id);
          } catch (err) {
            skipped.push({
              id,
              reason:
                err instanceof WardqueueError ? err.message : 'Execution failed',
            });
          }
        }

        return { approvedIds, skipped };
      }),

    // 6. S2: retryFailedExecution
    retryFailedExecution: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const requestId = assertRequestId(obj.requestId, 'requestId');
        const req = await services.store.requireRequest(requestId);
        const projectKey = extractProjectKey(req.targetRef, req.relatedIssueKey);

        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (
          !perms.isJiraAdmin &&
          !perms.isProjectAdmin &&
          req.decidedByAccountId !== caller &&
          req.approverAccountId !== caller
        ) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message:
              'Only the deciding approver or a project administrator can retry a failed execution.',
          });
        }

        const retried = await services.execution.executeClearedRequest({
          requestId,
          actor: caller,
          nowIso: now(),
          isRetry: true,
        });

        return { request: retried };
      }),

    // 7. S4: listPolicies
    listPolicies: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj =
          raw === undefined || raw === null ? {} : assertPlainObject(raw, 'input');
        const scope =
          typeof obj.scope === 'string' && obj.scope.trim()
            ? obj.scope.trim()
            : undefined;
        const perms = await permissions.getUserPermissions(
          caller,
          scopeToProjectKey(scope)
        );
        if (!perms.canBrowseProject && !perms.isJiraAdmin && !perms.isProjectAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view policies.',
          });
        }
        const policies = await services.store.listPolicies(scope);
        return { policies };
      }),

    // 8. S4: savePolicy
    savePolicy: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const pObj = assertPlainObject(obj.policy, 'policy');

        const scope = assertNonEmptyString(pObj.scope, 'policy.scope', 'global', 128);
        await assertAdminOrProjectAdmin(
          permissions,
          caller,
          scopeToProjectKey(scope)
        );

        const name = assertNonEmptyString(
          pObj.name,
          'policy.name',
          'Require approval for protected merges',
          200
        );
        const actionType =
          pObj.actionType === '*'
            ? '*'
            : assertActionType(pObj.actionType, 'policy.actionType');
        const conditions =
          pObj.conditions !== undefined
            ? assertPlainObject(pObj.conditions, 'policy.conditions')
            : {};
        const effect = assertPolicyEffect(pObj.effect, 'policy.effect');
        const approverStrategy = assertApproverStrategy(
          pObj.approverStrategy,
          'policy.approverStrategy'
        );
        const approvalThreshold =
          typeof pObj.approvalThreshold === 'number'
            ? Math.max(0, Math.min(100, Math.round(pObj.approvalThreshold)))
            : undefined;
        const namedApproverAccountId =
          typeof pObj.namedApproverAccountId === 'string' &&
          pObj.namedApproverAccountId.trim()
            ? pObj.namedApproverAccountId.trim()
            : undefined;

        if (approverStrategy === 'named' && !namedApproverAccountId) {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'policy.namedApproverAccountId',
            message:
              "Field 'namedApproverAccountId' is required when approverStrategy is 'named'.",
          });
        }

        const id =
          typeof pObj.id === 'string' && pObj.id.trim()
            ? pObj.id.trim()
            : `pol-${randomUUID().slice(0, 8)}`;

        const policy: PolicyDTO = {
          id,
          name,
          scope,
          actionType,
          conditions,
          effect,
          ...(approvalThreshold !== undefined ? { approvalThreshold } : {}),
          approverStrategy,
          ...(namedApproverAccountId ? { namedApproverAccountId } : {}),
          enabled: pObj.enabled !== false,
        };

        await services.store.savePolicy(policy);
        return { policy };
      }),

    // 9. S4: deletePolicy
    deletePolicy: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const policyId = assertNonEmptyString(obj.policyId, 'policyId', 'pol-1', 64);
        await assertAdminOrProjectAdmin(permissions, caller);
        await services.store.deletePolicy(policyId);
        return { deleted: true };
      }),

    // 10. S4: applyPolicyTemplate
    applyPolicyTemplate: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const template = assertPolicyTemplateName(obj.template, 'template');
        const scope =
          typeof obj.scope === 'string' && obj.scope.trim()
            ? obj.scope.trim()
            : 'global';

        await assertAdminOrProjectAdmin(
          permissions,
          caller,
          scopeToProjectKey(scope)
        );

        const generated = buildPolicyTemplate(template, scope);
        const policies = await services.store.replacePoliciesForScope(
          scope,
          generated
        );
        return { policies };
      }),

    // 11. S4: simulateRequest ("Test a request" dry-run simulator)
    simulateRequest: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const actionType = assertActionType(obj.actionType, 'actionType');
        const targetRef = assertTargetRefForAction(actionType, obj.targetRef);
        const relatedIssueKey =
          typeof obj.relatedIssueKey === 'string' && obj.relatedIssueKey.trim()
            ? assertIssueKey(obj.relatedIssueKey, 'relatedIssueKey')
            : /^[A-Z][A-Z0-9_]{1,19}-\d+$/.test(targetRef)
              ? targetRef
              : undefined;
        const payload =
          obj.payload !== undefined ? assertPlainObject(obj.payload, 'payload') : {};
        const agentId =
          typeof obj.agentId === 'string' && obj.agentId.trim()
            ? obj.agentId.trim()
            : undefined;

        const nowIso = now();
        const collected = await services.contextCollector.collect({
          actionType,
          targetRef,
          relatedIssueKey,
          sponsorAccountId: caller,
          agentId,
          origin: 'ui_resolver',
        });

        const policies = await services.store.listPolicies();
        const evaluation = evaluateRequest({
          actionType,
          targetRef,
          relatedIssueKey,
          payload,
          context: collected,
          policies,
          nowIso,
        });

        const routed =
          evaluation.decisionStatus === 'pending'
            ? routeApprover({
                strategy: evaluation.requiredApproverStrategy,
                riskBand: evaluation.riskBand,
                riskScore: evaluation.riskScore,
                sponsorAccountId: caller,
                namedApproverAccountId: evaluation.namedApproverAccountId,
                issue: collected.issue,
                teamOwnership: collected.teamOwnership,
              })
            : undefined;

        return {
          projectedStatus: evaluation.decisionStatus,
          riskScore: evaluation.riskScore,
          riskBand: evaluation.riskBand,
          signals: evaluation.signals,
          ...(evaluation.matchedPolicy
            ? { matchedPolicy: evaluation.matchedPolicy }
            : {}),
          ...(routed?.approverAccountId
            ? { routedApprover: routed.approverAccountId }
            : routed?.approverTeamName
              ? { routedApprover: routed.approverTeamName }
              : {}),
        };
      }),

    // 12. S5: listFreezeWindows
    listFreezeWindows: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj =
          raw === undefined || raw === null ? {} : assertPlainObject(raw, 'input');
        const scope =
          typeof obj.scope === 'string' && obj.scope.trim()
            ? obj.scope.trim()
            : undefined;
        const perms = await permissions.getUserPermissions(
          caller,
          scopeToProjectKey(scope)
        );
        if (!perms.canBrowseProject && !perms.isJiraAdmin && !perms.isProjectAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view freeze windows.',
          });
        }
        const windows = await services.store.listFreezeWindows(scope);
        return { windows };
      }),

    // 13. S5: saveFreezeWindow
    saveFreezeWindow: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const wObj = assertPlainObject(obj.window, 'window');

        const scope = assertNonEmptyString(wObj.scope, 'window.scope', 'global', 128);
        await assertAdminOrProjectAdmin(
          permissions,
          caller,
          scopeToProjectKey(scope)
        );

        const startsAt = assertIsoTimestamp(wObj.startsAt, 'window.startsAt');
        const endsAt = assertIsoTimestamp(wObj.endsAt, 'window.endsAt');
        const reason = assertNonEmptyString(
          wObj.reason,
          'window.reason',
          'Weekend production change freeze',
          500
        );
        const recurrenceCronOrRule =
          typeof wObj.recurrenceCronOrRule === 'string' &&
          wObj.recurrenceCronOrRule.trim()
            ? wObj.recurrenceCronOrRule.trim()
            : undefined;
        const id =
          typeof wObj.id === 'string' && wObj.id.trim()
            ? wObj.id.trim()
            : `fw-${randomUUID().slice(0, 8)}`;

        const window: FreezeWindowDTO = {
          id,
          scope,
          startsAt,
          endsAt,
          ...(recurrenceCronOrRule ? { recurrenceCronOrRule } : {}),
          reason,
          createdByAccountId: caller,
        };

        await services.store.saveFreezeWindow(window);
        return { window };
      }),

    // 14. S5: deleteFreezeWindow
    deleteFreezeWindow: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const windowId = assertNonEmptyString(obj.windowId, 'windowId', 'fw-1', 64);
        await assertAdminOrProjectAdmin(permissions, caller);
        await services.store.deleteFreezeWindow(windowId);
        return { deleted: true };
      }),

    // 15. S6: listAuditEvents
    listAuditEvents: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const perms = await permissions.getUserPermissions(caller);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view the audit log.',
          });
        }

        const obj =
          raw === undefined || raw === null ? {} : assertPlainObject(raw, 'input');
        const limit = parseLimit(obj.limit, 50, 200);

        return services.audit.queryEvents({
          requestId:
            typeof obj.requestId === 'string' && obj.requestId.trim()
              ? assertRequestId(obj.requestId, 'requestId')
              : undefined,
          actor:
            typeof obj.actor === 'string' && obj.actor.trim()
              ? obj.actor.trim()
              : undefined,
          eventType:
            typeof obj.eventType === 'string' && obj.eventType.trim()
              ? obj.eventType.trim()
              : undefined,
          from:
            typeof obj.from === 'string' && obj.from.trim()
              ? assertIsoTimestamp(obj.from, 'from')
              : undefined,
          to:
            typeof obj.to === 'string' && obj.to.trim()
              ? assertIsoTimestamp(obj.to, 'to')
              : undefined,
          cursor:
            typeof obj.cursor === 'string' && obj.cursor.trim()
              ? obj.cursor.trim()
              : undefined,
          limit,
        });
      }),

    // 16. S6: exportAuditCsv
    exportAuditCsv: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj =
          raw === undefined || raw === null ? {} : assertPlainObject(raw, 'input');
        const projectKey =
          typeof obj.projectKey === 'string' && obj.projectKey.trim()
            ? obj.projectKey.trim().toUpperCase()
            : undefined;

        const perms = await permissions.getUserPermissions(caller, projectKey);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to export audit logs.',
          });
        }

        const from =
          typeof obj.from === 'string' && obj.from.trim()
            ? assertIsoTimestamp(obj.from, 'from')
            : undefined;
        const to =
          typeof obj.to === 'string' && obj.to.trim()
            ? assertIsoTimestamp(obj.to, 'to')
            : undefined;

        const [events, allRequests] = await Promise.all([
          services.audit.listAllEvents(),
          services.store.listAllRequests(),
        ]);
        const requestsById = new Map(allRequests.map((r) => [r.id, r]));

        return buildAuditCsvExport({
          events,
          requestsById,
          from,
          to,
          projectKey,
          generatedAtIso: now(),
        });
      }),

    // 17. S7: listAgents
    listAgents: (_raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const perms = await permissions.getUserPermissions(caller);
        if (!perms.canBrowseProject && !perms.isJiraAdmin) {
          throw new WardqueueError({
            code: 'PERMISSION_DENIED',
            message: 'You do not have permission to view connected agents.',
          });
        }
        const agents = await services.store.listAgents();
        return { agents };
      }),

    // 18. S7: revokeAgent
    revokeAgent: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        const obj = assertPlainObject(raw, 'input');
        const agentId = assertNonEmptyString(obj.agentId, 'agentId', 'claude-1', 128);
        if (typeof obj.revoked !== 'boolean') {
          throw new WardqueueError({
            code: 'VALIDATION_ERROR',
            field: 'revoked',
            message: "Field 'revoked' must be a boolean.",
          });
        }

        const targetAgent = await services.store.getAgent(agentId);
        if (!targetAgent) {
          throw new WardqueueError({
            code: 'NOT_FOUND',
            field: 'agentId',
            message: `Agent '${agentId}' was not found.`,
          });
        }

        // Either an administrator OR the agent's human sponsor can revoke it
        if (targetAgent.sponsorAccountId !== caller) {
          await assertAdminOrProjectAdmin(permissions, caller);
        }

        const agent = await services.store.setAgentRevoked(agentId, obj.revoked);
        return { agent };
      }),

    // 19. S8: getSetupConfig
    getSetupConfig: (_raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        await assertAdminOrProjectAdmin(permissions, caller);

        const appId = extractAppIdFromContext(ctx);
        const mcpEndpointUrl = `https://mcp.atlassian.com/forge/${appId}`;
        const settings = await services.store.getSettings();

        return {
          appId,
          mcpEndpointUrl,
          snippets: buildSetupSnippets(mcpEndpointUrl),
          ...(settings.lastPingAt ? { lastPingAt: settings.lastPingAt } : {}),
        };
      }),

    // 20. S8: sendSetupTestRequest
    sendSetupTestRequest: (raw, ctx) =>
      withResolverEnvelope(async () => {
        const caller = extractCallerAccountId(ctx);
        await assertAdminOrProjectAdmin(permissions, caller);

        const obj = assertPlainObject(raw, 'input');
        const issueKey = assertIssueKey(obj.issueKey, 'issueKey');
        const nowIso = now();

        const mcpRes = await handleRequestAction(
          {
            actionType: 'jira.comment',
            targetRef: issueKey,
            relatedIssueKey: issueKey,
            payload: {
              body: `Wardqueue setup health check verified at ${nowIso}.`,
            },
            reason: 'Setup & Connect health check from Wardqueue Admin',
            idempotencyKey: `setup-health-check:${issueKey}:${nowIso}`,
            agentClient: 'custom',
            agentId: `wardqueue-setup-check:${caller}`,
            agentDisplayName: 'Wardqueue Setup Health Check',
          },
          ctx,
          services
        );

        if (!mcpRes.ok) {
          throw new WardqueueError({
            code: mcpRes.error.code,
            field: mcpRes.error.field,
            message: mcpRes.error.problem,
          });
        }

        const request = await services.store.requireRequest(mcpRes.id);
        return { request };
      }),
  };
}

/**
 * Registers all 20 Custom UI resolvers onto an `@forge/resolver` instance.
 */
export function buildForgeResolverDefinition(deps: ResolverDependencies) {
  const resolver = new Resolver();
  const handlers = createResolverHandlers(deps);

  for (const [name, fn] of Object.entries(handlers)) {
    resolver.define(name, async (req: { payload?: unknown; context?: unknown }) =>
      fn(req.payload, req.context as ForgeInvocationContext | undefined)
    );
  }

  return resolver.getDefinitions();
}
