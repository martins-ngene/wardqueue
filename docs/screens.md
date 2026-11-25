# Wardqueue: Screens & UX

![screens](diagrams/wardqueue-4-screens.png)



| Screen | Module | Key elements | Priority |
|---|---|---|---|
| S1 Approval Queue | jira:globalPage | Tabs: Needs my approval, All pending, History. Columns: ID, agent, action, target, risk badge, age/SLA, approver. Bulk approve for low risk | Must |
| S2 Request Detail drawer | in S1 / S3 | Risk score gauge, signal breakdown bars with evidence links, payload preview (diff / "will transition PAY-231 → Done"), Approve / Deny + note | Must |
| S3 Issue Panel | jira:issuePanel | Compact list of requests for this work item, status chips, inline approve | Must |
| S4 Policies | jira:adminPage | Rules table, add-rule form, templates, "Test a request" simulator | Must |
| S5 Freeze Windows | jira:adminPage | List + simple calendar, recurring rule builder | Must |
| S6 Audit Log | jira:globalPage tab | Timeline, filters, CSV export | Must |
| S7 Agent Directory | jira:globalPage tab | Agent cards: client, sponsor, approval rate, last seen, revoke | Should |
| S8 Setup & Connect | jira:adminPage | MCP URL copy, per-client config snippets, "Send test request" button | Must |

**Design principles:**

- Match the Atlassian Design System (tokens, typography, spacing) so the app looks native.
- Risk colours: green 0–29, yellow 30–69, red 70–100, grey for blocked. Always pair a colour with a text label for accessibility.
- Every pending request answers three questions at a glance: **What** will happen, **why** it's risky, **who** asked.
- Empty states teach. For example, an empty queue says: "No agents have asked for anything yet. Connect one in Setup."
- Design loading, error, expired and "already decided by someone else" states for every screen.

---

