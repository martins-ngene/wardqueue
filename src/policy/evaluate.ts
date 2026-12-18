import {
  ActionType,
  ApproverStrategy,
  extractProjectKey,
  PolicyDTO,
  RiskBand,
  RiskSignalDTO,
} from '../types';
import { doesScopeMatch, findActiveFreezeWindows } from './freeze';
import { formatPayloadPreview } from './preview';
import { RiskScoreResult, scoreRequest, ScoringContext } from './score';

export interface EvaluateRequestParams {
  actionType: ActionType;
  targetRef: string;
  relatedIssueKey?: string;
  payload: Record<string, unknown>;
  context: Omit<ScoringContext, 'activeFreezeWindows'> & {
    freezeWindows: ScoringContext['activeFreezeWindows'];
  };
  policies: readonly PolicyDTO[];
  nowIso: string;
}

export interface PolicyEvaluationResult {
  decisionStatus: 'auto_allowed' | 'pending' | 'denied';
  riskScore: number;
  riskBand: RiskBand;
  signals: RiskSignalDTO[];
  matchedPolicy?: PolicyDTO;
  requiredApproverStrategy: ApproverStrategy;
  namedApproverAccountId?: string;
  payloadPreview: string;
  explanation: string;
}

export function deriveCandidateScopes(
  targetRef: string,
  relatedIssueKey?: string
): string[] {
  const scopes: string[] = ['global'];
  const projectKey = extractProjectKey(targetRef, relatedIssueKey);
  if (projectKey) {
    scopes.push(`project:${projectKey}`);
  }
  const repoMatch = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)(?:#\d+)?$/.exec(
    targetRef
  );
  if (repoMatch?.[1]) {
    scopes.push(`repo:${repoMatch[1]}`);
  }
  return scopes;
}

function scopeSpecificity(scope: string): number {
  if (scope.startsWith('repo:')) return 3;
  if (scope.startsWith('project:')) return 2;
  return 1;
}

function effectPrecedence(effect: PolicyDTO['effect']): number {
  if (effect === 'deny') return 3;
  if (effect === 'require_approval') return 2;
  return 1;
}

const COMPLETION_STATUSES = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);

function isCompletionTransition(
  actionType: ActionType,
  payload: Record<string, unknown>
): boolean {
  if (actionType !== 'jira.transition') return false;
  const target =
    typeof payload.targetStatus === 'string'
      ? payload.targetStatus.trim().toLowerCase()
      : '';
  return COMPLETION_STATUSES.has(target);
}

function doesPolicyConditionMatch(params: {
  policy: PolicyDTO;
  actionType: ActionType;
  payload: Record<string, unknown>;
  scoreResult: RiskScoreResult;
  hasActiveFreeze: boolean;
  hasActiveIncident: boolean;
}): boolean {
  const { policy, actionType, payload, scoreResult, hasActiveFreeze, hasActiveIncident } =
    params;

  if (!policy.enabled) return false;
  if (policy.actionType !== '*' && policy.actionType !== actionType) {
    return false;
  }

  const cond = policy.conditions ?? {};

  if (Array.isArray(cond.actionTypes) && cond.actionTypes.length > 0) {
    if (!cond.actionTypes.includes(actionType)) {
      return false;
    }
  }

  if (cond.duringFreeze === true && !hasActiveFreeze) {
    return false;
  }

  if (cond.duringActiveIncident === true && !hasActiveIncident) {
    return false;
  }

  if (cond.protectedBranchOnly === true && !scoreResult.isProtectedBranch) {
    return false;
  }

  if (cond.productionOnly === true && !scoreResult.isProductionEnvironment) {
    return false;
  }

  if (typeof cond.minRiskScore === 'number' && scoreResult.score < cond.minRiskScore) {
    return false;
  }

  if (typeof cond.maxRiskScore === 'number' && scoreResult.score > cond.maxRiskScore) {
    return false;
  }

  if (
    cond.excludeIrreversible === true &&
    scoreResult.signals.some((s) => s.signal === 'irreversible_action')
  ) {
    return false;
  }

  if (Array.isArray(cond.targetStatuses) && cond.targetStatuses.length > 0) {
    const targetStatus =
      typeof payload.targetStatus === 'string'
        ? payload.targetStatus.trim().toLowerCase()
        : '';
    const allowedSet = new Set(
      cond.targetStatuses.map((s) => String(s).trim().toLowerCase())
    );
    if (!allowedSet.has(targetStatus)) {
      return false;
    }
  }

  if (Array.isArray(cond.environments) && cond.environments.length > 0) {
    const env =
      typeof payload.environment === 'string'
        ? payload.environment.trim().toLowerCase()
        : '';
    const envSet = new Set(
      cond.environments.map((e) => String(e).trim().toLowerCase())
    );
    if (!envSet.has(env)) {
      return false;
    }
  }

  if (
    typeof policy.approvalThreshold === 'number' &&
    policy.effect === 'require_approval' &&
    Object.keys(cond).length === 0
  ) {
    return scoreResult.score >= policy.approvalThreshold;
  }

  return true;
}

function defaultStrategyForBand(
  band: Exclude<RiskBand, 'blocked'>
): ApproverStrategy {
  // Section 5.2: 30-69 = 1 approver (project_lead / team), 70-100 = owner or project lead
  return band === 'high' ? 'owner' : 'project_lead';
}

/**
 * Pure Policy & Risk Evaluator (Lane B).
 * Combines weighted risk scoring, active freeze windows, admin policies, and Section 5.3 MVP defaults.
 */
export function evaluateRequest(
  params: EvaluateRequestParams
): PolicyEvaluationResult {
  const scopes = deriveCandidateScopes(params.targetRef, params.relatedIssueKey);
  const activeFreezeWindows = findActiveFreezeWindows({
    windows: params.context.freezeWindows,
    scopes,
    nowIso: params.nowIso,
  });

  const scoringContext: ScoringContext = {
    issue: params.context.issue,
    openIncidents: params.context.openIncidents,
    activeFreezeWindows,
    pullRequest: params.context.pullRequest,
    teamOwnership: params.context.teamOwnership,
    agentProfile: params.context.agentProfile,
  };

  const scoreResult = scoreRequest(scoringContext, {
    actionType: params.actionType,
    targetRef: params.targetRef,
    payload: params.payload,
  });

  const payloadPreview = formatPayloadPreview(
    params.actionType,
    params.targetRef,
    params.payload
  );

  const hasActiveFreeze = activeFreezeWindows.length > 0;
  const hasActiveIncident = scoreResult.signals.some(
    (s) => s.signal === 'active_incident'
  );

  // Filter & rank matching admin policies
  const matchingPolicies = params.policies
    .filter((p) => doesScopeMatch(p.scope, scopes))
    .filter((p) =>
      doesPolicyConditionMatch({
        policy: p,
        actionType: params.actionType,
        payload: params.payload,
        scoreResult,
        hasActiveFreeze,
        hasActiveIncident,
      })
    )
    .sort((a, b) => {
      // Any explicit 'deny' always wins regardless of score (Section 5.2)
      if (a.effect === 'deny' && b.effect !== 'deny') return -1;
      if (b.effect === 'deny' && a.effect !== 'deny') return 1;
      const specDiff = scopeSpecificity(b.scope) - scopeSpecificity(a.scope);
      if (specDiff !== 0) return specDiff;
      return effectPrecedence(b.effect) - effectPrecedence(a.effect);
    });

  const topPolicy = matchingPolicies[0];

  // 1. Explicit policy match
  if (topPolicy) {
    if (topPolicy.effect === 'deny') {
      return {
        decisionStatus: 'denied',
        riskScore: scoreResult.score,
        riskBand: 'blocked',
        signals: scoreResult.signals,
        matchedPolicy: topPolicy,
        requiredApproverStrategy: topPolicy.approverStrategy,
        namedApproverAccountId: topPolicy.namedApproverAccountId,
        payloadPreview,
        explanation: `Blocked by policy "${topPolicy.name}" (${topPolicy.scope}).`,
      };
    }

    if (topPolicy.effect === 'require_approval') {
      const effectiveBand =
        scoreResult.band === 'low' ? 'medium' : scoreResult.band;
      return {
        decisionStatus: 'pending',
        riskScore: scoreResult.score,
        riskBand: effectiveBand,
        signals: scoreResult.signals,
        matchedPolicy: topPolicy,
        requiredApproverStrategy:
          effectiveBand === 'high' ? 'owner' : topPolicy.approverStrategy,
        namedApproverAccountId: topPolicy.namedApproverAccountId,
        payloadPreview,
        explanation: `Requires human approval under policy "${topPolicy.name}" (risk score ${scoreResult.score}/100, ${effectiveBand.toUpperCase()}).`,
      };
    }

    if (topPolicy.effect === 'allow') {
      return {
        decisionStatus: 'auto_allowed',
        riskScore: scoreResult.score,
        riskBand: scoreResult.band,
        signals: scoreResult.signals,
        matchedPolicy: topPolicy,
        requiredApproverStrategy: topPolicy.approverStrategy,
        namedApproverAccountId: topPolicy.namedApproverAccountId,
        payloadPreview,
        explanation: `Auto-allowed by policy "${topPolicy.name}" (risk score ${scoreResult.score}/100).`,
      };
    }
  }

  // 2. Section 5.3 Built-in Action Defaults when no custom policy matched:
  // - Active freeze window blocks risky production merges/pipelines by default
  if (
    hasActiveFreeze &&
    (params.actionType === 'bitbucket.trigger_pipeline' ||
      (params.actionType === 'bitbucket.merge_pr' && scoreResult.isProtectedBranch))
  ) {
    const win = activeFreezeWindows[0]!;
    return {
      decisionStatus: 'denied',
      riskScore: scoreResult.score,
      riskBand: 'blocked',
      signals: scoreResult.signals,
      requiredApproverStrategy: 'owner',
      payloadPreview,
      explanation: `Denied due to active change freeze window: "${win.reason}" (${win.scope}).`,
    };
  }

  // - jsm.resolve_incident always requires approval
  if (params.actionType === 'jsm.resolve_incident') {
    const band = scoreResult.band === 'low' ? 'medium' : scoreResult.band;
    return {
      decisionStatus: 'pending',
      riskScore: scoreResult.score,
      riskBand: band,
      signals: scoreResult.signals,
      requiredApproverStrategy: 'owner',
      payloadPreview,
      explanation: `Resolving an incident always requires human approval (risk score ${scoreResult.score}/100).`,
    };
  }

  // - bitbucket.merge_pr requires approval if target is a protected branch
  if (params.actionType === 'bitbucket.merge_pr' && scoreResult.isProtectedBranch) {
    const band = scoreResult.band === 'low' ? 'medium' : scoreResult.band;
    return {
      decisionStatus: 'pending',
      riskScore: scoreResult.score,
      riskBand: band,
      signals: scoreResult.signals,
      requiredApproverStrategy: defaultStrategyForBand(band),
      payloadPreview,
      explanation: `Merging into a protected branch requires human approval (risk score ${scoreResult.score}/100, ${band.toUpperCase()}).`,
    };
  }

  // - bitbucket.trigger_pipeline requires approval for production environments
  if (
    params.actionType === 'bitbucket.trigger_pipeline' &&
    scoreResult.isProductionEnvironment
  ) {
    const band = scoreResult.band === 'low' ? 'medium' : scoreResult.band;
    return {
      decisionStatus: 'pending',
      riskScore: scoreResult.score,
      riskBand: band,
      signals: scoreResult.signals,
      requiredApproverStrategy: defaultStrategyForBand(band),
      payloadPreview,
      explanation: `Triggering a production pipeline requires human approval (risk score ${scoreResult.score}/100, ${band.toUpperCase()}).`,
    };
  }

  // - jira.transition to Done / Closed / Resolved always needs approval (Section 5.3)
  if (isCompletionTransition(params.actionType, params.payload)) {
    const band = scoreResult.band === 'low' ? 'medium' : scoreResult.band;
    return {
      decisionStatus: 'pending',
      riskScore: scoreResult.score,
      riskBand: band,
      signals: scoreResult.signals,
      requiredApproverStrategy: defaultStrategyForBand(band),
      payloadPreview,
      explanation: `Transitioning work item to '${String(
        params.payload.targetStatus
      )}' requires human approval (risk score ${scoreResult.score}/100).`,
    };
  }

  // - jira.comment & jira.assign default to auto-allow when low risk (Section 5.3)
  if (
    (params.actionType === 'jira.comment' || params.actionType === 'jira.assign') &&
    scoreResult.score < 30
  ) {
    return {
      decisionStatus: 'auto_allowed',
      riskScore: scoreResult.score,
      riskBand: 'low',
      signals: scoreResult.signals,
      requiredApproverStrategy: 'project_lead',
      payloadPreview,
      explanation: `Low-risk ${params.actionType} auto-allowed (risk score ${scoreResult.score}/100).`,
    };
  }

  // 3. Score-band fallback (0-29 auto_allowed, 30-69 medium pending, 70-100 high pending)
  if (scoreResult.band === 'low') {
    return {
      decisionStatus: 'auto_allowed',
      riskScore: scoreResult.score,
      riskBand: 'low',
      signals: scoreResult.signals,
      requiredApproverStrategy: 'project_lead',
      payloadPreview,
      explanation: `Low risk score (${scoreResult.score}/100 <= 29); auto-allowed.`,
    };
  }

  const strategy = defaultStrategyForBand(scoreResult.band);
  return {
    decisionStatus: 'pending',
    riskScore: scoreResult.score,
    riskBand: scoreResult.band,
    signals: scoreResult.signals,
    requiredApproverStrategy: strategy,
    payloadPreview,
    explanation: `Risk score ${scoreResult.score}/100 (${scoreResult.band.toUpperCase()}) requires ${
      strategy === 'owner' ? 'service owner or project lead' : '1 human approver'
    } clearance.`,
  };
}
