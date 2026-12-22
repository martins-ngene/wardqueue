# HANDSHAKE.md — Backend ↔ Frontend Integration Contract

> **Status:** the screens and website described here are built. This guide explains how they connect to the backend. For what the app does today, see [docs/OVERVIEW.md](docs/OVERVIEW.md).

Written by the Backend Lead (BE) for the Frontend Engineer (FE). This covers what you need to wire the Custom UI apps and the `site/` pages to the backend that is already built and tested.

> **Source of truth:** [`docs/data-contract.md`](docs/data-contract.md) (human-owned) plus the TypeScript types in [`src/types/contract.ts`](src/types/contract.ts). If the doc and the types disagree, raise it in the team channel. Don't patch around it in the UI.

---

## 1. Repository layout and lanes

```
wardqueue/
├── AGENTS.md, CLAUDE.md        # agent rules (human-owned)
├── docs/                       # specs (human-owned, read-only for agents)
├── TODO.md                     # shared BE + FE checklist (tracked)
├── HANDSHAKE.md                # this file (tracked)
├── manifest.yml                # Forge manifest (human-owned)
├── package.json, tsconfig*.json, vitest.config.ts   # backend build/test (BE)
├── src/                        # BACKEND (BE): Forge functions
│   ├── index.ts                # Forge handler exports (referenced by manifest)
│   ├── types/                  # shared DTOs, error envelopes, validators  ← FE imports types from here
│   ├── storage/                # KVS repositories, SQL schema, status machine
│   ├── audit/                  # insert-only snapshots, hash-chained audit log, CSV exporter
│   ├── policy/                 # risk scorer, policy evaluator, freeze windows, templates
│   ├── context/                # Jira/JSM/Bitbucket readers, TWG (asUser), approver routing, ADF
│   ├── execution/              # idempotent executor, enforcement hooks, expiry sweep
│   ├── mcp/                    # rovo:mcp tools + Ward Rovo agent actions
│   └── resolvers/              # 20 Custom UI resolvers + permission checks
├── tests/                      # backend unit/integration tests (vitest)
├── scripts/                    # manifest.template.yml, seed-demo.ts, review-gates.ts (BE)
├── static/                     # FRONTEND (FE): Custom UI apps, one per Forge resource
└── site/                       # wardqueue.xyz (FE builds; BE wrote site/content/*.md copy)
```

| Lane | Folder | Owner | Notes |
|---|---|---|---|
| A–D | `src/**`, `tests/**`, `scripts/**` | BE | FE should not edit these. Ask for contract changes instead. |
| E | `static/**` | FE | Each app is its own package with its own `package.json` and a build output at `static/<app>/build`. |
| F | `site/**` (except `site/content/`) | FE / DS | `site/content/*.md` is BE-written copy. FE renders it; content edits go through BE. |
| Shared | `manifest.yml`, `docs/*` | Humans | Agents never edit these. |

### Custom UI app folders: decision needed

The brief refers to **`static/dashboard-ui`, `static/panel-ui`, `static/admin-ui`**. `AGENTS.md` and the manifest template currently use **`static/queue-ui`** (global page + issue panel) and **`static/admin-ui`**. Pick one before you scaffold:

| Option | Manifest resources | Change needed |
|---|---|---|
| **A: three apps (recommended, matches the brief)** | `dashboard-ui` → `jira:globalPage approval-queue` (S1, S2, S6, S7); `panel-ui` → `jira:issuePanel issue-requests` (S3 + shared S2 drawer); `admin-ui` → `jira:adminPage wardqueue-admin` (S4, S5, S8) | Humans update the `AGENTS.md` lane table and the `resources:` block when copying the template into `manifest.yml` |
| B: keep `queue-ui` | `queue-ui` serves both the global page and the issue panel (branch on `view.getContext().moduleKey`) | None |

The backend works the same either way. All modules share one resolver function (`ui-resolver-fn`).

---

## 2. Calling the backend from Custom UI

```ts
import { invoke, view } from '@forge/bridge';
import type { ResolverEnvelope, ListRequestsOutput } from '../../../src/types/contract';

const res = await invoke<ResolverEnvelope<ListRequestsOutput>>('listRequests', { tab: 'mine', limit: 25 });
if (res.ok) render(res.data.items);
else showError(res.error.code, res.error.message);
```

- **Every resolver returns** `{ ok: true, data } | { ok: false, error: { code, message, field? } }`. It never throws to the bridge and never includes stack traces.
- **Types:** import types only from `src/types/contract.ts` (`import type`, so no backend code ends up in your bundle). Alternatively, set up a path alias such as `@wardqueue/types`.
- **Identity:** the backend reads the caller's `accountId` from the Forge context. Never send `accountId` or `sponsorAccountId` in a payload. It is ignored or rejected.
- **Context:** for the issue panel, get the issue key from `view.getContext()` → `extension.issue.key` and pass it as `issueKey`.

### Resolver catalogue (all implemented in `src/resolvers/handlers.ts`)

| Key | Screen | Input → `data` | Error codes to handle |
|---|---|---|---|
| `listRequests` | S1 | `{ tab: 'mine'\|'pending'\|'all'\|'history', projectKey?, actionType?, riskBand?, agentId?, cursor?, limit? }` → `{ items, nextCursor, counts: { mine, pending } }` | VALIDATION_ERROR, PERMISSION_DENIED |
| `getRequestDetail` | S2 | `{ requestId }` → `{ request, auditTrail, canCurrentUserDecide, cannotDecideReason? }` | NOT_FOUND, PERMISSION_DENIED |
| `listIssueRequests` | S3 | `{ issueKey }` → `{ items }` | NOT_FOUND, PERMISSION_DENIED |
| `decideRequest` | S1/S2/S3 | `{ requestId, decision: 'approve'\|'deny', note? }` → `{ request }` (already `executed` or `failed` after approval) | ALREADY_DECIDED, REQUEST_EXPIRED, SEPARATION_OF_DUTIES, PERMISSION_DENIED, EXECUTION_FAILED |
| `bulkApproveLowRisk` | S1 | `{ requestIds (≤50), note? }` → `{ approvedIds, skipped: [{ id, reason }] }` | VALIDATION_ERROR |
| `retryFailedExecution` | S2 | `{ requestId }` → `{ request }` (one retry only) | VALIDATION_ERROR, EXECUTION_FAILED, PERMISSION_DENIED |
| `listPolicies` / `savePolicy` / `deletePolicy` | S4 | see `docs/data-contract.md` | VALIDATION_ERROR, NOT_FOUND, PERMISSION_DENIED |
| `applyPolicyTemplate` | S4 | `{ template: 'strict'\|'balanced'\|'startup', scope? }` → `{ policies }` (replaces policies in that scope) | PERMISSION_DENIED |
| `simulateRequest` | S4 | `{ actionType, targetRef, relatedIssueKey?, payload?, agentId? }` → `{ projectedStatus, riskScore, riskBand, signals, matchedPolicy?, routedApprover? }` | VALIDATION_ERROR |
| `listFreezeWindows` / `saveFreezeWindow` / `deleteFreezeWindow` | S5 | ISO-8601 `startsAt`/`endsAt`; optional `recurrenceCronOrRule` such as `WEEKLY:FRI@16:00-MON@08:00` (UTC) | VALIDATION_ERROR (e.g. `endsAt` ≤ `startsAt`) |
| `listAuditEvents` | S6 | `{ requestId?, actor?, eventType?, from?, to?, cursor?, limit? (≤200) }` → `{ items, nextCursor }` (newest first) | PERMISSION_DENIED |
| `exportAuditCsv` | S6 | `{ from?, to?, projectKey? }` → `{ filename, csv, rowCount }`. Build a `Blob` and download it client-side | PERMISSION_DENIED |
| `listAgents` / `revokeAgent` | S7 | `revokeAgent({ agentId, revoked })`: allowed for the sponsor or an admin | NOT_FOUND, PERMISSION_DENIED |
| `getSetupConfig` | S8 | `{}` → `{ appId, mcpEndpointUrl, snippets: { claudeCode, cursor, rovoDev }, lastPingAt? }` | PERMISSION_DENIED (admins only) |
| `sendSetupTestRequest` | S8 | `{ issueKey }` → `{ request }`: a low-risk comment, normally `executed` right away | VALIDATION_ERROR, NOT_FOUND |

**Pagination:** `cursor` is an opaque string. Pass back `nextCursor` until it is `null`.

---

## 3. UI behaviour the backend expects

| Backend fact | UI treatment |
|---|---|
| `riskBand`: `low` 0–29, `medium` 30–69, `high` 70–100, `blocked` = policy deny | Green, yellow, red and grey. **Always show a text label next to the colour.** |
| `signals[]` has `signal`, `observedValue`, `contribution` (can be negative), `evidenceUrl?` | Breakdown bars. Evidence links are relative Jira paths (`/browse/INC-88`) or Bitbucket URLs; open them with `router.open()` from `@forge/bridge`. |
| `payloadPreview` | Use it as the "what will happen" line. Don't build your own text from `payload`. |
| `canCurrentUserDecide=false` + `cannotDecideReason` | Disable Approve/Deny and show the reason (separation of duties, already decided, expired, not the routed approver). |
| `ALREADY_DECIDED` on `decideRequest` | Show "Already decided by someone else" and refetch `getRequestDetail`. |
| `REQUEST_EXPIRED` | Show the expired state. The agent has been told. |
| `expiresAt` | SLA timer (default time to live is 4h). The backend expires requests every 5 minutes and when an agent polls. |
| Status `failed` with `retryCount < 1` | Show a Retry button that calls `retryFailedExecution`. |
| Audit events include `eventHash` / `prevEventHash` | Optional "tamper-evident" badge. Not required. |

Every screen needs these states: **loading, empty, error, permission-denied, expired, already decided**. Empty queue copy (from `docs/screens.md`): "No agents have asked for anything yet. Connect one in Setup."

---

## 4. Forge bridge and CSP rules (Runs on Atlassian)

- **Data comes only through `invoke()`.** No `fetch()` to any external host from Custom UI. The app declares **zero egress**, and adding any breaks Runs on Atlassian eligibility. That includes no CDN fonts, analytics, Sentry, or Google Fonts.
- **Bundle every asset** (fonts, icons, images) inside `static/<app>/build`. Use Atlaskit / `@atlaskit/tokens` for Atlassian Design System styling and theming. Jira light and dark themes come from tokens.
- **Styles:** the manifest template allows `'unsafe-inline'` styles only (needed by Atlaskit/emotion). **No inline scripts and no `eval`.** Don't add CSP entries yourself; manifest permissions belong to humans.
- **Navigation:** use `router.navigate` / `router.open` from `@forge/bridge` instead of `window.location`.
- **Teamwork Graph:** the UI never calls `requestTeamworkGraph()` directly. Use the backend resolvers (`simulateRequest` returns `routedApprover`; `getRequestDetail` includes `approverTeamName`).
- **No mock data in production builds.** Put fixtures in `static/<app>/src/__fixtures__/` and use them only in tests or Storybook.
- Build output paths must match the manifest: `static/<app>/build` (these are gitignored).

---

## 5. Website (`site/`)

- BE has written the Markdown copy in `site/content/`: `docs/setup.md`, `docs/agents.md`, `docs/policies.md`, `privacy.md`, `terms.md`, and `marketplace-listing.md` (for Devpost and the Marketplace). FE/DS own the landing page `/`, `/support`, layout, and rendering. Deploy target: Cloudflare Pages.
- The snippets in `docs/agents.md` must match `getSetupConfig().snippets` (generated by `buildSetupSnippets()` in `src/resolvers/handlers.ts`). If you change one, tell BE.
- **Wording rule (checked by the review gates):** never claim the product is endorsed by, or meets, any regulatory or security standard. Describe it only as an audit trail and approval controls. `site/**` is scanned by `npm run review:gates`.

---

## 6. Review gates before merging FE work

- [ ] Data only via `invoke()` resolvers listed above; no external `fetch`, no CDN assets.
- [ ] Loading, empty, error, permission-denied, expired and already-decided states on every screen.
- [ ] Risk colours always paired with a text label; keyboard accessible; focus visible.
- [ ] No hardcoded issue keys, account IDs, site URLs or demo data outside `__fixtures__`.
- [ ] No regulatory or standards-attestation claims in UI copy (`npm run review:gates`).
- [ ] `npm run verify` at the repo root still passes; `forge lint` is clean after the manifest is copied.

## 7. Commands

| Command | What it does |
|---|---|
| `npm install && npm run verify` | Root: typecheck + all backend tests + automated review gates |
| `npm run seed:demo` | Seeds the PAY demo world (needs `JIRA_BASE_URL`, `JIRA_USER_EMAIL`, `JIRA_API_TOKEN`, `WARDQUEUE_SPONSOR_ACCOUNT_ID`, `WARDQUEUE_LEAD_ACCOUNT_ID`) |
| `cp scripts/manifest.template.yml manifest.yml` | **Humans only**, after `forge register` sets the app ID |
| `forge deploy && forge install --upgrade` / `forge tunnel` | Deploy, or run locally against your dev site |
