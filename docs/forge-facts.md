# Forge and Atlassian Platform Facts

Platform rules that shaped Wardqueue, checked against Atlassian's developer documentation on Nov 25, 2026. Read this before changing Forge code, and check the current documentation too, because Preview features change.

## Platform rules

- `rovo:mcp` turns Forge actions into MCP tools. Each app offers its tools at `https://mcp.atlassian.com/forge/<appId>`. Access for outside agents is in Preview.
- The Teamwork Graph API is GraphQL, read-only and in Preview. It **always runs as the current user**, never as the app.
- New apps can't send raw Cypher. Use curated queries, or persisted queries registered ahead of time.
- Curated queries return at most 25 rows per page.
- Teamwork Graph scopes follow `read:graph:<object>:<product>`.

## What this means in Wardqueue

| Rule | How the app handles it |
|---|---|
| Graph queries run as the user | Team ownership is read when a request comes in. The five-minute expiry job never uses the graph |
| The graph may be unavailable | Scoring goes on without the team signal, and the Jira project lead is used as approver |
| An agent signs in with a person's account | That person is recorded as the agent's user, and can't approve its high-risk requests |

## Current setup

| Item | State |
|---|---|
| `rovo:mcp` | On, with four tools |
| A live request from an outside agent | Not confirmed yet |
| Forge KVS | In use. It is the main store |
| Forge SQL | Enabled, tables designed, not used |
| `jira:workflowValidator` | On. A Jira admin has to add it to a workflow |
| `bitbucket:mergeCheck` | Switched off. No Bitbucket workspace is connected |
