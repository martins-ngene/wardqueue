import { PolicyDTO, PolicyTemplateName } from '../types';

/**
 * Three built-in policy templates (F10: "Strict", "Balanced", "Startup")
 */
export function buildPolicyTemplate(
  template: PolicyTemplateName,
  scope = 'global'
): PolicyDTO[] {
  const slug = scope.replace(/[^a-zA-Z0-9_-]/g, '_');

  if (template === 'strict') {
    return [
      {
        id: `tpl-strict-freeze-deny-${slug}`,
        name: 'Block merges and pipelines during freeze windows',
        scope,
        actionType: '*',
        conditions: {
          duringFreeze: true,
          actionTypes: ['bitbucket.merge_pr', 'bitbucket.trigger_pipeline', 'jira.transition'],
        },
        effect: 'deny',
        approverStrategy: 'owner',
        enabled: true,
      },
      {
        id: `tpl-strict-merge-${slug}`,
        name: 'Require owner approval for all PR merges',
        scope,
        actionType: 'bitbucket.merge_pr',
        conditions: {},
        effect: 'require_approval',
        approvalThreshold: 0,
        approverStrategy: 'owner',
        enabled: true,
      },
      {
        id: `tpl-strict-pipeline-${slug}`,
        name: 'Require owner approval for all pipeline triggers',
        scope,
        actionType: 'bitbucket.trigger_pipeline',
        conditions: {},
        effect: 'require_approval',
        approvalThreshold: 0,
        approverStrategy: 'owner',
        enabled: true,
      },
      {
        id: `tpl-strict-incident-resolve-${slug}`,
        name: 'Require owner approval to resolve incidents',
        scope,
        actionType: 'jsm.resolve_incident',
        conditions: {},
        effect: 'require_approval',
        approvalThreshold: 0,
        approverStrategy: 'owner',
        enabled: true,
      },
      {
        id: `tpl-strict-threshold-${slug}`,
        name: 'Require project lead approval at risk score >= 20',
        scope,
        actionType: '*',
        conditions: { minRiskScore: 20 },
        effect: 'require_approval',
        approvalThreshold: 20,
        approverStrategy: 'project_lead',
        enabled: true,
      },
    ];
  }

  if (template === 'startup') {
    return [
      {
        id: `tpl-startup-freeze-prod-${slug}`,
        name: 'Block production pipeline triggers during freeze windows',
        scope,
        actionType: 'bitbucket.trigger_pipeline',
        conditions: { duringFreeze: true, productionOnly: true },
        effect: 'deny',
        approverStrategy: 'project_lead',
        enabled: true,
      },
      {
        id: `tpl-startup-incident-merge-${slug}`,
        name: 'Require owner approval for protected merges during active incidents',
        scope,
        actionType: 'bitbucket.merge_pr',
        conditions: { protectedBranchOnly: true, duringActiveIncident: true },
        effect: 'require_approval',
        approvalThreshold: 50,
        approverStrategy: 'owner',
        enabled: true,
      },
      {
        id: `tpl-startup-high-score-${slug}`,
        name: 'Auto-allow routine work under risk score 50',
        scope,
        actionType: '*',
        conditions: { maxRiskScore: 49, excludeIrreversible: true },
        effect: 'allow',
        approvalThreshold: 50,
        approverStrategy: 'project_lead',
        enabled: true,
      },
    ];
  }

  // Default: 'balanced'
  return [
    {
      id: `tpl-balanced-freeze-deny-${slug}`,
      name: 'Block protected merges and production deploys during freeze windows',
      scope,
      actionType: '*',
      conditions: {
        duringFreeze: true,
        actionTypes: ['bitbucket.merge_pr', 'bitbucket.trigger_pipeline'],
      },
      effect: 'deny',
      approverStrategy: 'owner',
      enabled: true,
    },
    {
      id: `tpl-balanced-protected-merge-${slug}`,
      name: 'Require owner approval for protected branch merges',
      scope,
      actionType: 'bitbucket.merge_pr',
      conditions: { protectedBranchOnly: true },
      effect: 'require_approval',
      approvalThreshold: 30,
      approverStrategy: 'owner',
      enabled: true,
    },
    {
      id: `tpl-balanced-prod-pipeline-${slug}`,
      name: 'Require owner approval for production pipelines',
      scope,
      actionType: 'bitbucket.trigger_pipeline',
      conditions: { productionOnly: true },
      effect: 'require_approval',
      approvalThreshold: 30,
      approverStrategy: 'owner',
      enabled: true,
    },
    {
      id: `tpl-balanced-done-transition-${slug}`,
      name: 'Require project lead approval to transition issues to Done or Closed',
      scope,
      actionType: 'jira.transition',
      conditions: { targetStatuses: ['Done', 'Closed', 'Resolved'] },
      effect: 'require_approval',
      approvalThreshold: 30,
      approverStrategy: 'project_lead',
      enabled: true,
    },
    {
      id: `tpl-balanced-resolve-incident-${slug}`,
      name: 'Always require owner approval to resolve incidents',
      scope,
      actionType: 'jsm.resolve_incident',
      conditions: {},
      effect: 'require_approval',
      approvalThreshold: 0,
      approverStrategy: 'owner',
      enabled: true,
    },
  ];
}
