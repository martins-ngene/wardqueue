# Wardqueue: Risk Score and Policies

The code is in `src/policy/`. The score is worked out by fixed rules, with no AI, so the same facts always give the same score. Every reason is saved with the request.

## The nine signals

| Signal | Points | When it applies |
|---|---|---|
| Protected branch | +25 | The target is `main`, `master`, `production`, a release or hotfix branch, or a branch marked as protected |
| Active incident | +30 | A Jira incident with a high priority is open |
| Freeze window | +40 | The request falls inside a freeze window |
| High-priority work item | +10 | The priority is High or Highest, or an equal level such as P1 |
| Hard to undo | +20 | Resolving an incident, or a request marked as force or delete |
| Agent record | +10 | The agent is new, or fewer than 80% of its recent requests were approved |
| Outside the owning team | +10 | The agent's user isn't on the team that owns the work |
| Large change | +5 to +15 | 100 or more changed lines, or 4 or more changed fields |
| Low-risk action | −20 | A comment, an assignment, or a change to labels or links only |

The total stays between 0 and 100.

| Score | Risk | What normally happens |
|---|---|---|
| 0–29 | Low | Runs at once |
| 30–69 | Medium | Waits for one approver |
| 70–100 | High | Waits for the owner or project lead, and the agent's own user can't approve |

A request that a policy blocks is marked **blocked**, whatever its score.

**Example from the tests:** merging into `main` (+25) during a P1 incident (+30), for a high-priority work item (+10), with 900 changed lines (+13), scores 78, which is high.

## Policies

A policy can **allow**, **require approval** or **block**. It applies to everything, to one project or to one repository. It can depend on the action, score, target status, environment, branch, freeze window or open incident.

When several policies match:

1. A block always wins.
2. Then the most specific one wins: repository, then project, then everything.
3. Then require approval wins over allow.

When no policy matches, these defaults apply:

- Resolving an incident needs approval.
- Moving a work item to Done, Closed or Resolved needs approval.
- Merging into a protected branch and starting a production pipeline need approval, and both are blocked during a freeze.
- Everything else follows the score.

## Templates

| Template | In short |
|---|---|
| Strict | Approval from a score of 20, and for every merge, pipeline and incident. Merges, pipelines and status changes are blocked during a freeze |
| Balanced | Approval for protected merges, production pipelines, finishing work and resolving incidents. Merges and pipelines are blocked during a freeze |
| Startup | Work that can be undone runs alone up to a score of 49. Protected merges during an incident need the owner. Production pipelines are blocked during a freeze |

**Test a request** in the admin page shows what would happen to a request without creating it.

## Freeze windows

A freeze window has a start, an end, a reason and a scope. It can repeat each week, for example `WEEKLY:FRI@16:00-MON@08:00`. Times are in UTC.
