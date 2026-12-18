import { describe, expect, it } from 'vitest';
import {
  extractProjectKey,
  sanitizeErrorMessage,
  toMcpFailure,
  toResolverFailure,
  validateExplainPolicyInput,
  validateGetRequestStatusInput,
  validateRequestActionInput,
  WardqueueError,
} from '../src/types';

describe('shared data contract validation & error envelopes', () => {
  it('validates a well-formed bitbucket.merge_pr request_action input', () => {
    const parsed = validateRequestActionInput({
      actionType: 'bitbucket.merge_pr',
      targetRef: 'lumen-pay/api#42',
      relatedIssueKey: 'PAY-231',
      payload: { targetBranch: 'main', linesChanged: 140 },
      reason: 'Fix payment retry jitter after staging check',
      idempotencyKey: 'req-pay-231-pr42',
      agentClient: 'claude-code',
      agentId: 'claude-pay-agent',
      agentDisplayName: 'Claude Code',
    });

    expect(parsed.actionType).toBe('bitbucket.merge_pr');
    expect(parsed.targetRef).toBe('lumen-pay/api#42');
    expect(parsed.relatedIssueKey).toBe('PAY-231');
    expect(extractProjectKey(parsed.targetRef, parsed.relatedIssueKey)).toBe('PAY');
  });

  it('automatically derives relatedIssueKey when targetRef is a Jira issue key', () => {
    const parsed = validateRequestActionInput({
      actionType: 'jira.comment',
      targetRef: 'PAY-231',
      payload: { body: 'Build green on CI.' },
      reason: 'Post CI verification comment',
      idempotencyKey: 'comment-1',
    });

    expect(parsed.relatedIssueKey).toBe('PAY-231');
  });

  it('returns structured agent-actionable MCP error without leaking stack traces', () => {
    let caught: unknown;
    try {
      validateRequestActionInput({
        actionType: 'bitbucket.merge_pr',
        targetRef: 'invalid-ref',
        payload: {},
        reason: 'merge',
        idempotencyKey: 'k1',
      });
    } catch (err) {
      caught = err;
    }

    const mcpError = toMcpFailure(caught);
    expect(mcpError.ok).toBe(false);
    expect(mcpError.error.code).toBe('VALIDATION_ERROR');
    expect(mcpError.error.field).toBe('targetRef');
    expect(mcpError.error.example).toBe('lumen-pay/api#42');
    expect(JSON.stringify(mcpError)).not.toContain('at validateRequestActionInput');
  });

  it('strips stack lines and internal errors in resolver failure envelopes', () => {
    const internalErr = new Error('Database timeout\n    at Query.run (/app/src/db.ts:44:12)');
    const env = toResolverFailure(internalErr);
    expect(env.ok).toBe(false);
    expect(env.error.code).toBe('INTERNAL_ERROR');
    expect(env.error.message).not.toContain('/app/src/db.ts');

    const sanitized = sanitizeErrorMessage(
      'Bad state at Object.run (/secret/path.ts:12:3)\n    at next (/secret/path.ts:20:1)'
    );
    expect(sanitized).toBe('Bad state');
  });

  it('validates get_request_status and explain_policy inputs', () => {
    expect(validateGetRequestStatusInput({ requestId: 'WQ-17' })).toEqual({
      requestId: 'WQ-17',
    });

    expect(() => validateGetRequestStatusInput({ requestId: '17' })).toThrowError(
      WardqueueError
    );

    const dryRun = validateExplainPolicyInput({
      actionType: 'jira.transition',
      targetRef: 'PAY-231',
      payload: { targetStatus: 'Done' },
    });
    expect(dryRun.relatedIssueKey).toBe('PAY-231');
  });
});
