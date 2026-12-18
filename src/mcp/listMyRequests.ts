import {
  ListMyRequestsOutput,
  McpActionEnvelope,
  toMcpFailure,
  validateListMyRequestsInput,
} from '../types';
import {
  extractCallerAccountId,
  ForgeInvocationContext,
  WardqueueServices,
} from './container';

/**
 * Forge Action Handler: `list-my-requests` (exposed via `rovo:mcp`).
 */
export async function handleListMyRequests(
  rawPayload: unknown,
  forgeContext: ForgeInvocationContext | undefined,
  services: WardqueueServices
): Promise<McpActionEnvelope<ListMyRequestsOutput>> {
  try {
    const sponsorAccountId = extractCallerAccountId(forgeContext);
    const input = validateListMyRequestsInput(rawPayload);

    const { items, nextCursor } = await services.store.queryRequests({
      sponsorAccountId,
      status: input.status,
      agentId: input.agentId,
      limit: input.limit,
      cursor: input.cursor,
    });

    return {
      ok: true,
      items,
      nextCursor,
    };
  } catch (err) {
    return toMcpFailure(err);
  }
}
