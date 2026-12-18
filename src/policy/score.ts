import {
  ActionType,
  AgentProfileDTO,
  FreezeWindowDTO,
  RiskBand,
  RiskSignalDTO,
} from '../types';

export interface IncidentContextItem {
  key: string;
  summary: string;
  priority: string; // e.g. "P1", "P2", "Highest", "High"
  status: string;
  url?: string;
}

export interface IssueContextInfo {
  key: string;
  summary?: string;
  priority?: string;
  status?: string;
  projectKey: string;
  projectLeadAccountId?: string;
  componentLeadAccountId?: string;
  url?: string;
}

export interface PullRequestContextInfo {
  workspace: string;
  repoSlug: string;
  prId: number;
  title?: string;
  sourceBranch?: string;
  targetBranch?: string;
  isProtectedBranch?: boolean;
  linesChanged?: number;
  authorAccountId?: string;
  url?: string;
}

export interface TeamOwnershipContextInfo {
  known: boolean;
  teamId?: string;
  teamName?: string;
  ownerAccountId?: string;
  memberAccountIds?: string[];
  isSponsorMember?: boolean;
  evidenceUrl?: string;
}

export interface ScoringContext {
  issue?: IssueContextInfo;
  openIncidents: IncidentContextItem[];
  activeFreezeWindows: FreezeWindowDTO[];
  pullRequest?: PullRequestContextInfo;
  teamOwnership?: TeamOwnershipContextInfo;
  agentProfile?: AgentProfileDTO;
}

export interface ScoreRequestSubject {
  actionType: ActionType;
  targetRef: string;
  payload: Record<string, unknown>;
}

export interface RiskScoreResult {
  score: number;
  band: Exclude<RiskBand, 'blocked'>;
  signals: RiskSignalDTO[];
  isProtectedBranch: boolean;
  isProductionEnvironment: boolean;
}

const PROTECTED_BRANCH_PATTERNS = [
  /^main$/i,
  /^master$/i,
  /^prod(?:uction)?$/i,
  /^release(?:\/.*|-.*)?$/i,
  /^hotfix(?:\/.*|-.*)?$/i,
];

export function isBranchNameProtected(branchName?: string): boolean {
  if (!branchName) return false;
  const trimmed = branchName.trim();
  return PROTECTED_BRANCH_PATTERNS.some((rx) => rx.test(trimmed));
}

export function detectProtectedBranch(
  context: ScoringContext,
  subject: ScoreRequestSubject
): { protected: boolean; branchName?: string; evidenceUrl?: string } {
  if (context.pullRequest?.isProtectedBranch) {
    return {
      protected: true,
      branchName: context.pullRequest.targetBranch ?? 'protected',
      evidenceUrl: context.pullRequest.url,
    };
  }

  const candidateBranch =
    context.pullRequest?.targetBranch ??
    (typeof subject.payload.targetBranch === 'string'
      ? subject.payload.targetBranch
      : typeof subject.payload.refName === 'string'
        ? subject.payload.refName
        : typeof subject.payload.branch === 'string'
          ? subject.payload.branch
          : undefined);

  if (isBranchNameProtected(candidateBranch)) {
    return {
      protected: true,
      branchName: candidateBranch,
      evidenceUrl: context.pullRequest?.url,
    };
  }

  return { protected: false, branchName: candidateBranch };
}

export function detectProductionEnvironment(
  subject: ScoreRequestSubject,
  isProtectedBranch: boolean
): boolean {
  const env =
    typeof subject.payload.environment === 'string'
      ? subject.payload.environment.trim().toLowerCase()
      : typeof subject.payload.deploymentEnvironment === 'string'
        ? subject.payload.deploymentEnvironment.trim().toLowerCase()
        : '';

  if (env === 'prod' || env === 'production' || env === 'live') {
    return true;
  }
  if (
    subject.actionType === 'bitbucket.trigger_pipeline' &&
    isProtectedBranch &&
    env === ''
  ) {
    return true;
  }
  return false;
}

function isHighPriorityName(priority?: string): boolean {
  if (!priority) return false;
  const norm = priority.trim().toLowerCase();
  return (
    norm === 'highest' ||
    norm === 'high' ||
    norm === 'p1' ||
    norm === 'p2' ||
    norm === 'critical' ||
    norm === 'blocker' ||
    norm === 'sev-1' ||
    norm === 'sev-2'
  );
}

function isIrreversibleAction(subject: ScoreRequestSubject): {
  irreversible: boolean;
  reason?: string;
} {
  if (subject.actionType === 'jsm.resolve_incident') {
    return {
      irreversible: true,
      reason: 'jsm.resolve_incident closes active incident workflow',
    };
  }
  if (
    subject.payload.irreversible === true ||
    subject.payload.forcePush === true ||
    subject.payload.force === true ||
    subject.payload.delete === true
  ) {
    return {
      irreversible: true,
      reason: `${subject.actionType} flagged with destructive/force parameter`,
    };
  }
  return { irreversible: false };
}

function isLowRiskAction(subject: ScoreRequestSubject): {
  lowRisk: boolean;
  observed?: string;
} {
  if (subject.actionType === 'jira.comment') {
    return { lowRisk: true, observed: 'jira.comment (add comment)' };
  }
  if (subject.actionType === 'jira.assign') {
    return { lowRisk: true, observed: 'jira.assign (update assignee)' };
  }
  if (subject.actionType === 'jira.update_fields') {
    const fields =
      typeof subject.payload.fields === 'object' && subject.payload.fields !== null
        ? Object.keys(subject.payload.fields as Record<string, unknown>)
        : [];
    const safeFieldSet = new Set(['labels', 'issuelinks']);
    if (fields.length > 0 && fields.every((f) => safeFieldSet.has(f))) {
      return {
        lowRisk: true,
        observed: `jira.update_fields (${fields.join(', ')} only)`,
      };
    }
  }
  return { lowRisk: false };
}

function computeLargeChangeContribution(
  context: ScoringContext,
  subject: ScoreRequestSubject
): { contribution: number; observedValue: string; evidenceUrl?: string } | null {
  const linesChangedRaw =
    context.pullRequest?.linesChanged ??
    (typeof subject.payload.linesChanged === 'number'
      ? subject.payload.linesChanged
      : typeof subject.payload.diffSize === 'number'
        ? subject.payload.diffSize
        : undefined);

  if (typeof linesChangedRaw === 'number' && linesChangedRaw >= 100) {
    // Smooth deterministic scale from +5 (100 lines) up to +15 (>= 1100 lines)
    const contribution = Math.min(
      15,
      5 + Math.floor((linesChangedRaw - 100) / 100)
    );
    return {
      contribution,
      observedValue: `${linesChangedRaw}-line diff`,
      evidenceUrl: context.pullRequest?.url,
    };
  }

  if (subject.actionType === 'jira.update_fields') {
    const fields =
      typeof subject.payload.fields === 'object' && subject.payload.fields !== null
        ? Object.keys(subject.payload.fields as Record<string, unknown>)
        : [];
    if (fields.length >= 4) {
      const contribution = Math.min(15, 5 + (fields.length - 4) * 2);
      return {
        contribution,
        observedValue: `${fields.length} Jira fields modified`,
        evidenceUrl: context.issue?.url,
      };
    }
  }

  return null;
}

export function scoreToRiskBand(
  score: number
): Exclude<RiskBand, 'blocked'> {
  if (score <= 29) return 'low';
  if (score <= 69) return 'medium';
  return 'high';
}

/**
 * Pure deterministic Risk Scorer (Lane B, docs/risk-model.md Section 5.2).
 * Sum of weighted signals clamped to [0, 100].
 */
export function scoreRequest(
  context: ScoringContext,
  subject: ScoreRequestSubject
): RiskScoreResult {
  const signals: RiskSignalDTO[] = [];

  // 1. Target is a protected branch (+25)
  const branchInfo = detectProtectedBranch(context, subject);
  if (branchInfo.protected) {
    signals.push({
      signal: 'protected_branch',
      weight: 25,
      observedValue: `Target branch '${branchInfo.branchName ?? 'main'}' is protected`,
      contribution: 25,
      ...(branchInfo.evidenceUrl ? { evidenceUrl: branchInfo.evidenceUrl } : {}),
    });
  }

  // 2. Active P1/P2 incident on the same service or team (+30)
  const severeIncidents = context.openIncidents.filter((inc) =>
    isHighPriorityName(inc.priority)
  );
  if (severeIncidents.length > 0) {
    const primary = severeIncidents[0]!;
    signals.push({
      signal: 'active_incident',
      weight: 30,
      observedValue: `${primary.key} open (${primary.priority})${
        severeIncidents.length > 1 ? ` +${severeIncidents.length - 1} more` : ''
      }`,
      contribution: 30,
      ...(primary.url ? { evidenceUrl: primary.url } : {}),
    });
  }

  // 3. Inside a freeze window (+40)
  if (context.activeFreezeWindows.length > 0) {
    const win = context.activeFreezeWindows[0]!;
    signals.push({
      signal: 'freeze_window',
      weight: 40,
      observedValue: `${win.reason} (${win.scope})`,
      contribution: 40,
    });
  }

  // 4. Work item priority Highest/High (+10)
  if (isHighPriorityName(context.issue?.priority)) {
    signals.push({
      signal: 'high_priority_issue',
      weight: 10,
      observedValue: `${context.issue!.key} priority is ${context.issue!.priority}`,
      contribution: 10,
      ...(context.issue?.url ? { evidenceUrl: context.issue.url } : {}),
    });
  }

  // 5. Action is irreversible (+20)
  const irrev = isIrreversibleAction(subject);
  if (irrev.irreversible) {
    signals.push({
      signal: 'irreversible_action',
      weight: 20,
      observedValue: irrev.reason ?? subject.actionType,
      contribution: 20,
      ...(context.issue?.url ? { evidenceUrl: context.issue.url } : {}),
    });
  }

  // 6. Agent approval rate below 80% over last 20 requests, or unverified new agent (+10)
  if (context.agentProfile) {
    if (context.agentProfile.approvalRate < 0.8) {
      const pct = Math.round(context.agentProfile.approvalRate * 100);
      signals.push({
        signal: 'low_agent_approval_rate',
        weight: 10,
        observedValue: `Agent '${context.agentProfile.displayName}' approval rate is ${pct}% (< 80%)`,
        contribution: 10,
      });
    } else if (context.agentProfile.totalRequests === 0) {
      signals.push({
        signal: 'low_agent_approval_rate',
        weight: 10,
        observedValue: `New agent '${context.agentProfile.displayName}' with no prior history`,
        contribution: 10,
      });
    }
  }

  // 7. Requester is not on the owning team (+10)
  if (
    context.teamOwnership?.known === true &&
    context.teamOwnership.isSponsorMember === false
  ) {
    signals.push({
      signal: 'outside_owning_team',
      weight: 10,
      observedValue: `Sponsor is outside owning team '${
        context.teamOwnership.teamName ?? 'service-owners'
      }'`,
      contribution: 10,
      ...(context.teamOwnership.evidenceUrl
        ? { evidenceUrl: context.teamOwnership.evidenceUrl }
        : {}),
    });
  }

  // 8. Large change (+5 to +15)
  const largeChange = computeLargeChangeContribution(context, subject);
  if (largeChange) {
    signals.push({
      signal: 'large_change',
      weight: 15,
      observedValue: largeChange.observedValue,
      contribution: largeChange.contribution,
      ...(largeChange.evidenceUrl ? { evidenceUrl: largeChange.evidenceUrl } : {}),
    });
  }

  // 9. Low-risk action type (-20)
  const lowRisk = isLowRiskAction(subject);
  if (lowRisk.lowRisk) {
    signals.push({
      signal: 'low_risk_action',
      weight: -20,
      observedValue: lowRisk.observed ?? subject.actionType,
      contribution: -20,
    });
  }

  const rawScore = signals.reduce((sum, sig) => sum + sig.contribution, 0);
  const clampedScore = Math.max(0, Math.min(100, rawScore));
  const isProdEnv = detectProductionEnvironment(subject, branchInfo.protected);

  return {
    score: clampedScore,
    band: scoreToRiskBand(clampedScore),
    signals,
    isProtectedBranch: branchInfo.protected,
    isProductionEnvironment: isProdEnv,
  };
}
