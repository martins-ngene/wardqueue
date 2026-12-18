import { AgentRequestDTO } from '../types';

/**
 * Pure Atlassian Document Format (ADF v1) payload builders for Jira work-item
 * `@mention` approval notifications and expiry notices (F7, F13).
 *
 * Note: Actual Jira comment delivery is dispatched exclusively through the
 * idempotent execution engine (`src/execution/`) so every Jira write carries an idempotency key.
 */
export interface AdfDocument {
  version: 1;
  type: 'doc';
  content: Array<Record<string, unknown>>;
}

export function buildApprovalRequestMentionAdf(
  request: AgentRequestDTO
): AdfDocument {
  const headerContent: Array<Record<string, unknown>> = [];

  if (request.approverAccountId) {
    headerContent.push(
      {
        type: 'mention',
        attrs: {
          id: request.approverAccountId,
        },
      },
      {
        type: 'text',
        text: ' ',
      }
    );
  }

  headerContent.push(
    {
      type: 'text',
      text: `Wardqueue clearance needed for ${request.id}`,
      marks: [{ type: 'strong' }],
    },
    {
      type: 'text',
      text: ` — ${request.riskBand.toUpperCase()} risk (${request.riskScore}/100)`,
    }
  );

  const signalSummary =
    request.signals.length > 0
      ? request.signals
          .map(
            (s) =>
              `${s.signal}: ${s.observedValue} (${s.contribution >= 0 ? `+${s.contribution}` : s.contribution})`
          )
          .join('; ')
      : 'Policy requires manual approval';

  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: headerContent,
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Requested action: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: request.payloadPreview },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Agent & reason: ', marks: [{ type: 'strong' }] },
          {
            type: 'text',
            text: `${request.agentDisplayName} (${request.agentClient}) — "${request.reason}"`,
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Risk signals: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: signalSummary },
        ],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `Open the Wardqueue Approval Queue or this work item's Wardqueue panel to approve or deny before ${request.expiresAt}.`,
          },
        ],
      },
    ],
  };
}

export function buildRequestExpiredNoticeAdf(
  request: AgentRequestDTO
): AdfDocument {
  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `Wardqueue request ${request.id} expired`,
            marks: [{ type: 'strong' }],
          },
          {
            type: 'text',
            text: ` without a decision (${request.payloadPreview}). No changes were executed.`,
          },
        ],
      },
    ],
  };
}
