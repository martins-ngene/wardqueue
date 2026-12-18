import { evaluateRequest } from '../policy';
import {
  ExplainPolicyOutput,
  McpActionEnvelope,
  toMcpFailure,
  validateExplainPolicyInput,
} from '../types';
import {
  extractCallerAccountId,
  ForgeInvocationContext,
  WardqueueServices,
} from './container';

/**
 * Forge Action Handler: `explain-policy` (side-effect-free dry run via `rovo:mcp`).
 */
export async function handleExplainPolicy(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<ExplainPolicyOutput>> {
  try {
    const sponsorAccountId = extractCallerAccountId(forgeContext);
    const input = validateExplainPolicyInput(rawPayload);
    const nowIso = services.clock ? services.clock() : new Date().toISOString();

    const collected = await services.contextCollector.collect({
      actionType: input.actionType,
      targetRef: input.targetRef,
      relatedIssueKey: input.relatedIssueKey,
      sponsorAccountId,
      origin: 'user_action',
    });

    const policies = await services.store.listPolicies();
    const evaluation = evaluateRequest({
      actionType: input.actionType,
      targetRef: input.targetRef,
      relatedIssueKey: input.relatedIssueKey,
      payload: input.payload ?? {},
      context: collected,
      policies,
      nowIso,
    });

    return {
      ok: true,
      dryRun: true,
      projectedStatus: evaluation.decisionStatus,
      riskScore: evaluation.riskScore,
      riskBand: evaluation.riskBand,
      signals: evaluation.signals,
      ...(evaluation.matchedPolicy
        ? { matchedPolicyId: evaluation.matchedPolicy.id }
        : {}),
      requiredApproverStrategy: evaluation.requiredApproverStrategy,
      explanation: evaluation.explanation,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}
