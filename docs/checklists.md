# Wardqueue: Checklists


### 14.1 Build quality

- [ ] All resolvers validate input and return typed errors
- [ ] No hardcoded demo data in production code
- [ ] Idempotency on every execution
- [ ] Unit tests: scoring, policy evaluation, status machine
- [ ] `forge lint` clean; no unused scopes

### 14.2 Security & trust

- [ ] Agents can never execute without `approved` or `auto_allowed`
- [ ] Approver cannot be the same person as the agent's sponsor for HIGH requests (separation of duties)
- [ ] Audit events are append-only (no update or delete paths)
- [ ] App stays "Runs on Atlassian" eligible (no undeclared egress)
- [ ] Permission checks: only allowed users can approve, change policies or revoke agents

### 14.3 QA (run on a fresh site)

- [ ] Install from the link with no errors
- [ ] Connect Claude Code using only the Setup page instructions
- [ ] Auto-allow, approve, deny, expire and freeze-blocked paths all work
- [ ] Two approvers act at once → second sees "already decided"
- [ ] Every screen's empty, loading and error states checked
- [ ] Works in light and dark Jira themes

### 14.4 Demo readiness

- [ ] Seed script runs cleanly on the demo site
- [ ] Demo accounts: developer (agent sponsor), team lead (approver), admin
- [ ] Browser zoom and window size set for recording; notifications off

### 14.5 Devpost submission

- [ ] Title: Wardqueue
- [ ] Tagline
- [ ] Category: Apps for Software Teams
- [ ] Bonus prizes: Best app with Atlassian MCP (+ Best Agents)
- [ ] Installation link + step-by-step instructions + test accounts if needed
- [ ] Explanation of how it meets the Forge requirement (modules, products used)
- [ ] YouTube link (public, under 5 min)
- [ ] Screenshots (DS)
- [ ] Built with: Forge, Rovo, rovo:mcp, Teamwork Graph, Jira, Bitbucket, JSM

---

