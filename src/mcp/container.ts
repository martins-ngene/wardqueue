import { getAppContext } from '@forge/api';
import { AuditService, SnapshotService } from '../audit';
import { ContextCollector } from '../context';
import { ExecutionEngine } from '../execution';
import { WardqueueStore } from '../storage';
import { WardqueueError } from '../types';

export interface ForgeInvocationContext {
  accountId?: string;
  principal?: { accountId?: string };
  installContext?: string;
  appId?: string;
  environmentId?: string;
  moduleKey?: string;
}

export interface WardqueueServices {
  store: WardqueueStore;
  audit: AuditService;
  snapshots: SnapshotService;
  contextCollector: ContextCollector;
  execution: ExecutionEngine;
  clock?: () => string;
}

export function createDefaultServices(
  overrides: Partial<WardqueueServices> = {}
): WardqueueServices {
  const store = overrides.store ?? new WardqueueStore();
  const audit = overrides.audit ?? new AuditService(store.kv);
  const snapshots = overrides.snapshots ?? new SnapshotService(store.kv);
  const contextCollector =
    overrides.contextCollector ?? new ContextCollector(store);
  const execution =
    overrides.execution ?? new ExecutionEngine(store, audit, snapshots);

  return {
    store,
    audit,
    snapshots,
    contextCollector,
    execution,
    clock: overrides.clock,
  };
}

export function extractCallerAccountId(
  forgeContext?: ForgeInvocationContext
): string {
  const accountId =
    forgeContext?.accountId ?? forgeContext?.principal?.accountId;
  if (!accountId || typeof accountId !== 'string' || accountId.trim() === '') {
    throw new WardqueueError({
      code: 'PERMISSION_DENIED',
      message: 'Authenticated Atlassian user context is required.',
    });
  }
  return accountId.trim();
}

/** App ID of the running Forge app, or undefined outside the Forge runtime (e.g. tests). */
function readRuntimeAppId(): string | undefined {
  try {
    return getAppContext().appAri.appId;
  } catch {
    return undefined;
  }
}

export function extractAppIdFromContext(
  forgeContext?: ForgeInvocationContext
): string {
  const raw = forgeContext?.appId ??
    readRuntimeAppId() ??
    process.env.FORGE_APP_ID ??
    '';
  const ariMatch = /app\/([0-9a-fA-F-]{8,64})$/.exec(raw);
  if (ariMatch?.[1]) {
    return ariMatch[1];
  }
  if (raw.trim().length > 0) {
    return raw.trim();
  }
  return '<your-forge-app-id>';
}
