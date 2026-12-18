import {
  ActionType,
  AgentClientType,
  AgentProfileDTO,
  AgentRequestDTO,
  extractProjectKey,
  FreezeWindowDTO,
  PolicyDTO,
  RequestStatus,
  RiskBand,
  WardqueueError,
} from '../types';
import { ForgeKvsAdapter, KvAdapter } from './kvAdapter';
import {
  assertValidStatusTransition,
  validateHumanDecision,
} from './statusMachine';

const KEYS = {
  requestCounter: 'wq:meta:req-seq',
  requestIndex: 'wq:index:requests',
  request: (id: string) => `wq:req:${id}`,
  idempotency: (sponsorAccountId: string, idempotencyKey: string) =>
    `wq:idem:${sponsorAccountId}:${idempotencyKey}`,
  agentIndex: 'wq:index:agents',
  agent: (agentId: string) => `wq:agent:${agentId}`,
  agentHistory: (agentId: string) => `wq:agent-hist:${agentId}`,
  policyIndex: 'wq:index:policies',
  policy: (id: string) => `wq:policy:${id}`,
  freezeIndex: 'wq:index:freezes',
  freeze: (id: string) => `wq:freeze:${id}`,
  settings: 'wq:settings:global',
} as const;

export interface GlobalSettings {
  requestTtlHours: number;
  lastPingAt?: string;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  requestTtlHours: 4,
};

type AgentOutcomeSample = 'approved' | 'denied';

export class WardqueueStore {
  public readonly kv: KvAdapter;

  constructor(kv?: KvAdapter) {
    this.kv = kv ?? new ForgeKvsAdapter();
  }

  // =========================================================================
  // Settings
  // =========================================================================

  async getSettings(): Promise<GlobalSettings> {
    const stored = await this.kv.get<GlobalSettings>(KEYS.settings);
    return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  }

  async recordMcpPing(atIso: string): Promise<void> {
    const current = await this.getSettings();
    await this.kv.set(KEYS.settings, { ...current, lastPingAt: atIso });
  }

  // =========================================================================
  // Sequential WQ-<n> ID allocation
  // =========================================================================

  async allocateRequestId(): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const current = await this.kv.getVersioned<number>(KEYS.requestCounter);
      const nextNum = (current?.value ?? 0) + 1;
      const expectedVersion = current?.version ?? 0;
      const ok = await this.kv.compareAndSet(
        KEYS.requestCounter,
        expectedVersion,
        nextNum
      );
      if (ok) {
        return `WQ-${nextNum}`;
      }
    }
    throw new WardqueueError({
      code: 'INTERNAL_ERROR',
      message: 'Unable to allocate unique request ID due to contention.',
    });
  }

  // =========================================================================
  // Agent Profiles & Rolling 20-Request Trust Score (F15, F18)
  // =========================================================================

  async getAgent(agentId: string): Promise<AgentProfileDTO | undefined> {
    return this.kv.get<AgentProfileDTO>(KEYS.agent(agentId));
  }

  async listAgents(): Promise<AgentProfileDTO[]> {
    const ids = (await this.kv.get<string[]>(KEYS.agentIndex)) ?? [];
    const profiles: AgentProfileDTO[] = [];
    for (const id of ids) {
      const profile = await this.getAgent(id);
      if (profile) {
        profiles.push(profile);
      }
    }
    return profiles.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  async upsertAgentOnRequest(params: {
    agentId: string;
    displayName: string;
    client: AgentClientType;
    sponsorAccountId: string;
    nowIso: string;
    incrementRequests: boolean;
  }): Promise<AgentProfileDTO> {
    const existing = await this.getAgent(params.agentId);
    if (existing?.revoked) {
      throw new WardqueueError({
        code: 'AGENT_REVOKED',
        message: `Agent '${params.agentId}' has been revoked by an administrator and cannot submit requests.`,
      });
    }

    const updated: AgentProfileDTO = existing
      ? {
          ...existing,
          displayName: params.displayName || existing.displayName,
          client: params.client || existing.client,
          totalRequests: params.incrementRequests
            ? existing.totalRequests + 1
            : existing.totalRequests,
          lastSeenAt: params.nowIso,
        }
      : {
          agentId: params.agentId,
          displayName: params.displayName,
          client: params.client,
          sponsorAccountId: params.sponsorAccountId,
          totalRequests: params.incrementRequests ? 1 : 0,
          approvalRate: 1.0,
          revoked: false,
          lastSeenAt: params.nowIso,
        };

    await this.kv.set(KEYS.agent(params.agentId), updated);
    await this.addToIndex(KEYS.agentIndex, params.agentId);
    return updated;
  }

  async seedAgentProfile(profile: AgentProfileDTO): Promise<AgentProfileDTO> {
    await this.kv.set(KEYS.agent(profile.agentId), profile);
    await this.addToIndex(KEYS.agentIndex, profile.agentId);
    return profile;
  }

  async recordAgentDecisionOutcome(
    agentId: string,
    outcome: AgentOutcomeSample
  ): Promise<AgentProfileDTO | undefined> {
    const profile = await this.getAgent(agentId);
    if (!profile) return undefined;

    const historyKey = KEYS.agentHistory(agentId);
    const history = (await this.kv.get<AgentOutcomeSample[]>(historyKey)) ?? [];
    const nextHistory = [...history, outcome].slice(-20);
    await this.kv.set(historyKey, nextHistory);

    const approvedCount = nextHistory.filter((x) => x === 'approved').length;
    const approvalRate =
      nextHistory.length === 0
        ? 1.0
        : Number((approvedCount / nextHistory.length).toFixed(4));

    const updated: AgentProfileDTO = {
      ...profile,
      approvalRate,
    };
    await this.kv.set(KEYS.agent(agentId), updated);
    return updated;
  }

  async setAgentRevoked(
    agentId: string,
    revoked: boolean
  ): Promise<AgentProfileDTO> {
    const existing = await this.getAgent(agentId);
    if (!existing) {
      throw new WardqueueError({
        code: 'NOT_FOUND',
        field: 'agentId',
        message: `Agent '${agentId}' was not found.`,
      });
    }
    const updated: AgentProfileDTO = {
      ...existing,
      revoked,
    };
    await this.kv.set(KEYS.agent(agentId), updated);
    return updated;
  }

  // =========================================================================
  // Agent Requests (Idempotent Create + Optimistic CAS Status Machine)
  // =========================================================================

  async findRequestByIdempotency(
    sponsorAccountId: string,
    idempotencyKey: string
  ): Promise<AgentRequestDTO | undefined> {
    const reqId = await this.kv.get<string>(
      KEYS.idempotency(sponsorAccountId, idempotencyKey)
    );
    if (!reqId) return undefined;
    return this.getRequest(reqId);
  }

  async getRequest(requestId: string): Promise<AgentRequestDTO | undefined> {
    return this.kv.get<AgentRequestDTO>(KEYS.request(requestId));
  }

  async requireRequest(requestId: string): Promise<AgentRequestDTO> {
    const req = await this.getRequest(requestId);
    if (!req) {
      throw new WardqueueError({
        code: 'NOT_FOUND',
        field: 'requestId',
        message: `Request '${requestId}' was not found.`,
      });
    }
    return req;
  }

  async createRequest(request: AgentRequestDTO): Promise<{
    request: AgentRequestDTO;
    createdNew: boolean;
  }> {
    const idemKey = KEYS.idempotency(
      request.sponsorAccountId,
      request.idempotencyKey
    );
    const reserved = await this.kv.insertIfAbsent(idemKey, request.id);
    if (!reserved) {
      const existing = await this.findRequestByIdempotency(
        request.sponsorAccountId,
        request.idempotencyKey
      );
      if (existing) {
        return { request: existing, createdNew: false };
      }
    }

    await this.kv.set(KEYS.request(request.id), request);
    await this.addToIndex(KEYS.requestIndex, request.id);
    return { request, createdNew: true };
  }

  async decidePendingRequest(params: {
    requestId: string;
    actorAccountId: string;
    decision: 'approve' | 'deny';
    note?: string;
    nowIso: string;
  }): Promise<AgentRequestDTO> {
    const key = KEYS.request(params.requestId);
    const versioned = await this.kv.getVersioned<AgentRequestDTO>(key);
    if (!versioned) {
      throw new WardqueueError({
        code: 'NOT_FOUND',
        field: 'requestId',
        message: `Request '${params.requestId}' was not found.`,
      });
    }

    const current = versioned.value;
    const validation = validateHumanDecision({
      request: current,
      actorAccountId: params.actorAccountId,
      decision: params.decision,
      nowIso: params.nowIso,
    });

    if (!validation.canDecide) {
      if (validation.errorCode === 'REQUEST_EXPIRED' && current.status === 'pending') {
        await this.kv.compareAndSet<AgentRequestDTO>(key, versioned.version, {
          ...current,
          status: 'expired',
        });
      }
      throw new WardqueueError({
        code: validation.errorCode ?? 'ALREADY_DECIDED',
        message: validation.reason ?? 'Request cannot be decided.',
      });
    }

    const nextStatus: RequestStatus =
      params.decision === 'approve' ? 'approved' : 'denied';
    assertValidStatusTransition(current, nextStatus);

    const updated: AgentRequestDTO = {
      ...current,
      status: nextStatus,
      decidedByAccountId: params.actorAccountId,
      ...(params.note ? { decisionNote: params.note } : {}),
      decidedAt: params.nowIso,
    };

    const casOk = await this.kv.compareAndSet(key, versioned.version, updated);
    if (!casOk) {
      throw new WardqueueError({
        code: 'ALREADY_DECIDED',
        message: `Request '${params.requestId}' was decided concurrently by another approver.`,
      });
    }

    await this.recordAgentDecisionOutcome(
      updated.agentId,
      params.decision === 'approve' ? 'approved' : 'denied'
    );

    return updated;
  }

  async expirePendingRequest(
    requestId: string
  ): Promise<AgentRequestDTO | undefined> {
    const key = KEYS.request(requestId);
    const versioned = await this.kv.getVersioned<AgentRequestDTO>(key);
    if (!versioned || versioned.value.status !== 'pending') {
      return undefined;
    }

    const updated: AgentRequestDTO = {
      ...versioned.value,
      status: 'expired',
    };

    const casOk = await this.kv.compareAndSet(key, versioned.version, updated);
    return casOk ? updated : undefined;
  }

  async recordExecutionOutcome(params: {
    requestId: string;
    succeeded: boolean;
    result: Record<string, unknown>;
    nowIso: string;
    isRetry?: boolean;
  }): Promise<AgentRequestDTO> {
    const key = KEYS.request(params.requestId);
    for (let attempt = 0; attempt < 5; attempt++) {
      const versioned = await this.kv.getVersioned<AgentRequestDTO>(key);
      if (!versioned) {
        throw new WardqueueError({
          code: 'NOT_FOUND',
          field: 'requestId',
          message: `Request '${params.requestId}' was not found.`,
        });
      }

      const current = versioned.value;
      const nextStatus: RequestStatus = params.succeeded ? 'executed' : 'failed';
      assertValidStatusTransition(current, nextStatus);

      const nextRetryCount = params.isRetry
        ? (current.retryCount ?? 0) + 1
        : current.retryCount ?? 0;

      const updated: AgentRequestDTO = {
        ...current,
        status: nextStatus,
        ...(params.succeeded ? { executedAt: params.nowIso } : {}),
        executionResult: params.result,
        retryCount: nextRetryCount,
      };

      const casOk = await this.kv.compareAndSet(key, versioned.version, updated);
      if (casOk) {
        return updated;
      }
    }

    throw new WardqueueError({
      code: 'INTERNAL_ERROR',
      message: `Concurrent state modification while recording execution outcome for '${params.requestId}'.`,
    });
  }

  async listAllRequests(): Promise<AgentRequestDTO[]> {
    const ids = (await this.kv.get<string[]>(KEYS.requestIndex)) ?? [];
    const results: AgentRequestDTO[] = [];
    for (const id of ids) {
      const item = await this.getRequest(id);
      if (item) {
        results.push(item);
      }
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async queryRequests(filter: {
    tab?: 'mine' | 'pending' | 'all' | 'history';
    currentUserAccountId?: string;
    sponsorAccountId?: string;
    status?: RequestStatus;
    projectKey?: string;
    issueKey?: string;
    actionType?: ActionType;
    riskBand?: RiskBand;
    agentId?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    items: AgentRequestDTO[];
    nextCursor: string | null;
    counts: { mine: number; pending: number };
  }> {
    const all = await this.listAllRequests();

    const pendingCount = all.filter((r) => r.status === 'pending').length;
    const mineCount = filter.currentUserAccountId
      ? all.filter(
          (r) =>
            r.status === 'pending' &&
            (!r.approverAccountId ||
              r.approverAccountId === filter.currentUserAccountId) &&
            !(
              (r.riskBand === 'high' || r.riskScore >= 70) &&
              r.sponsorAccountId === filter.currentUserAccountId
            )
        ).length
      : 0;

    let filtered = all;

    if (filter.sponsorAccountId) {
      filtered = filtered.filter(
        (r) => r.sponsorAccountId === filter.sponsorAccountId
      );
    }

    if (filter.tab === 'pending') {
      filtered = filtered.filter((r) => r.status === 'pending');
    } else if (filter.tab === 'mine') {
      filtered = filtered.filter(
        (r) =>
          r.status === 'pending' &&
          (!r.approverAccountId ||
            r.approverAccountId === filter.currentUserAccountId) &&
          !(
            (r.riskBand === 'high' || r.riskScore >= 70) &&
            r.sponsorAccountId === filter.currentUserAccountId
          )
      );
    } else if (filter.tab === 'history') {
      filtered = filtered.filter((r) => r.status !== 'pending');
    }

    if (filter.status) {
      filtered = filtered.filter((r) => r.status === filter.status);
    }
    if (filter.issueKey) {
      filtered = filtered.filter(
        (r) =>
          r.relatedIssueKey === filter.issueKey || r.targetRef === filter.issueKey
      );
    }
    if (filter.projectKey) {
      filtered = filtered.filter(
        (r) => extractProjectKey(r.targetRef, r.relatedIssueKey) === filter.projectKey
      );
    }
    if (filter.actionType) {
      filtered = filtered.filter((r) => r.actionType === filter.actionType);
    }
    if (filter.riskBand) {
      filtered = filtered.filter((r) => r.riskBand === filter.riskBand);
    }
    if (filter.agentId) {
      filtered = filtered.filter((r) => r.agentId === filter.agentId);
    }

    const offset = filter.cursor ? Math.max(0, Number.parseInt(filter.cursor, 10) || 0) : 0;
    const limit = filter.limit ?? 25;
    const slice = filtered.slice(offset, offset + limit);
    const nextCursor =
      offset + limit < filtered.length ? String(offset + limit) : null;

    return {
      items: slice,
      nextCursor,
      counts: {
        mine: mineCount,
        pending: pendingCount,
      },
    };
  }

  // =========================================================================
  // Policies (S4)
  // =========================================================================

  async listPolicies(scope?: string): Promise<PolicyDTO[]> {
    const ids = (await this.kv.get<string[]>(KEYS.policyIndex)) ?? [];
    const policies: PolicyDTO[] = [];
    for (const id of ids) {
      const policy = await this.kv.get<PolicyDTO>(KEYS.policy(id));
      if (policy) {
        if (!scope || policy.scope === scope || policy.scope === 'global') {
          policies.push(policy);
        }
      }
    }
    return policies;
  }

  async savePolicy(policy: PolicyDTO): Promise<PolicyDTO> {
    await this.kv.set(KEYS.policy(policy.id), policy);
    await this.addToIndex(KEYS.policyIndex, policy.id);
    return policy;
  }

  async deletePolicy(policyId: string): Promise<void> {
    const existing = await this.kv.get<PolicyDTO>(KEYS.policy(policyId));
    if (!existing) {
      throw new WardqueueError({
        code: 'NOT_FOUND',
        field: 'policyId',
        message: `Policy '${policyId}' was not found.`,
      });
    }
    await this.kv.removeMutable(KEYS.policy(policyId));
    await this.removeFromIndex(KEYS.policyIndex, policyId);
  }

  async replacePoliciesForScope(
    scope: string,
    policies: PolicyDTO[]
  ): Promise<PolicyDTO[]> {
    const allIds = (await this.kv.get<string[]>(KEYS.policyIndex)) ?? [];
    for (const id of allIds) {
      const existing = await this.kv.get<PolicyDTO>(KEYS.policy(id));
      if (existing && existing.scope === scope) {
        await this.kv.removeMutable(KEYS.policy(id));
        await this.removeFromIndex(KEYS.policyIndex, id);
      }
    }
    for (const policy of policies) {
      await this.savePolicy(policy);
    }
    return policies;
  }

  // =========================================================================
  // Freeze Windows (S5)
  // =========================================================================

  async listFreezeWindows(scope?: string): Promise<FreezeWindowDTO[]> {
    const ids = (await this.kv.get<string[]>(KEYS.freezeIndex)) ?? [];
    const windows: FreezeWindowDTO[] = [];
    for (const id of ids) {
      const win = await this.kv.get<FreezeWindowDTO>(KEYS.freeze(id));
      if (win) {
        if (!scope || win.scope === scope || win.scope === 'global') {
          windows.push(win);
        }
      }
    }
    return windows.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async saveFreezeWindow(window: FreezeWindowDTO): Promise<FreezeWindowDTO> {
    if (Date.parse(window.endsAt) <= Date.parse(window.startsAt)) {
      throw new WardqueueError({
        code: 'VALIDATION_ERROR',
        field: 'endsAt',
        message: 'Freeze window endsAt must be strictly after startsAt.',
      });
    }
    await this.kv.set(KEYS.freeze(window.id), window);
    await this.addToIndex(KEYS.freezeIndex, window.id);
    return window;
  }

  async deleteFreezeWindow(windowId: string): Promise<void> {
    const existing = await this.kv.get<FreezeWindowDTO>(KEYS.freeze(windowId));
    if (!existing) {
      throw new WardqueueError({
        code: 'NOT_FOUND',
        field: 'windowId',
        message: `Freeze window '${windowId}' was not found.`,
      });
    }
    await this.kv.removeMutable(KEYS.freeze(windowId));
    await this.removeFromIndex(KEYS.freezeIndex, windowId);
  }

  // =========================================================================
  // Index Helpers
  // =========================================================================

  private async addToIndex(indexKey: string, id: string): Promise<void> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const current = await this.kv.getVersioned<string[]>(indexKey);
      const list = current?.value ?? [];
      if (list.includes(id)) {
        return;
      }
      const ok = await this.kv.compareAndSet(
        indexKey,
        current?.version ?? 0,
        [...list, id]
      );
      if (ok) return;
    }
  }

  private async removeFromIndex(indexKey: string, id: string): Promise<void> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const current = await this.kv.getVersioned<string[]>(indexKey);
      const list = current?.value ?? [];
      if (!list.includes(id)) {
        return;
      }
      const ok = await this.kv.compareAndSet(
        indexKey,
        current?.version ?? 0,
        list.filter((item) => item !== id)
      );
      if (ok) return;
    }
  }
}
