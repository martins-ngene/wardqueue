import api, { route } from '@forge/api';
import { AdfDocument, parsePullRequestRef } from '../context';
import { ActionType, WardqueueError } from '../types';

/**
 * Low-level Atlassian write transport used EXCLUSIVELY by ExecutionEngine.
 * All Jira, JSM, and Bitbucket mutations flow through this adapter after
 * clearance, snapshot hash verification, and idempotency ledger checks.
 */
export interface AtlassianWriteTransport {
  addJiraComment(
    issueKey: string,
    adfBody: AdfDocument
  ): Promise<Record<string, unknown>>;
  updateJiraFields(
    issueKey: string,
    fields: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  transitionJiraIssue(
    issueKey: string,
    params: { transitionId?: string; targetStatus?: string }
  ): Promise<Record<string, unknown>>;
  assignJiraIssue(
    issueKey: string,
    accountId: string | null
  ): Promise<Record<string, unknown>>;
  mergeBitbucketPullRequest(params: {
    workspace: string;
    repoSlug: string;
    prId: number;
    message: string;
    mergeStrategy?: string;
    closeSourceBranch?: boolean;
  }): Promise<Record<string, unknown>>;
  triggerBitbucketPipeline(params: {
    workspace: string;
    repoSlug: string;
    refName: string;
    environment?: string;
    variables?: Array<{ key: string; value: string; secured?: boolean }>;
  }): Promise<Record<string, unknown>>;
}

export function plainTextToAdf(text: string): AdfDocument {
  return {
    version: 1,
    type: 'doc',
    content: text.split('\n\n').map((para) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: para }],
    })),
  };
}

export class ForgeAtlassianWriteTransport implements AtlassianWriteTransport {
  async addJiraComment(
    issueKey: string,
    adfBody: AdfDocument
  ): Promise<Record<string, unknown>> {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: adfBody }),
      });

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Jira comment creation failed on ${issueKey} with HTTP ${res.status}.`,
      });
    }

    const data = (await res.json()) as { id?: string; created?: string };
    return {
      issueKey,
      commentId: data.id ?? 'created',
      createdAt: data.created,
    };
  }

  async updateJiraFields(
    issueKey: string,
    fields: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Jira field update failed on ${issueKey} with HTTP ${res.status}.`,
      });
    }

    return {
      issueKey,
      updatedFields: Object.keys(fields),
    };
  }

  async transitionJiraIssue(
    issueKey: string,
    params: { transitionId?: string; targetStatus?: string }
  ): Promise<Record<string, unknown>> {
    let resolvedId = params.transitionId;
    let resolvedName = params.targetStatus;

    if (!resolvedId) {
      const listRes = await api
        .asApp()
        .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
      if (!listRes.ok) {
        throw new WardqueueError({
          code: 'EXECUTION_FAILED',
          message: `Could not fetch available transitions for ${issueKey} (HTTP ${listRes.status}).`,
        });
      }
      const listBody = (await listRes.json()) as {
        transitions?: Array<{
          id?: string;
          name?: string;
          to?: { name?: string };
        }>;
      };
      const desired = (params.targetStatus ?? '').trim().toLowerCase();
      const match = (listBody.transitions ?? []).find(
        (t) =>
          t.name?.trim().toLowerCase() === desired ||
          t.to?.name?.trim().toLowerCase() === desired
      );
      if (!match?.id) {
        throw new WardqueueError({
          code: 'EXECUTION_FAILED',
          message: `No workflow transition matching '${params.targetStatus}' is available on ${issueKey}.`,
        });
      }
      resolvedId = match.id;
      resolvedName = match.to?.name ?? match.name;
    }

    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transition: { id: resolvedId } }),
      });

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Jira transition failed on ${issueKey} with HTTP ${res.status}.`,
      });
    }

    return {
      issueKey,
      transitionId: resolvedId,
      targetStatus: resolvedName ?? params.targetStatus,
    };
  }

  async assignJiraIssue(
    issueKey: string,
    accountId: string | null
  ): Promise<Record<string, unknown>> {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ accountId }),
      });

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Jira assignment failed on ${issueKey} with HTTP ${res.status}.`,
      });
    }

    return {
      issueKey,
      assignedToAccountId: accountId,
    };
  }

  async mergeBitbucketPullRequest(params: {
    workspace: string;
    repoSlug: string;
    prId: number;
    message: string;
    mergeStrategy?: string;
    closeSourceBranch?: boolean;
  }): Promise<Record<string, unknown>> {
    const appClient = api.asApp() as unknown as {
      requestBitbucket?: (
        r: ReturnType<typeof route>,
        init?: RequestInit
      ) => Promise<Response>;
    };
    if (typeof appClient.requestBitbucket !== 'function') {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: 'Bitbucket runtime client is unavailable in this installation.',
      });
    }

    const res = await appClient.requestBitbucket(
      route`/2.0/repositories/${params.workspace}/${params.repoSlug}/pullrequests/${String(params.prId)}/merge`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'pullrequest',
          message: params.message,
          ...(params.mergeStrategy
            ? { merge_strategy: params.mergeStrategy }
            : {}),
          ...(params.closeSourceBranch !== undefined
            ? { close_source_branch: params.closeSourceBranch }
            : {}),
        }),
      }
    );

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Bitbucket PR merge failed for ${params.workspace}/${params.repoSlug}#${params.prId} (HTTP ${res.status}).`,
      });
    }

    const body = (await res.json()) as {
      state?: string;
      merge_commit?: { hash?: string };
    };

    return {
      pullRequest: `${params.workspace}/${params.repoSlug}#${params.prId}`,
      state: body.state ?? 'MERGED',
      mergeCommit: body.merge_commit?.hash,
    };
  }

  async triggerBitbucketPipeline(params: {
    workspace: string;
    repoSlug: string;
    refName: string;
    environment?: string;
    variables?: Array<{ key: string; value: string; secured?: boolean }>;
  }): Promise<Record<string, unknown>> {
    const appClient = api.asApp() as unknown as {
      requestBitbucket?: (
        r: ReturnType<typeof route>,
        init?: RequestInit
      ) => Promise<Response>;
    };
    if (typeof appClient.requestBitbucket !== 'function') {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: 'Bitbucket runtime client is unavailable in this installation.',
      });
    }

    const res = await appClient.requestBitbucket(
      route`/2.0/repositories/${params.workspace}/${params.repoSlug}/pipelines/`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: {
            ref_type: 'branch',
            type: 'pipeline_ref_target',
            ref_name: params.refName,
          },
          ...(params.variables ? { variables: params.variables } : {}),
        }),
      }
    );

    if (!res.ok) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Bitbucket pipeline trigger failed for ${params.workspace}/${params.repoSlug} (HTTP ${res.status}).`,
      });
    }

    const body = (await res.json()) as {
      uuid?: string;
      build_number?: number;
    };

    return {
      repository: `${params.workspace}/${params.repoSlug}`,
      refName: params.refName,
      ...(params.environment ? { environment: params.environment } : {}),
      pipelineUuid: body.uuid,
      buildNumber: body.build_number,
    };
  }
}

export async function dispatchActionByType(params: {
  actionType: ActionType;
  targetRef: string;
  payload: Record<string, unknown>;
  requestId: string;
  transport: AtlassianWriteTransport;
}): Promise<Record<string, unknown>> {
  const { actionType, targetRef, payload, requestId, transport } = params;

  switch (actionType) {
    case 'jira.comment': {
      const adf =
        typeof payload.adf === 'object' && payload.adf !== null
          ? (payload.adf as AdfDocument)
          : plainTextToAdf(String(payload.body ?? ''));
      return transport.addJiraComment(targetRef, adf);
    }

    case 'jira.update_fields': {
      const fields = (payload.fields ?? {}) as Record<string, unknown>;
      return transport.updateJiraFields(targetRef, fields);
    }

    case 'jira.transition': {
      return transport.transitionJiraIssue(targetRef, {
        transitionId:
          typeof payload.transitionId === 'string'
            ? payload.transitionId
            : undefined,
        targetStatus:
          typeof payload.targetStatus === 'string'
            ? payload.targetStatus
            : undefined,
      });
    }

    case 'jira.assign': {
      const accountId =
        payload.accountId === null ? null : String(payload.accountId);
      return transport.assignJiraIssue(targetRef, accountId);
    }

    case 'bitbucket.merge_pr': {
      const pr = parsePullRequestRef(targetRef);
      if (!pr) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'targetRef',
          message: `Invalid pull request reference '${targetRef}'.`,
        });
      }
      const message =
        typeof payload.commitMessage === 'string' && payload.commitMessage.trim()
          ? payload.commitMessage.trim()
          : `Merged via Wardqueue (${requestId})`;
      return transport.mergeBitbucketPullRequest({
        ...pr,
        message,
        mergeStrategy:
          typeof payload.mergeStrategy === 'string'
            ? payload.mergeStrategy
            : undefined,
        closeSourceBranch:
          typeof payload.closeSourceBranch === 'boolean'
            ? payload.closeSourceBranch
            : undefined,
      });
    }

    case 'bitbucket.trigger_pipeline': {
      const repoClean = targetRef.split('#')[0] ?? targetRef;
      const [workspace, repoSlug] = repoClean.split('/');
      if (!workspace || !repoSlug) {
        throw new WardqueueError({
          code: 'VALIDATION_ERROR',
          field: 'targetRef',
          message: `Invalid repository reference '${targetRef}'.`,
        });
      }
      const refName = String(payload.refName ?? payload.branch ?? 'main');
      return transport.triggerBitbucketPipeline({
        workspace,
        repoSlug,
        refName,
        environment:
          typeof payload.environment === 'string'
            ? payload.environment
            : undefined,
        variables: Array.isArray(payload.variables)
          ? (payload.variables as Array<{
              key: string;
              value: string;
              secured?: boolean;
            }>)
          : undefined,
      });
    }

    case 'jsm.resolve_incident': {
      const note = String(payload.resolutionNote ?? 'Resolved via Wardqueue.');
      const commentResult = await transport.addJiraComment(
        targetRef,
        plainTextToAdf(`Incident resolution (${requestId}): ${note}`)
      );
      const transitionResult = await transport.transitionJiraIssue(targetRef, {
        transitionId:
          typeof payload.transitionId === 'string'
            ? payload.transitionId
            : undefined,
        targetStatus:
          typeof payload.targetStatus === 'string'
            ? payload.targetStatus
            : 'Resolved',
      });
      return {
        incidentKey: targetRef,
        comment: commentResult,
        transition: transitionResult,
      };
    }
  }
}
