# TODO.md — Shared Checklist (Backend Lead + Frontend Engineer)

Tick items in the same PR or commit that completes them. Integration details are in [HANDSHAKE.md](HANDSHAKE.md). Exit criteria are in [docs/milestones.md](docs/milestones.md).

**Deadline:** Dec 22, 2026, 12:00 PM PT (9:00 PM WAT). Target submission: Dec 21.

---

## Backend Lead (BE)

### Done in repo (tested, `npm run verify` green)
- [x] Shared data contract types, validators, structured error envelopes (`src/types`)
- [x] Storage: KVS repositories, Forge SQL DDL migrations, request status machine, optimistic concurrency, idempotency on `(sponsor, idempotencyKey)` (`src/storage`)
- [x] Insert-only SHA-256 payload snapshots, hash-chained append-only audit log, RFC-4180 CSV exporter with formula-injection guard (`src/audit`)
- [x] Deterministic risk scorer (9 signals, band boundaries 29/30 and 69/70, hero flow = 78), policy evaluator, freeze windows incl. weekly recurrence, Strict/Balanced/Startup templates (`src/policy`)
- [x] Jira/JSM/Bitbucket read context, Teamwork Graph curated query (asUser only), approver routing with separation of duties, ADF @mention builders (`src/context`)
- [x] Idempotent execution engine (clearance + snapshot + ledger guards), Jira workflow validator, Bitbucket merge check, expiry sweep (`src/execution`)
- [x] 4 `rovo:mcp` tools + 3 Ward Rovo actions with confirmation step (`src/mcp`)
- [x] 20 Custom UI resolvers + Jira permission checks (`src/resolvers`)
- [x] Manifest template (`scripts/manifest.template.yml`), idempotent demo seed (`scripts/seed-demo.ts`), automated review gates (`scripts/review-gates.ts`)
- [x] Site and Marketplace Markdown copy (`site/content/`)

### Needs a human / live site
- [ ] M0 Spike 1: external MCP client reaches a Forge action through `rovo:mcp` → record result in `docs/forge-facts.md`
- [ ] M0 Spike 2: confirm the TWG curated query field names used in `src/context/teamworkGraph.ts` (`teamSearchV2`), or register a persisted query → update the query constant
- [ ] M0 Spike 3: Forge SQL vs KVS decision (backend currently runs on KVS; SQL DDL is ready in `src/storage/sqlSchema.ts`)
- [ ] M0 Spike 4: `bitbucket:mergeCheck` in the same app as Jira modules? (commented out in the manifest template)
- [ ] Confirm `api.asUser()/asApp().requestBitbucket` is available for this app type; otherwise use the Jira transition fallback for the demo
- [ ] **Human sign-off on manifest scopes**, then `forge register` → `cp scripts/manifest.template.yml manifest.yml` → `forge lint`
- [ ] Freeze `docs/data-contract.md` v1 (add `payloadHash`, `retryCount`, audit hash fields and Ward actions `explain-blocked-request` / `rovo-decide-request`) and get FE sign-off
- [ ] `forge deploy` + `forge install` on the dev site; run `npm run seed:demo` against it
- [ ] Set a site-wide fallback approver setting (routing currently falls back to the unassigned queue)
- [ ] M3 end-to-end on a live site: merge blocked as HIGH → approved → merged; comment auto-allowed; freeze deny; expiry
- [ ] Install link tested on a fresh site; `forge deploy -e production`
- [ ] Devpost write-up from `site/content/marketplace-listing.md`; record the technical parts of the video

## Frontend Engineer (FE)

- [ ] Decide the Custom UI folder layout (three apps `dashboard-ui` / `panel-ui` / `admin-ui` vs `queue-ui` + `admin-ui`), see HANDSHAKE §1, and have a human update `AGENTS.md` and the manifest resources
- [ ] Scaffold Custom UI apps (React + Atlaskit + `@forge/bridge`), build output at `static/<app>/build`
- [ ] Type-only imports from `src/types/contract.ts`
- [ ] S1 Approval Queue: tabs, filters, risk badge with label, SLA timer, bulk approve for low risk
- [ ] S2 Request Detail drawer: score gauge, signal bars, evidence links, payload preview, approve/deny + note, retry failed
- [ ] S3 Issue Panel: compact list, status chips, inline approve
- [ ] S4 Policies: table, add-rule form, templates, "Test a request" simulator
- [ ] S5 Freeze Windows: list, calendar, recurring rule builder (`WEEKLY:FRI@16:00-MON@08:00`)
- [ ] S6 Audit Log: timeline, filters, CSV download
- [ ] S7 Agent Directory: cards and revoke
- [ ] S8 Setup & Connect: copy MCP URL, snippets, send test request, `lastPingAt` health
- [ ] All states per screen: loading, empty, error, permission-denied, expired, already decided
- [ ] Accessibility pass (keyboard, labels, contrast), light and dark themes
- [ ] `site/`: landing page `/`, `/support`, render `site/content/*.md`, deploy to Cloudflare Pages
- [ ] Record the UI parts of the video

## Shared
- [ ] Daily sync; any contract change goes into `docs/data-contract.md` first
- [ ] QA checklist (`docs/checklists.md` §14.3) on a fresh site
- [ ] Submit at least 24h before the deadline
