import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Automated Review Gates (AGENTS.md "Review gates" + PLAN.md §11.5 / §14.2).
 *
 * These are machine checks that back up (never replace) the human review gates.
 * Run with: `npm run review:gates` (exit code 1 on any failure).
 */

export interface GateViolation {
  file: string;
  line: number;
  snippet: string;
}

export interface GateResult {
  id: string;
  title: string;
  passed: boolean;
  violations: GateViolation[];
}

export interface SourceFile {
  path: string; // repo-relative, forward slashes
  content: string;
}

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.forge']);
const SELF_PATH = 'scripts/review-gates.ts';

function walk(rootDir: string, dir: string, out: SourceFile[], exts: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(rootDir, full, out, exts);
    } else if (exts.some((e) => entry.endsWith(e))) {
      out.push({
        path: relative(rootDir, full).split(sep).join('/'),
        content: readFileSync(full, 'utf8'),
      });
    }
  }
}

export function loadFiles(rootDir: string, dirs: string[], exts: string[]): SourceFile[] {
  const out: SourceFile[] = [];
  for (const d of dirs) {
    const full = join(rootDir, d);
    if (!existsSync(full)) continue;
    if (statSync(full).isFile()) {
      out.push({ path: d, content: readFileSync(full, 'utf8') });
    } else {
      walk(rootDir, full, out, exts);
    }
  }
  return out;
}

function scanLines(
  files: readonly SourceFile[],
  pattern: RegExp,
  filter: (f: SourceFile) => boolean = () => true
): GateViolation[] {
  const violations: GateViolation[] = [];
  for (const file of files) {
    if (file.path === SELF_PATH || !filter(file)) continue;
    file.content.split('\n').forEach((text, idx) => {
      if (pattern.test(text)) {
        violations.push({ file: file.path, line: idx + 1, snippet: text.trim().slice(0, 160) });
      }
    });
  }
  return violations;
}

function result(id: string, title: string, violations: GateViolation[]): GateResult {
  return { id, title, passed: violations.length === 0, violations };
}

/** Gate 1: Teamwork Graph must never receive raw Cypher (curated / persisted queries only). */
export function gateNoRawCypher(src: readonly SourceFile[]): GateResult {
  const violations = [
    ...scanLines(src, /\bcypher\b/i),
    ...scanLines(src, /\b(MATCH|MERGE)\s*\(\s*\w*\s*(:\w+)?\s*\)\s*-/),
    ...scanLines(src, /\bRETURN\s+\w+\s*(LIMIT|$)/),
  ];
  return result('no-raw-cypher', 'No raw Cypher sent to the Teamwork Graph', violations);
}

/** Gate 2: TWG calls run asUser only, never asApp, never inside scheduled triggers. */
export function gateTwgAsUserOnly(src: readonly SourceFile[]): GateResult {
  const violations: GateViolation[] = [];
  violations.push(...scanLines(src, /asApp\(\)[\s\S]{0,80}requestTeamworkGraph/));
  for (const file of src) {
    const lines = file.content.split('\n');
    lines.forEach((text, idx) => {
      if (!/requestTeamworkGraph\s*[?(:]/.test(text)) return;
      // Look back up to 15 lines for an `api.asUser()` client binding.
      const window = lines.slice(Math.max(0, idx - 15), idx + 1).join('\n');
      if (!/asUser\(\)/.test(window)) {
        violations.push({ file: file.path, line: idx + 1, snippet: text.trim() });
      }
    });
  }
  // Scheduled-trigger code paths must not import or call TWG helpers.
  const scheduled = src.filter(
    (f) => f.path === 'src/execution/expiry.ts' || /scheduledTrigger/i.test(f.path)
  );
  violations.push(
    ...scanLines(scheduled, /(teamworkGraph|fetchTeamOwnership|requestTeamworkGraph)/)
  );
  return result('twg-as-user-only', 'Teamwork Graph calls are asUser only (never asApp, never scheduled)', violations);
}

/** Gate 3: Snapshots, audit events and the execution ledger are insert-only. */
export function gateInsertOnlyRecords(src: readonly SourceFile[]): GateResult {
  const auditFiles = src.filter((f) => f.path.startsWith('src/audit/'));
  const violations = [
    // No mutable writes or deletes against audit/snapshot keys from the audit lane.
    ...scanLines(auditFiles, /\.(set|removeMutable)\s*\(\s*(AUDIT_EVENT_KEY|SNAPSHOT_KEY)/),
    ...scanLines(auditFiles, /\bremoveMutable\s*\(|kvs\.delete\s*\(/),
    // No mutable writes to immutable key prefixes anywhere.
    ...scanLines(src, /\.(set|compareAndSet|removeMutable)\s*\(\s*[`'"]wq:(audit|snapshot|exec-ledger):/),
    // No SQL UPDATE / DELETE against insert-only tables.
    ...scanLines(src, /\b(UPDATE|DELETE\s+FROM)\s+`?(audit_events|request_snapshots|execution_ledger)\b/i),
  ];
  // The audit service must expose no update/delete methods.
  for (const file of auditFiles) {
    file.content.split('\n').forEach((text, idx) => {
      if (/^\s*(async\s+)?(update|delete|remove|overwrite)\w*\s*\(/i.test(text)) {
        violations.push({ file: file.path, line: idx + 1, snippet: text.trim() });
      }
    });
  }
  return result('insert-only-records', 'Snapshots, audit events and execution ledger are insert-only', violations);
}

/** Gate 4: Zero external egress so the app stays "Runs on Atlassian" eligible. */
export function gateZeroExternalEgress(
  src: readonly SourceFile[],
  manifestTemplate?: SourceFile
): GateResult {
  const ALLOWED_URL = /https:\/\/(mcp\.atlassian\.com|bitbucket\.org)\//;
  const violations = [
    ...scanLines(src, /(^|[^.\w])fetch\s*\(/),
    ...scanLines(src, /\bapi\.fetch\s*\(|from\s+['"](axios|node-fetch|got|undici)['"]|require\(['"](axios|node-fetch|got|undici)['"]\)/),
    ...scanLines(src, /from\s+['"]node:(http|https|net|tls|dgram)['"]/),
    ...scanLines(src, /https?:\/\/[^\s'"`]+/, () => true).filter(
      (v) => !ALLOWED_URL.test(v.snippet) && !/^\s*(\*|\/\/)/.test(v.snippet)
    ),
  ];
  if (manifestTemplate) {
    violations.push(
      ...scanLines([manifestTemplate], /^\s*(external:|fetch:\s*$|backend:\s*$|remotes:)/)
    );
  }
  return result('zero-external-egress', 'Zero external egress (Runs on Atlassian eligible)', violations);
}

/** Gate 5: No certification / compliance-claim wording in shipped code or copy. */
export function gateNoClaimWording(files: readonly SourceFile[]): GateResult {
  return result(
    'no-claim-wording',
    'No "compliant" or "certified" claims in code, site or Marketplace copy',
    scanLines(files, /\b(compliant|certified|certification)\b/i)
  );
}

/** Gate 6: Execution engine only runs approved / auto_allowed requests with an idempotency key. */
export function gateExecutionGuards(src: readonly SourceFile[]): GateResult {
  const violations: GateViolation[] = [];
  const engine = src.find((f) => f.path === 'src/execution/engine.ts');
  if (!engine) {
    violations.push({ file: 'src/execution/engine.ts', line: 0, snippet: 'missing execution engine' });
  } else {
    for (const required of ['isExecutableStatus(', 'verifyRequestMatchesSnapshot(', 'idempotencyKey', 'exec-ledger']) {
      if (!engine.content.includes(required)) {
        violations.push({ file: engine.path, line: 0, snippet: `missing guard: ${required}` });
      }
    }
  }
  // Jira / Bitbucket write calls (asApp + POST/PUT/DELETE) may only live in src/execution/.
  violations.push(
    ...scanLines(
      src,
      /asApp\(\)/,
      (f) => !f.path.startsWith('src/execution/')
    )
  );
  return result('execution-guards', 'All product writes go through the guarded, idempotent execution engine', violations);
}

/** Gate 7: Errors returned to agents never leak stack traces. */
export function gateNoStackLeaks(src: readonly SourceFile[]): GateResult {
  return result(
    'no-stack-leaks',
    'Errors returned to agents/UI never include stack traces',
    scanLines(src, /\.stack\b/, (f) => f.path.startsWith('src/'))
  );
}

export function runReviewGates(rootDir: string): GateResult[] {
  const src = loadFiles(rootDir, ['src'], ['.ts']);
  const copyFiles = loadFiles(
    rootDir,
    ['src', 'site', 'scripts', 'README.md', 'TODO.md', 'HANDSHAKE.md'],
    ['.ts', '.md', '.yml', '.yaml', '.html', '.json']
  );
  const manifestPath = 'scripts/manifest.template.yml';
  const manifestTemplate = existsSync(join(rootDir, manifestPath))
    ? { path: manifestPath, content: readFileSync(join(rootDir, manifestPath), 'utf8') }
    : undefined;

  return [
    gateNoRawCypher(src),
    gateTwgAsUserOnly(src),
    gateInsertOnlyRecords(src),
    gateZeroExternalEgress(src, manifestTemplate),
    gateNoClaimWording(copyFiles),
    gateExecutionGuards(src),
    gateNoStackLeaks(src),
  ];
}

function main(): void {
  const results = runReviewGates(process.cwd());
  let failed = 0;
  for (const r of results) {
    process.stdout.write(`${r.passed ? 'PASS' : 'FAIL'}  ${r.id.padEnd(22)} ${r.title}\n`);
    if (!r.passed) {
      failed++;
      for (const v of r.violations) {
        process.stdout.write(`        ${v.file}:${v.line}  ${v.snippet}\n`);
      }
    }
  }
  process.stdout.write(
    `\n${results.length - failed}/${results.length} automated review gates passed.\n` +
      'Reminder: manifest scopes, risk weights and execution-engine changes still need human sign-off.\n'
  );
  if (failed > 0) process.exit(1);
}

if (require.main === module) {
  main();
}
