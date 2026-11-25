# Wardqueue: Risk Model


The score is deterministic and explainable: the sum of the weighted signals, capped at 100. Every signal is stored with its evidence link, so approvers can see exactly why a request scored what it did.

| Signal | Source | Weight | Example |
|---|---|---|---|
| Target is a protected branch (main/release) | Request payload, repo settings | +25 | Merge to `main` |
| Active P1/P2 incident on the same service or team | JSM / Jira incident issues | +30 | INC-88 open, P1 |
| Inside a freeze window | Wardqueue freeze windows | +40 (or deny via policy) | Friday 16:00 – Monday 08:00 |
| Work item priority Highest/High | Jira | +10 | PAY-231 is High |
| Action is irreversible (delete, force-push, resolve incident) | Action type | +20 | `jira.delete_issue` |
| Agent approval rate below 80% (last 20 requests) | Agent profile | +10 | New or unreliable agent |
| Requester is not on the owning team | Teamwork Graph (team membership) | +10 | Agent sponsor outside the team |
| Large change (diff size or many fields changed) | Payload | +5 to +15 | 1,200-line PR |
| Low-risk action type (comment, label, link) | Action type | −20 | Add a comment |

**Bands:** 0–29 = auto-allow; 30–69 = approval by 1 approver; 70–100 = approval by the owner or project lead; any policy `deny` = blocked, whatever the score.

