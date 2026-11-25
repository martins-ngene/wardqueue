# Wardqueue: Data Contract (v0, DRAFT)

The single source of truth for every resolver (UI ↔ backend) and every Forge action (Rovo / MCP).
**Freeze v1 at the end of M1.** Any change after that is announced in the team channel and recorded here *before* code changes.

## Conventions
- Names: `camelCase` resolver keys; action keys `kebab-case` (match manifest).
- Every response: `{ ok: true, data }` or `{ ok: false, error: { code, message, field? } }`.
- Timestamps: ISO-8601 UTC strings. IDs: strings.

## Resolvers

| Key | Input | Output | Errors | Used by |
|---|---|---|---|---|
| | | | | |

## Actions (Rovo / MCP)

| Key | Input schema | Output | Notes |
|---|---|---|---|
| | | | |

## Changelog
| Version | Date | Change | By |
|---|---|---|---|
| v0 | Nov 25, 2026 | Skeleton created | |
