# Privacy Policy (`/privacy`)

**Effective Date:** December 18, 2026  
**Product:** Wardqueue (`wardqueue.xyz`)

Wardqueue is built natively on **Atlassian Forge** and operates entirely within Atlassian's hosted infrastructure with **zero external data egress** (eligible for the Atlassian *Runs on Atlassian* program).

---

## 1. Data Wardqueue Processes and Stores

To evaluate, route, execute, and audit AI agent requests inside your Atlassian workspace, Wardqueue stores the following records in Atlassian Forge hosted storage (Forge SQL and Forge KVS):

- **Agent Profiles:** Agent identifier, display name, client type (`claude-code`, `cursor`, `rovo-dev`, `rovo-studio`, `custom`), sponsoring Atlassian `accountId`, request count, rolling approval rate, revocation flag, and `lastSeenAt` timestamp.
- **Action Requests & Payload Snapshots:** Request ID (`WQ-n`), target Jira/JSM issue key or Bitbucket repository/PR reference, requested action payload, canonical SHA-256 payload hash, agent justification (`reason`), risk score, contributing risk signals with internal Atlassian evidence URLs, assigned and deciding Atlassian `accountId`s, decision notes, timestamps, and execution results.
- **Governance Configuration:** Workspace-defined policy rules and change freeze window schedules.
- **Append-Only Audit Events:** Immutable event records (`request_submitted`, `risk_scored`, `auto_allowed`, `routed_to_approver`, `approved`, `denied`, `expired`, `execution_started`, `executed`, `execution_failed`) including actor identifier, UTC timestamp, and SHA-256 hash-chain digests.

---

## 2. Where Data Lives (Zero External Egress)

- All data is stored exclusively in **Atlassian-hosted Forge storage** bound to your Atlassian Cloud installation.
- Wardqueue declares **zero external network egress** in its Forge manifest. No workspace data, issue content, source code diffs, account identifiers, or telemetry are ever transmitted to `wardqueue.xyz` or any third-party server.
- Teamwork Graph lookups always execute in read-only mode as the currently authenticated Atlassian user (`asUser`), respecting existing Atlassian product permissions.

---

## 3. Data Retention and Deletion

- Active request metadata, policies, freeze windows, and audit trails remain in your site's Forge app storage for the duration of your installation so your engineering and security teams can review and export CSV audit logs.
- Uninstalling Wardqueue from your Atlassian Cloud site removes app access immediately; Atlassian Forge purges hosted app storage according to Atlassian's standard Forge data lifecycle schedule.

---

## 4. Contact

For privacy inquiries regarding Wardqueue or `wardqueue.xyz`, contact `martinsngene9@gmail.com`.
