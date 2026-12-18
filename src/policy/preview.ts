import { ActionType } from '../types';

export function formatPayloadPreview(
  actionType: ActionType,
  targetRef: string,
  payload: Record<string, unknown>
): string {
  switch (actionType) {
    case 'bitbucket.merge_pr': {
      const prMatch = /^([^#]+)#(\d+)$/.exec(targetRef);
      const repoLabel = prMatch?.[1] ?? targetRef;
      const prNum = prMatch?.[2];
      const branch =
        typeof payload.targetBranch === 'string' && payload.targetBranch.trim()
          ? payload.targetBranch.trim()
          : 'target branch';
      return prNum
        ? `Merge PR #${prNum} (${repoLabel}) -> ${branch}`
        : `Merge ${targetRef} -> ${branch}`;
    }
    case 'bitbucket.trigger_pipeline': {
      const refName =
        typeof payload.refName === 'string'
          ? payload.refName
          : typeof payload.branch === 'string'
            ? payload.branch
            : 'default';
      const env =
        typeof payload.environment === 'string' && payload.environment.trim()
          ? `, env: ${payload.environment.trim()}`
          : '';
      return `Trigger pipeline on ${targetRef} (${refName}${env})`;
    }
    case 'jira.transition': {
      const dest =
        typeof payload.targetStatus === 'string'
          ? payload.targetStatus
          : typeof payload.transitionId === 'string'
            ? `transition #${payload.transitionId}`
            : 'next status';
      return `Transition ${targetRef} -> ${dest}`;
    }
    case 'jira.update_fields': {
      const fields =
        typeof payload.fields === 'object' && payload.fields !== null
          ? Object.keys(payload.fields as Record<string, unknown>)
          : [];
      const list = fields.slice(0, 4).join(', ');
      const suffix = fields.length > 4 ? `, +${fields.length - 4} more` : '';
      return `Update ${targetRef} fields (${list || 'none'}${suffix})`;
    }
    case 'jira.assign': {
      const accountId = payload.accountId;
      if (accountId === null) {
        return `Unassign ${targetRef}`;
      }
      const label =
        typeof payload.assigneeDisplayName === 'string'
          ? payload.assigneeDisplayName
          : String(accountId ?? 'assignee');
      return `Assign ${targetRef} -> ${label}`;
    }
    case 'jira.comment': {
      const rawBody = typeof payload.body === 'string' ? payload.body.trim() : '';
      const snippet =
        rawBody.length > 60 ? `${rawBody.slice(0, 57)}...` : rawBody;
      return `Comment on ${targetRef}: "${snippet}"`;
    }
    case 'jsm.resolve_incident': {
      return `Resolve incident ${targetRef}`;
    }
  }
}
