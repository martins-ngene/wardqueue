import { randomUUID } from 'node:crypto';
import { KvAdapter } from '../storage';
import {
  AuditEventDTO,
  AuditEventType,
  ListAuditEventsInput,
  ListAuditEventsOutput,
  WardqueueError,
} from '../types';
import { canonicalizeJson, sha256Hex } from './snapshot';

const AUDIT_EVENT_KEY = (eventId: string) => `wq:audit:${eventId}`;
const AUDIT_GLOBAL_INDEX = 'wq:audit-index:all';
const AUDIT_REQ_INDEX = (requestId: string) => `wq:audit-index:req:${requestId}`;
const GENESIS_HASH = '0'.repeat(64);

export function computeAuditEventHash(params: {
  id: string;
  requestId: string;
  eventType: AuditEventType;
  actor: string;
  at: string;
  details: Record<string, unknown>;
  snapshotHash?: string;
  prevEventHash: string;
}): string {
  const payload = canonicalizeJson({
    id: params.id,
    requestId: params.requestId,
    eventType: params.eventType,
    actor: params.actor,
    at: params.at,
    details: params.details,
    snapshotHash: params.snapshotHash ?? null,
    prevEventHash: params.prevEventHash,
  });
  return sha256Hex(payload);
}

/**
 * Append-only Audit Writer (Lane D).
 * Exposes ONLY insert and read methods. Zero update or delete methods exist.
 */
export class AuditService {
  constructor(private readonly kv: KvAdapter) {}

  async writeEvent(params: {
    requestId: string;
    eventType: AuditEventType;
    actor: string;
    at?: string;
    details?: Record<string, unknown>;
    snapshotHash?: string;
  }): Promise<AuditEventDTO> {
    const at = params.at ?? new Date().toISOString();
    const details = params.details ?? {};
    const id = `aud-${randomUUID()}`;

    const existingTrail = await this.getTrailForRequest(params.requestId);
    const lastEvent = existingTrail[existingTrail.length - 1];
    const prevEventHash = lastEvent?.eventHash ?? GENESIS_HASH;

    const eventHash = computeAuditEventHash({
      id,
      requestId: params.requestId,
      eventType: params.eventType,
      actor: params.actor,
      at,
      details,
      snapshotHash: params.snapshotHash,
      prevEventHash,
    });

    const event: AuditEventDTO = {
      id,
      requestId: params.requestId,
      eventType: params.eventType,
      actor: params.actor,
      at,
      details,
      ...(params.snapshotHash ? { snapshotHash: params.snapshotHash } : {}),
      prevEventHash,
      eventHash,
    };

    const inserted = await this.kv.insertIfAbsent(AUDIT_EVENT_KEY(id), event);
    if (!inserted) {
      throw new WardqueueError({
        code: 'INTERNAL_ERROR',
        message: 'Duplicate audit event ID collision.',
      });
    }

    await this.appendIdToList(AUDIT_REQ_INDEX(params.requestId), id);
    await this.appendIdToList(AUDIT_GLOBAL_INDEX, id);

    return event;
  }

  async getEvent(eventId: string): Promise<AuditEventDTO | undefined> {
    return this.kv.get<AuditEventDTO>(AUDIT_EVENT_KEY(eventId));
  }

  async getTrailForRequest(requestId: string): Promise<AuditEventDTO[]> {
    const ids = (await this.kv.get<string[]>(AUDIT_REQ_INDEX(requestId))) ?? [];
    const events: AuditEventDTO[] = [];
    for (const id of ids) {
      const evt = await this.getEvent(id);
      if (evt) {
        events.push(evt);
      }
    }
    return events;
  }

  async listAllEvents(): Promise<AuditEventDTO[]> {
    const ids = (await this.kv.get<string[]>(AUDIT_GLOBAL_INDEX)) ?? [];
    const events: AuditEventDTO[] = [];
    for (const id of ids) {
      const evt = await this.getEvent(id);
      if (evt) {
        events.push(evt);
      }
    }
    // Newest first for timeline UI
    return events.sort((a, b) => b.at.localeCompare(a.at));
  }

  async queryEvents(input: ListAuditEventsInput): Promise<ListAuditEventsOutput> {
    let events = input.requestId
      ? [...(await this.getTrailForRequest(input.requestId))].reverse()
      : await this.listAllEvents();

    if (input.actor) {
      events = events.filter((e) => e.actor === input.actor);
    }
    if (input.eventType) {
      events = events.filter((e) => e.eventType === input.eventType);
    }
    if (input.from) {
      const fromMs = Date.parse(input.from);
      if (!Number.isNaN(fromMs)) {
        events = events.filter((e) => Date.parse(e.at) >= fromMs);
      }
    }
    if (input.to) {
      const toMs = Date.parse(input.to);
      if (!Number.isNaN(toMs)) {
        events = events.filter((e) => Date.parse(e.at) <= toMs);
      }
    }

    const limit = input.limit ?? 50;
    const offset = input.cursor
      ? Math.max(0, Number.parseInt(input.cursor, 10) || 0)
      : 0;
    const slice = events.slice(offset, offset + limit);
    const nextCursor =
      offset + limit < events.length ? String(offset + limit) : null;

    return {
      items: slice,
      nextCursor,
    };
  }

  async verifyTrailIntegrity(requestId: string): Promise<{
    valid: boolean;
    eventCount: number;
    brokenEventId?: string;
  }> {
    const trail = await this.getTrailForRequest(requestId);
    let expectedPrev = GENESIS_HASH;
    for (const evt of trail) {
      if (evt.prevEventHash !== expectedPrev) {
        return { valid: false, eventCount: trail.length, brokenEventId: evt.id };
      }
      const recomputed = computeAuditEventHash({
        id: evt.id,
        requestId: evt.requestId,
        eventType: evt.eventType,
        actor: evt.actor,
        at: evt.at,
        details: evt.details,
        snapshotHash: evt.snapshotHash,
        prevEventHash: expectedPrev,
      });
      if (evt.eventHash !== recomputed) {
        return { valid: false, eventCount: trail.length, brokenEventId: evt.id };
      }
      expectedPrev = recomputed;
    }
    return { valid: true, eventCount: trail.length };
  }

  private async appendIdToList(indexKey: string, id: string): Promise<void> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const current = await this.kv.getVersioned<string[]>(indexKey);
      const list = current?.value ?? [];
      const ok = await this.kv.compareAndSet(
        indexKey,
        current?.version ?? 0,
        [...list, id]
      );
      if (ok) return;
    }
  }
}
