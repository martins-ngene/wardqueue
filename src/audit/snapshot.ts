import { createHash } from 'node:crypto';
import { KvAdapter } from '../storage';
import {
  ActionType,
  AgentRequestDTO,
  RequestPayloadSnapshotDTO,
  WardqueueError,
} from '../types';

/**
 * Deterministic recursive key-sorted JSON serializer so identical action payloads
 * always produce the exact same SHA-256 digest regardless of key insertion order.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    const entries = sortedKeys.map(
      (k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`
    );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(String(value));
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function computePayloadSnapshotHash(params: {
  actionType: ActionType;
  targetRef: string;
  payload: Record<string, unknown>;
}): { canonicalPayloadJson: string; payloadHash: string } {
  const canonicalEnvelope = canonicalizeJson({
    actionType: params.actionType,
    targetRef: params.targetRef,
    payload: params.payload,
  });
  return {
    canonicalPayloadJson: canonicalEnvelope,
    payloadHash: sha256Hex(canonicalEnvelope),
  };
}

const SNAPSHOT_KEY = (requestId: string) => `wq:snapshot:${requestId}`;

/**
 * Insert-only Request Payload Snapshot Service.
 * Guarantees that the action executed after human approval matches byte-for-byte
 * what was originally submitted and scored.
 */
export class SnapshotService {
  constructor(private readonly kv: KvAdapter) {}

  async insertSnapshot(params: {
    requestId: string;
    actionType: ActionType;
    targetRef: string;
    payload: Record<string, unknown>;
    createdBySponsorAccountId: string;
    createdAt: string;
  }): Promise<RequestPayloadSnapshotDTO> {
    const { canonicalPayloadJson, payloadHash } = computePayloadSnapshotHash({
      actionType: params.actionType,
      targetRef: params.targetRef,
      payload: params.payload,
    });

    const snapshot: RequestPayloadSnapshotDTO = {
      snapshotId: `snap-${params.requestId}`,
      requestId: params.requestId,
      actionType: params.actionType,
      targetRef: params.targetRef,
      canonicalPayloadJson,
      payloadHash,
      createdAt: params.createdAt,
      createdBySponsorAccountId: params.createdBySponsorAccountId,
    };

    const inserted = await this.kv.insertIfAbsent(
      SNAPSHOT_KEY(params.requestId),
      snapshot
    );
    if (!inserted) {
      const existing = await this.getSnapshot(params.requestId);
      if (existing && existing.payloadHash === payloadHash) {
        return existing;
      }
      throw new WardqueueError({
        code: 'PERMISSION_DENIED',
        message: `Snapshot for request '${params.requestId}' already exists and is insert-only.`,
      });
    }

    return snapshot;
  }

  async getSnapshot(
    requestId: string
  ): Promise<RequestPayloadSnapshotDTO | undefined> {
    return this.kv.get<RequestPayloadSnapshotDTO>(SNAPSHOT_KEY(requestId));
  }

  async verifyRequestMatchesSnapshot(request: AgentRequestDTO): Promise<void> {
    const stored = await this.getSnapshot(request.id);
    if (!stored) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Missing immutable payload snapshot for request '${request.id}'. Execution refused.`,
      });
    }

    const recomputed = computePayloadSnapshotHash({
      actionType: request.actionType,
      targetRef: request.targetRef,
      payload: request.payload,
    });

    if (
      recomputed.payloadHash !== stored.payloadHash ||
      (request.payloadHash && request.payloadHash !== stored.payloadHash)
    ) {
      throw new WardqueueError({
        code: 'EXECUTION_FAILED',
        message: `Payload integrity mismatch for '${request.id}': request payload no longer matches approved snapshot.`,
      });
    }
  }
}
