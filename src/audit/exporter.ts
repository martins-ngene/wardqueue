import {
  AgentRequestDTO,
  AuditEventDTO,
  ExportAuditCsvOutput,
  extractProjectKey,
} from '../types';
import { canonicalizeJson } from './snapshot';

const FORMULA_TRIGGERS = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Escapes a value according to RFC-4180 and neutralizes CSV spreadsheet formula injection.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === undefined || raw === null) {
    return '';
  }
  let text =
    typeof raw === 'string'
      ? raw
      : typeof raw === 'object'
        ? canonicalizeJson(raw)
        : String(raw);

  if (FORMULA_TRIGGERS.some((prefix) => text.startsWith(prefix))) {
    text = `'${text}`;
  }

  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildAuditCsvExport(params: {
  events: AuditEventDTO[];
  requestsById?: ReadonlyMap<string, AgentRequestDTO>;
  from?: string;
  to?: string;
  projectKey?: string;
  generatedAtIso?: string;
}): ExportAuditCsvOutput {
  const fromMs = params.from ? Date.parse(params.from) : undefined;
  const toMs = params.to ? Date.parse(params.to) : undefined;

  const filtered = params.events
    .filter((evt) => {
      const atMs = Date.parse(evt.at);
      if (fromMs !== undefined && !Number.isNaN(fromMs) && atMs < fromMs) {
        return false;
      }
      if (toMs !== undefined && !Number.isNaN(toMs) && atMs > toMs) {
        return false;
      }
      if (params.projectKey) {
        const req = params.requestsById?.get(evt.requestId);
        const derivedProject = req
          ? extractProjectKey(req.targetRef, req.relatedIssueKey)
          : typeof evt.details.projectKey === 'string'
            ? evt.details.projectKey
            : undefined;
        if (derivedProject !== params.projectKey) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => a.at.localeCompare(b.at));

  const headers = [
    'event_id',
    'timestamp_utc',
    'request_id',
    'event_type',
    'actor',
    'action_type',
    'target_ref',
    'project_key',
    'risk_score',
    'risk_band',
    'status',
    'snapshot_hash',
    'event_hash',
    'details_json',
  ];

  const rows = [headers.join(',')];

  for (const evt of filtered) {
    const req = params.requestsById?.get(evt.requestId);
    const projectKey = req
      ? extractProjectKey(req.targetRef, req.relatedIssueKey) ?? ''
      : typeof evt.details.projectKey === 'string'
        ? evt.details.projectKey
        : '';

    const cells = [
      evt.id,
      evt.at,
      evt.requestId,
      evt.eventType,
      evt.actor,
      req?.actionType ?? '',
      req?.targetRef ?? '',
      projectKey,
      req?.riskScore ?? '',
      req?.riskBand ?? '',
      req?.status ?? '',
      evt.snapshotHash ?? req?.payloadHash ?? '',
      evt.eventHash ?? '',
      evt.details,
    ].map(escapeCsvCell);

    rows.push(cells.join(','));
  }

  const dateSlug = (params.generatedAtIso ?? new Date().toISOString()).slice(
    0,
    10
  );
  const scopeSlug = params.projectKey
    ? `-${params.projectKey.toLowerCase()}`
    : '';
  const filename = `wardqueue-audit${scopeSlug}-${dateSlug}.csv`;

  return {
    filename,
    csv: rows.join('\n') + '\n',
    rowCount: filtered.length,
  };
}
