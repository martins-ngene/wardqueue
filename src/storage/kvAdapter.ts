import { kvs } from '@forge/kvs';
import { WardqueueError } from '../types';

export interface VersionedRecord<T> {
  version: number;
  value: T;
}

/**
 * Abstract Key-Value storage adapter supporting:
 * - Insert-only operations (`insertIfAbsent`) for immutable snapshots, audit logs, and execution ledger
 * - Optimistic compare-and-swap (`compareAndSet`) for concurrent approval safety
 * - Mutable CRUD (`get`, `set`, `remove`) ONLY for mutable collections (policies, freeze windows, request state)
 */
export interface KvAdapter {
  get<T>(key: string): Promise<T | undefined>;
  getVersioned<T>(key: string): Promise<VersionedRecord<T> | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  insertIfAbsent<T>(key: string, value: T): Promise<boolean>;
  compareAndSet<T>(
    key: string,
    expectedVersion: number,
    nextValue: T
  ): Promise<boolean>;
  removeMutable(key: string): Promise<void>;
}

const IMMUTABLE_KEY_PREFIXES = [
  'wq:audit:',
  'wq:snapshot:',
  'wq:exec-ledger:',
] as const;

function isImmutableKey(key: string): boolean {
  return IMMUTABLE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function assertMutableKey(key: string, operation: string): void {
  if (isImmutableKey(key)) {
    throw new WardqueueError({
      code: 'PERMISSION_DENIED',
      message: `Immutable key '${key}' cannot be modified via '${operation}' (insert-only invariant).`,
    });
  }
}

export class InMemoryKvAdapter implements KvAdapter {
  private readonly store = new Map<string, VersionedRecord<unknown>>();

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    return structuredClone(entry.value) as T;
  }

  async getVersioned<T>(key: string): Promise<VersionedRecord<T> | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    return {
      version: entry.version,
      value: structuredClone(entry.value) as T,
    };
  }

  async set<T>(key: string, value: T): Promise<void> {
    assertMutableKey(key, 'set');
    const existing = this.store.get(key);
    const nextVersion = existing ? existing.version + 1 : 1;
    this.store.set(key, {
      version: nextVersion,
      value: structuredClone(value),
    });
  }

  async insertIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this.store.has(key)) {
      return false;
    }
    this.store.set(key, {
      version: 1,
      value: structuredClone(value),
    });
    return true;
  }

  async compareAndSet<T>(
    key: string,
    expectedVersion: number,
    nextValue: T
  ): Promise<boolean> {
    assertMutableKey(key, 'compareAndSet');
    const existing = this.store.get(key);
    const currentVersion = existing?.version ?? 0;
    if (currentVersion !== expectedVersion) {
      return false;
    }
    this.store.set(key, {
      version: currentVersion + 1,
      value: structuredClone(nextValue),
    });
    return true;
  }

  async removeMutable(key: string): Promise<void> {
    assertMutableKey(key, 'removeMutable');
    this.store.delete(key);
  }
}

export class ForgeKvsAdapter implements KvAdapter {
  async get<T>(key: string): Promise<T | undefined> {
    const record = await this.getVersioned<T>(key);
    return record?.value;
  }

  async getVersioned<T>(key: string): Promise<VersionedRecord<T> | undefined> {
    const raw = (await kvs.get(key)) as VersionedRecord<T> | T | undefined;
    if (raw === undefined || raw === null) {
      return undefined;
    }
    if (
      typeof raw === 'object' &&
      raw !== null &&
      'version' in raw &&
      'value' in raw &&
      typeof (raw as VersionedRecord<T>).version === 'number'
    ) {
      return raw as VersionedRecord<T>;
    }
    return { version: 1, value: raw as T };
  }

  async set<T>(key: string, value: T): Promise<void> {
    assertMutableKey(key, 'set');
    const existing = await this.getVersioned<T>(key);
    const nextVersion = existing ? existing.version + 1 : 1;
    await kvs.set(key, { version: nextVersion, value });
  }

  async insertIfAbsent<T>(key: string, value: T): Promise<boolean> {
    const existing = await kvs.get(key);
    if (existing !== undefined && existing !== null) {
      return false;
    }
    await kvs.set(key, { version: 1, value });
    return true;
  }

  async compareAndSet<T>(
    key: string,
    expectedVersion: number,
    nextValue: T
  ): Promise<boolean> {
    assertMutableKey(key, 'compareAndSet');
    const existing = await this.getVersioned<T>(key);
    const currentVersion = existing?.version ?? 0;
    if (currentVersion !== expectedVersion) {
      return false;
    }
    await kvs.set(key, { version: currentVersion + 1, value: nextValue });
    return true;
  }

  async removeMutable(key: string): Promise<void> {
    assertMutableKey(key, 'removeMutable');
    await kvs.delete(key);
  }
}
