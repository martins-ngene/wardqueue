# Wardqueue — Marketplace & Devpost Listing Copy

## Tagline
**No AI agent touches production until a human clears the queue.**

## One-Line Summary
Wardqueue gives AI coding agents a context-aware approval gate into Jira — built natively on Atlassian Forge MCP (`rovo:mcp`), Teamwork Graph, and Rovo.

---

## Overview

AI coding agents (Claude Code, Cursor, Rovo Dev, Rovo Studio agents) now act directly inside Jira and Bitbucket: merging pull requests, transitioning work items to Done, resolving incidents, and triggering deployment pipelines. Today teams face an all-or-nothing choice between granting an agent full human permissions or blocking it completely.

**Wardqueue** acts like an automated change-advisory board that runs in seconds and understands live Atlassian context:

1. **Native Forge MCP Entrypoint (`rovo:mcp`):** Agents call `request-action`, `get-request-status`, `list-my-requests`, and `explain-policy` through `https://mcp.atlassian.com/forge/<appId>`.
2. **Explainable Context & Risk Scoring (0–100):** Every request is scored deterministically against 9 live signals — protected target branches (`+25`), open P1/P2 incidents (`+30`), active freeze windows (`+40`), Jira issue priority (`+10`), irreversible operations (`+20`), rolling 20-request agent approval rate (`+10`), Teamwork Graph owning-team membership (`+10`), diff/change size (`+5..+15`), and low-risk operations (`-20`).
3. **Smart Routing & Separation of Duties:** Low-risk requests (`0–29`) auto-execute without slowing developers down. Medium (`30–69`) and High (`70–100`) requests route to the Teamwork Graph service owner or Jira project lead, post an `@mention` on the linked Jira work item, and enforce separation of duties so sponsors cannot self-approve high-risk actions.
4. **Tamper-Evident Snapshots & Idempotent Execution:** Wardqueue hashes every requested payload with SHA-256 at submission, verifies the immutable snapshot before executing, enforces idempotency keys on every write, and records a hash-chained append-only audit trail with one-click CSV export.
5. **Approvers in Jira & Rovo Chat:** Review requests in the Jira Approval Queue, inline on the Jira Issue Panel, or by chatting with **Ward**, the built-in Rovo assistant.

**Not in this version:** no Bitbucket workspace is connected, so Bitbucket merges and pipelines can be scored but not run.

---

## Key Highlights

- **Runs on Atlassian Eligible:** Zero external network egress; 100% hosted on Atlassian Forge storage.
- **Built With:** Atlassian Forge, `rovo:mcp`, Rovo Agent (`rovo:agent`), Teamwork Graph (`asUser` curated GraphQL), Jira Software, Jira Service Management, Custom UI.
