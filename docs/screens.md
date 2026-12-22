# Wardqueue: Screens

The screens live in `static/` and use live data from the backend.

| Screen | Where to find it | What it shows |
|---|---|---|
| S1 Approval queue | Jira, **Apps**, **Wardqueue** | Tabs for **Needs my approval**, **All pending**, **History** and **All requests**, with filters and bulk approval |
| S2 Request detail | Open any request | What will happen, the reason, the risk score with its signals, the audit trail, and Approve or Deny with a note |
| S3 Wardqueue Requests | Panel on a Jira work item | The requests for that work item |
| S4 Policies | Jira admin, **Wardqueue Policies & Setup** | Rules, a rule builder, three templates and **Test a request** |
| S5 Freeze windows | Same admin page | A calendar and list, with one-time and weekly windows |
| S6 Audit log | Jira, **Apps**, **Wardqueue** | Every event, with filters and CSV export |
| S7 Agent directory | Jira, **Apps**, **Wardqueue** | Each agent's approval rate and requests, with revoke and restore |
| S8 Setup & connect | Same admin page as S4 | The MCP address, settings for three agents, connection health and **Send test request** |
| Rovo | Rovo Chat, **Ward** | What is waiting, why a request was held, and approve or deny after a confirmation |

Bulk approval skips high-risk requests, which have to be opened one by one.

See [design-spec.md](design-spec.md) for the design rules.
