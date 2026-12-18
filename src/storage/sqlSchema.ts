/**
 * Forge SQL Schema Migrations (matches docs/data-model.md Section 8)
 *
 * Note: audit_events, request_snapshots, and execution_ledger are strictly
 * INSERT-ONLY tables. No UPDATE or DELETE statements exist against them.
 */

export interface SqlMigration {
  version: number;
  name: string;
  upSql: string[];
}

export const SQL_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: 1,
    name: '001_init_wardqueue_core_tables',
    upSql: [
      `CREATE TABLE IF NOT EXISTS agent_profiles (
        agent_id VARCHAR(128) PRIMARY KEY,
        display_name VARCHAR(255) NOT NULL,
        client VARCHAR(32) NOT NULL,
        sponsor_account_id VARCHAR(128) NOT NULL,
        total_requests INT NOT NULL DEFAULT 0,
        approval_rate DOUBLE NOT NULL DEFAULT 1.0,
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        last_seen_at VARCHAR(40) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS policies (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        scope VARCHAR(128) NOT NULL,
        action_type VARCHAR(64) NOT NULL,
        conditions_json TEXT NOT NULL,
        effect VARCHAR(32) NOT NULL,
        approval_threshold INT NULL,
        approver_strategy VARCHAR(32) NOT NULL,
        named_approver_account_id VARCHAR(128) NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE
      )`,
      `CREATE TABLE IF NOT EXISTS freeze_windows (
        id VARCHAR(64) PRIMARY KEY,
        scope VARCHAR(128) NOT NULL,
        starts_at VARCHAR(40) NOT NULL,
        ends_at VARCHAR(40) NOT NULL,
        recurrence_cron_or_rule VARCHAR(128) NULL,
        reason VARCHAR(500) NOT NULL,
        created_by_account_id VARCHAR(128) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS agent_requests (
        id VARCHAR(32) PRIMARY KEY,
        agent_id VARCHAR(128) NOT NULL,
        agent_display_name VARCHAR(255) NOT NULL,
        agent_client VARCHAR(32) NOT NULL,
        sponsor_account_id VARCHAR(128) NOT NULL,
        action_type VARCHAR(64) NOT NULL,
        target_ref VARCHAR(255) NOT NULL,
        related_issue_key VARCHAR(40) NULL,
        payload_json TEXT NOT NULL,
        payload_preview VARCHAR(500) NOT NULL,
        payload_hash VARCHAR(64) NOT NULL,
        reason TEXT NOT NULL,
        status VARCHAR(32) NOT NULL,
        risk_score INT NOT NULL,
        risk_band VARCHAR(16) NOT NULL,
        matched_policy_id VARCHAR(64) NULL,
        approver_account_id VARCHAR(128) NULL,
        approver_team_name VARCHAR(255) NULL,
        decided_by_account_id VARCHAR(128) NULL,
        decision_note TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        expires_at VARCHAR(40) NOT NULL,
        decided_at VARCHAR(40) NULL,
        executed_at VARCHAR(40) NULL,
        execution_result_json TEXT NULL,
        retry_count INT NOT NULL DEFAULT 0,
        idempotency_key VARCHAR(256) NOT NULL,
        version INT NOT NULL DEFAULT 1,
        UNIQUE KEY uq_sponsor_idempotency (sponsor_account_id, idempotency_key),
        INDEX idx_requests_status_created (status, created_at),
        INDEX idx_requests_approver_status (approver_account_id, status),
        INDEX idx_requests_issue (related_issue_key)
      )`,
      `CREATE TABLE IF NOT EXISTS risk_signals (
        id VARCHAR(64) PRIMARY KEY,
        request_id VARCHAR(32) NOT NULL,
        signal VARCHAR(64) NOT NULL,
        weight INT NOT NULL,
        observed_value VARCHAR(500) NOT NULL,
        contribution INT NOT NULL,
        evidence_url VARCHAR(1024) NULL,
        INDEX idx_signals_request (request_id)
      )`,
    ],
  },
  {
    version: 2,
    name: '002_init_insert_only_audit_and_snapshots',
    upSql: [
      `CREATE TABLE IF NOT EXISTS request_snapshots (
        snapshot_id VARCHAR(64) PRIMARY KEY,
        request_id VARCHAR(32) NOT NULL UNIQUE,
        action_type VARCHAR(64) NOT NULL,
        target_ref VARCHAR(255) NOT NULL,
        canonical_payload_json TEXT NOT NULL,
        payload_hash VARCHAR(64) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        created_by_sponsor_account_id VARCHAR(128) NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS audit_events (
        id VARCHAR(64) PRIMARY KEY,
        request_id VARCHAR(32) NOT NULL,
        event_type VARCHAR(64) NOT NULL,
        actor VARCHAR(128) NOT NULL,
        at VARCHAR(40) NOT NULL,
        details_json TEXT NOT NULL,
        snapshot_hash VARCHAR(64) NULL,
        prev_event_hash VARCHAR(64) NULL,
        event_hash VARCHAR(64) NOT NULL,
        INDEX idx_audit_request_at (request_id, at),
        INDEX idx_audit_at (at)
      )`,
      `CREATE TABLE IF NOT EXISTS execution_ledger (
        ledger_key VARCHAR(320) PRIMARY KEY,
        request_id VARCHAR(32) NOT NULL,
        action_type VARCHAR(64) NOT NULL,
        idempotency_key VARCHAR(256) NOT NULL,
        executed_at VARCHAR(40) NOT NULL,
        result_json TEXT NOT NULL
      )`,
    ],
  },
] as const;

export interface SqlExecutor {
  executeDDL(statement: string): Promise<void>;
}

export async function runSqlMigrations(executor: SqlExecutor): Promise<number[]> {
  const applied: number[] = [];
  for (const migration of SQL_MIGRATIONS) {
    for (const statement of migration.upSql) {
      await executor.executeDDL(statement);
    }
    applied.push(migration.version);
  }
  return applied;
}
