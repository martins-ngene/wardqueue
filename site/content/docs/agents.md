# Connecting AI Coding Agents (`/docs/agents`)

Wardqueue exposes its approval gate through Atlassian Forge's native `rovo:mcp` module. Any Model Context Protocol (MCP) client or Rovo agent can invoke Wardqueue tools using your installation's endpoint URL from **Jira Settings → Apps → Wardqueue Policies & Setup → Setup & Connect**.

Replace `<your-app-id>` below with the App UUID shown on your Setup & Connect page.

---

## Claude Code

Run the following command in your terminal:

```bash
claude mcp add --transport http wardqueue https://mcp.atlassian.com/forge/<your-app-id>
```

When Claude Code connects for the first time, complete the Atlassian OAuth prompt in your browser. Your Atlassian user account is recorded as the **agent sponsor**.

---

## Cursor

Add `wardqueue` to `.cursor/mcp.json` in your repository or `~/.cursor/mcp.json` globally:

```json
{
  "mcpServers": {
    "wardqueue": {
      "url": "https://mcp.atlassian.com/forge/<your-app-id>"
    }
  }
}
```

---

## Rovo Dev CLI

Add the Wardqueue MCP server entry to your Rovo Dev configuration:

```json
{
  "mcp": {
    "servers": {
      "wardqueue": {
        "transport": "http",
        "url": "https://mcp.atlassian.com/forge/<your-app-id>"
      }
    }
  }
}
```

---

## Rovo Studio Agents & the Built-in "Ward" Assistant

- **Rovo Studio Agents:** Custom Rovo Studio agents in your Atlassian site can attach Wardqueue's Forge actions (`request-action`, `get-request-status`, `list-my-requests`, `explain-policy`) directly as agent tools without external configuration.
- **Ward (Approver Copilot):** Open Rovo Chat inside Jira and select **Ward** to ask:
  - *"What's waiting for my approval?"*
  - *"Why was WQ-17 blocked?"*
  - *"Approve WQ-17"* (Ward always presents the action preview and risk breakdown and waits for your explicit confirmation before executing).

---

## Available MCP Tools

| Tool | Purpose |
|---|---|
| `request-action` | Submit a Jira, JSM, or Bitbucket action (`jira.comment`, `jira.update_fields`, `jira.transition`, `jira.assign`, `bitbucket.merge_pr`, `bitbucket.trigger_pipeline`, `jsm.resolve_incident`) with a reason and `idempotencyKey`. |
| `get-request-status` | Poll a queued request (`WQ-<n>`) every `retryAfterSeconds` (default `60s`) until `executed`, `denied`, `expired`, or `failed`. |
| `list-my-requests` | List recent requests submitted under your Atlassian sponsor account. |
| `explain-policy` | Dry-run any action and payload without side effects to inspect the projected risk score, contributing signals, and required approver strategy. |

**Not in this version:** no Bitbucket workspace is connected, so Bitbucket merges and pipelines can be scored but not run.
