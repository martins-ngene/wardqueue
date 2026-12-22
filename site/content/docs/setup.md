# Setup & Quickstart (`/docs/setup`)

**No AI agent touches production until a human clears the queue.**

Wardqueue runs directly inside your Atlassian workspace on Atlassian Forge with zero external data egress. Follow these three steps to install Wardqueue, connect your first coding agent, and activate your first policy.

---

## 1. Install Wardqueue on Your Atlassian Site

1. Open the Wardqueue installation link from your workspace administrator or Atlassian Developer Console distribution link.
2. Select the target Atlassian Cloud site where **Jira** (and optionally **Jira Service Management**) is connected.
3. Review the requested least-privilege Forge scopes and confirm installation.
4. Once installed, open **Jira Settings → Apps → Wardqueue Policies & Setup** (`S8 Setup & Connect`).

---

## 2. Connect Your First Coding Agent

1. On the **Setup & Connect** tab, copy your workspace-specific Atlassian Forge MCP endpoint URL:
   ```text
   https://mcp.atlassian.com/forge/<your-app-id>
   ```
2. Add the endpoint to Claude Code, Cursor, Rovo Dev CLI, or a Rovo Studio agent using the snippets in [`/docs/agents`](/docs/agents).
3. Sign in with your Atlassian user account when prompted by your MCP client. Your Atlassian account becomes the **agent sponsor** for requests submitted over that connection.
4. Click **Send test request** on the Setup page (or ask your agent to call `explain-policy` on a sample Jira work item) to confirm end-to-end connectivity.

---

## 3. Activate Your First Policy Template

1. Switch to **Jira Settings → Apps → Wardqueue Policies & Setup → Policies** (`S4`).
2. Pick one of the three built-in templates for your project or global workspace:
   - **Balanced (Recommended):** Auto-allows low-risk comments and routine updates (`score 0–29`), requires human approval for protected-branch PR merges, production pipelines, incident resolution, and completions (`Done`/`Closed`), and blocks risky merges or deploys during active freeze windows.
   - **Strict:** Requires owner or project lead approval for all merges, pipeline triggers, and actions scoring `20+`, and blocks changes during freeze windows.
   - **Startup:** Keeps routine engineering velocity fast up to `score 49` while gating protected merges during active incidents and blocking production pipeline triggers during freeze windows.

   **Not in this version:** no Bitbucket workspace is connected, so Bitbucket merges and pipelines can be scored but not run.
3. Use the **Test a request** simulator on the Policies screen to preview how any candidate action will score against live workspace context before an agent runs it.
