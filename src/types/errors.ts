import {
  ErrorCode,
  McpActionFailure,
  ResolverEnvelope,
  ResolverFailure,
  ResolverSuccess,
} from './contract';

export class WardqueueError extends Error {
  public readonly code: ErrorCode;
  public readonly field?: string;
  public readonly example?: unknown;

  constructor(options: {
    code: ErrorCode;
    message: string;
    field?: string;
    example?: unknown;
  }) {
    super(options.message);
    this.name = 'WardqueueError';
    this.code = options.code;
    this.field = options.field;
    this.example = options.example;
  }
}

export function ok<T>(data: T): ResolverSuccess<T> {
  return { ok: true, data };
}

export function fail(
  code: ErrorCode,
  message: string,
  field?: string
): ResolverFailure {
  return {
    ok: false,
    error: {
      code,
      message: sanitizeErrorMessage(message),
      ...(field ? { field } : {}),
    },
  };
}

export function toResolverFailure(err: unknown): ResolverFailure {
  if (err instanceof WardqueueError) {
    return fail(err.code, err.message, err.field);
  }
  return fail(
    'INTERNAL_ERROR',
    'An unexpected internal error occurred while processing the request.'
  );
}

export function toMcpFailure(err: unknown): McpActionFailure {
  if (err instanceof WardqueueError) {
    return {
      ok: false,
      error: {
        code: err.code,
        ...(err.field ? { field: err.field } : {}),
        problem: sanitizeErrorMessage(err.message),
        ...(err.example !== undefined ? { example: err.example } : {}),
      },
    };
  }
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      problem: 'An unexpected internal error occurred in Wardqueue.',
    },
  };
}

export async function withResolverEnvelope<T>(
  fn: () => Promise<T>
): Promise<ResolverEnvelope<T>> {
  try {
    const data = await fn();
    return ok(data);
  } catch (err) {
    return toResolverFailure(err);
  }
}

/**
 * Strips multi-line stack traces or internal file paths if ever accidentally passed in a message.
 */
export function sanitizeErrorMessage(message: string): string {
  const firstLine = message.split('\n')[0]?.trim() || 'Unknown error';
  return firstLine.replace(/\s+at\s+\S+\s*\([^)]*\)/g, '').slice(0, 500);
}
