# Wardqueue Custom UI

The two builds match scripts/manifest.template.yml. The queue resource reads the Jira module key and uses the current issue for the issue panel. Administration runs as a separate resource in Jira settings. Both use the shared bridge client and the types in src/types/contract.ts.

From the repository root, run

```sh
npm ci
npm run verify
npm run build
npm ci --prefix static/queue-ui
npm run build --prefix static/queue-ui
npm ci --prefix static/admin-ui
npm run build --prefix static/admin-ui
```

Both resource directories need their build/index.html before deployment. The UI uses the Forge iframe context for identity and theme. A standalone Vite server cannot supply that context. There is no development bypass for permissions or live data.

## Installation checks

Use the human-reviewed manifest, registered app ID and a Jira development installation. If the resolver context does not include the app ID, configure FORGE_APP_ID for the backend. Run Forge lint before deployment. See HANDSHAKE.md for ownership and deployment steps.

1. Open Wardqueue Policies & Setup in Jira settings. Verify the MCP endpoint and the three snippets. The test request can post a real comment. Use a disposable issue.
2. Simulate a request and check the signals. Apply templates only in a disposable scope because they replace existing rules.
3. Submit a pending request using a connected agent. Compare its ID and payload preview in the global queue and on the linked Jira issue.
4. Check the sponsor restriction on high-risk work. Use a separate authorized approver to review the request. Verify the status from the agent and the audit log.
5. Check the downloaded CSV against the selected date interval. The export endpoint filters dates independently of the timeline's actor, event type and request ID filters.

The public site builds separately with npm ci --prefix site and npm run build --prefix site. Publish site/out. Set NEXT_PUBLIC_FORGE_INSTALL_URL to the distribution link at build time. Without it the installation buttons lead to the setup guide.
