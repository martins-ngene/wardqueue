# Wardqueue: Milestones

![milestones](diagrams/wardqueue-5-milestones.png)


Each person sets their own target dates. The only fixed date is the submission deadline. A milestone is done only when **every** exit criterion is ticked.


### M0: Setup, spikes & shared foundation

- **Owners:** All
- **Depends on:** nothing
- **Target date:** ________

**Exit criteria:**

- [ ] Developer site(s) created; Jira Software + JSM + Bitbucket workspace connected
- [ ] Forge app created, deployed and installed on the dev site; "hello" tool reachable via `rovo:mcp` from Claude Code or Cursor
- [ ] Spike 1: an external MCP client can call a Forge action tool end to end (Preview access confirmed)
- [ ] Spike 2: TWG curated query works from a resolver as the user (for example, the user's team or team members)
- [ ] Spike 3: Forge SQL available on the dev site (or fallback to KVS decided)
- [ ] Spike 4: can a Forge app add a Bitbucket merge check and a Jira workflow validator in the same app? Write down the answer in `docs/forge-facts.md`
- [ ] Repo created with lanes, `AGENTS.md`, docs skeletons; agents connected to the Forge MCP Server
- [ ] wardqueue.xyz purchased; DNS on Cloudflare

### M1: Core backend & data contract

- **Owners:** BE (lead), FE (contract review)
- **Depends on:** M0
- **Target date:** ________

**Exit criteria:**

- [ ] `docs/data-contract.md` frozen v1 (all resolvers and actions with schemas), signed off by FE
- [ ] All 4 MCP tools implemented with validation and structured errors
- [ ] Scoring engine implemented with tests covering every signal and band boundary
- [ ] Context collector working for Jira issue, incidents, freeze windows and owner team
- [ ] Requests, signals and audit persisted; status machine enforced
- [ ] Seed script creates the demo world

### M2: Core UI

- **Owners:** DS (M2a), FE (M2b)
- **Depends on:** M0 for design; M1's contract for build
- **Target date (design):** ________   **Target date (build):** ________

**Exit criteria:**

- [ ] DS: S1, S2, S3, S4, S8 designed including all states; tokens documented in `docs/design-spec.md`
- [ ] FE: S1 Approval Queue + S2 Detail drawer working against real resolvers
- [ ] FE: S3 Issue Panel working
- [ ] Accessibility pass: keyboard navigation, labels, contrast

### M3: End-to-end working flow (the most important milestone)

- **Owners:** All
- **Depends on:** M1 + M2
- **Target date:** ________

**Exit criteria:**

- [ ] From Claude Code: request a merge → blocked as HIGH → visible in queue → approved in Jira → PR actually merged → agent sees `executed`
- [ ] Low-risk comment request auto-allowed and executed
- [ ] Freeze window request denied with explanation
- [ ] Expiry works
- [ ] Audit log shows the full history of all three
- [ ] Demo recorded roughly on a phone as a safety net

### M4: Bonus-prize depth & differentiators

- **Owners:** BE + FE
- **Depends on:** M3
- **Target date:** ________

**Exit criteria:**

- [ ] Approver routing via TWG (owner team → lead → fallback) working
- [ ] Policies admin + templates + "test a request" simulator
- [ ] Freeze windows admin
- [ ] Setup & Connect page with working snippets for at least 2 clients
- [ ] Ward Rovo agent answers "what's pending for me?" and "why was WQ-n blocked?"
- [ ] At least one enforcement hook (workflow validator or merge check) working, or documented as not possible with a reason

### M5: Polish, QA & install link

- **Owners:** All
- **Depends on:** M4
- **Target date:** ________

**Exit criteria:**

- [ ] QA checklist (section 14) fully passed
- [ ] Installation link generated (Forge distribution) and tested on a **fresh** site that isn't the dev site
- [ ] Install instructions written and tested by someone who didn't build the app
- [ ] Forge LLM usage (if any) capped and monitored
- [ ] Production deploy (`forge deploy -e production`)

### M6: Video, landing page & submission

- **Owners:** DS (video lead), BE (Devpost lead), FE (landing)
- **Depends on:** M5
- **Target date:** ________ (must be before Dec 22, 12:00 PM PT)

**Exit criteria:**

- [ ] Video under 5 minutes, public on YouTube, shows the MCP bonus specifics
- [ ] wardqueue.xyz live with video embed, install link, docs, privacy, support
- [ ] Devpost form complete: category, bonus prizes, install link, instructions, technology explanation
- [ ] Submitted at least 24 hours before the deadline

---

