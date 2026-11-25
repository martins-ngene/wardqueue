# Forge & Atlassian platform facts

Verified against Atlassian developer docs on Nov 25, 2026. **Add every spike result from M0 here.** Agents must read this before writing Forge code.

**Important platform facts (checked Nov 25, 2026):**

- `rovo:mcp` turns Forge `action` modules into MCP tools. Each installed app exposes its tools at `https://mcp.atlassian.com/forge/<appId>`. Access for external MCP clients is in Preview.
- The Teamwork Graph API is GraphQL, read-only, and in Preview. It **always runs as the current user** (`api.asUser().requestTeamworkGraph()` in the backend, or `requestTeamworkGraph()` from `@forge/bridge` in the UI). It cannot be called as the app.
- New apps **cannot send raw Cypher**. Use curated queries (no registration, at most 25 rows per page) or persisted Cypher queries (registered ahead of time, then called by key).
- Teamwork Graph scopes follow the pattern `read:graph:<object>:<product>`, for example `read:graph:issue:jira`.


## Spike results (fill in during M0)

| Spike | Result | Date | Who |
|---|---|---|---|
| | | | |
