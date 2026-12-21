import "@fontsource-variable/dm-sans/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import { createRoot } from "react-dom/client";
import { call, useAction, useQuery } from "../shared/api";
import { App, Shell, Signals, Risk, Message, Status, date, actions, format } from "../shared/ui";
import { useState, useRef, useEffect } from "react";
import { view } from "@forge/bridge";
import type { ListRequestsInput, AuditEventDTO, ListAuditEventsInput } from "../../src/types/contract";

function useTime() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
function duration(ms: number) {
  const min = Math.max(0, Math.floor(ms / 60000));
  return min >= 60 ? Math.floor(min / 60) + "h " + (min % 60) + "m" : min + "m";
}
function Events({ items, open }: { items: AuditEventDTO[]; open?: (id: string) => void }) {
  return (
    <div className="table">
      {items.map((e) => (
        <div className="event" key={e.id}>
          <code>{date(e.at)}</code>
          <small>{format(e.eventType)}</small>
          <details>
            <summary>
              {e.requestId} · {e.actor}
            </summary>
            <pre>{JSON.stringify(e.details, null, 2)}</pre>
          </details>
          {open && <button onClick={() => open(e.requestId)}>View request</button>}
        </div>
      ))}
      {!items.length && <p className="inset">No audit events yet.</p>}
    </div>
  );
}
function Detail({ requestId, close }: { requestId: string; close: () => void }) {
  const q = useQuery("getRequestDetail", { requestId }),
    a = useAction(),
    now = useTime();
  const [note, setNote] = useState(""),
    [deny, setDeny] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const r = q.data?.request;
  const expired = r?.status === "pending" && Date.parse(r.expiresAt) <= now;
  const allowed = q.data?.canCurrentUserDecide && !expired && !a.busy;
  function decide(decision: "approve" | "deny") {
    if (!allowed) return;
    a.run(async () => {
      const { request } = await call("decideRequest", { requestId, decision, note: note.trim() });
      return request.id + " · " + request.status;
    }, q.refresh);
  }
  return (
    <dialog
      ref={dialog}
      aria-label="Request detail"
      onCancel={(e) => {
        e.preventDefault();
        if (!a.busy) close();
      }}
    >
      <div className="stack">
        <div className="between">
          <code>{requestId}</code>
          <button disabled={a.busy} onClick={close}>
            Close
          </button>
        </div>
        <Message text={a.message} />
        {!q.data || !r ? (
          <Status {...q} />
        ) : (
          <>
            <div className="between">
              <b>
                {r.agentDisplayName} · {r.actionType}
              </b>
              <small>{expired ? "expired" : r.status}</small>
            </div>
            <h4>{r.payloadPreview}</h4>
            <p>
              {r.targetRef} · {r.reason}
            </p>
            <p>
              Requested by {r.sponsorAccountId} · Routed to {r.approverTeamName || r.approverAccountId || "—"}
            </p>
            <div className="inset stack">
              <div className="between">
                <b>Risk assessment</b>
                <Risk {...r} />
              </div>
              <progress value={r.riskScore} max="100" />
              <Signals signals={r.signals} />
            </div>
            {r.status === "pending" && (
              <>
                <p>
                  {expired
                    ? "The approval window closed."
                    : duration(Date.parse(r.expiresAt) - now) + " until expiry"}
                </p>
                <label>
                  Decision note
                  <textarea
                    disabled={!allowed}
                    maxLength={1000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <div className="row">
                  {deny ? (
                    <>
                      <button
                        className="danger"
                        disabled={!allowed || !note.trim()}
                        onClick={() => decide("deny")}
                      >
                        Confirm denial with reason
                      </button>
                      <button onClick={() => setDeny(false)}>Cancel</button>
                    </>
                  ) : (
                    <>
                      <button disabled={!allowed} className="primary" onClick={() => decide("approve")}>
                        Approve and execute
                      </button>
                      <button disabled={!allowed} onClick={() => setDeny(true)}>
                        Deny request
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
            {!q.data.canCurrentUserDecide && <p>{q.data.cannotDecideReason}</p>}
            {r.decisionNote && <p>Decision note · {r.decisionNote}</p>}
            {r.executionResult && (
              <div className="inset">
                <b>Execution result</b>
                <pre>{JSON.stringify(r.executionResult, null, 2)}</pre>
              </div>
            )}
            {r.status === "failed" && (r.retryCount ?? 0) < 1 && (
              <button
                disabled={a.busy}
                onClick={() =>
                  a.run(async () => {
                    const { request } = await call("retryFailedExecution", { requestId });
                    return request.status;
                  }, q.refresh)
                }
              >
                Retry execution once
              </button>
            )}
            <h5>Audit trail</h5>
            <Events items={q.data.auditTrail} />
          </>
        )}
      </div>
    </dialog>
  );
}

function Pages({ cursor, next }: { cursor?: string; next: (cursor?: string) => void }) {
  return (
    <div className="row">
      <button onClick={() => next()}>First page</button>
      {cursor && <button onClick={() => next(cursor)}>Next page →</button>}
    </div>
  );
}
function Queue({ agentId }: { agentId?: string }) {
  const [filter, set] = useState<ListRequestsInput>({ tab: agentId ? "all" : "mine", agentId, limit: 25 });
  const q = useQuery("listRequests", filter),
    agents = useQuery("listAgents", {}),
    a = useAction();
  const [ids, select] = useState<string[]>([]),
    [id, open] = useState("");
  const now = useTime();
  function change(patch: Partial<ListRequestsInput>) {
    select([]);
    set({ ...filter, cursor: undefined, ...patch });
  }
  const counts = q.data?.counts,
    first = q.data?.items.find((r) => r.status === "pending");
  return (
    <>
      <p>Review what agents want to do, why it’s risky, and who needs to clear it.</p>
      <div className="grid3 stats">
        {[
          ["NEEDS MY APPROVAL", counts?.mine, "Routed to you"],
          ["ALL PENDING", counts?.pending, "Across this workspace"],
          [
            "APPROVAL WINDOW",
            first ? duration(Date.parse(first.expiresAt) - Date.parse(first.createdAt)) : "—",
            "First pending request",
          ],
        ].map(([label, value, desc]) => (
          <div className="panel" key={label}>
            <code>{label}</code>
            <h3>{value ?? "—"}</h3>
            {desc}
          </div>
        ))}
      </div>
      <div className="between">
        <div className="row">
          {(["mine", "pending", "history", "all"] as const).map((tab, i) => (
            <button
              key={tab}
              disabled={a.busy}
              className={filter.tab === tab ? "primary" : ""}
              onClick={() => change({ tab })}
            >
              {["Needs my approval", "All pending", "History", "All requests"][i]}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            select([]);
            q.refresh();
          }}
        >
          Refresh
        </button>
      </div>
      <div className="row">
        <select
          aria-label="Risk"
          value={filter.riskBand || ""}
          onChange={(e) =>
            change({ riskBand: (e.target.value as ListRequestsInput["riskBand"]) || undefined })
          }
        >
          <option value="">Risk · All</option>
          {["low", "medium", "high", "blocked"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Agent"
          value={filter.agentId || ""}
          onChange={(e) => change({ agentId: e.target.value || undefined })}
        >
          <option value="">Agent · All</option>
          {agents.data?.agents.map((x) => (
            <option key={x.agentId} value={x.agentId}>
              {x.displayName}
            </option>
          ))}
        </select>
        <select
          aria-label="Action"
          onChange={(e) =>
            change({ actionType: (e.target.value as ListRequestsInput["actionType"]) || undefined })
          }
        >
          <option value="">Action · All</option>
          {actions.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <button
          disabled={!ids.length || a.busy}
          onClick={() =>
            a.run(
              async () => {
                const res = await call("bulkApproveLowRisk", { requestIds: ids });
                return [
                  res.approvedIds.length + " approved",
                  ...res.skipped.map((s) => s.id + " · " + s.reason),
                ].join(" / ");
              },
              () => {
                select([]);
                q.refresh();
              },
            )
          }
        >
          Bulk approve ({ids.length})
        </button>
      </div>
      <Message text={a.message || agents.error || ""} />
      {!q.data ? (
        <Status {...q} />
      ) : (
        <>
          {!q.data.items.length ? (
            <div className="panel state stack">
              {counts?.pending || filter.tab === "history"
                ? "No requests match this view."
                : "No agents have asked for anything yet. Connect one in Setup."}
            </div>
          ) : (
            <div className="table">
              <table>
                <thead>
                  <tr>
                    {["ID", "Agent", "Action", "Target", "Risk", "Age / SLA left", "Approver", "Status"].map(
                      (x) => (
                        <th key={x}>{x}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((r) => {
                    const remaining = Date.parse(r.expiresAt) - now;
                    return (
                      <tr key={r.id}>
                        <td data-label="ID">
                          <span className="row">
                            {r.riskBand === "low" &&
                              r.riskScore < 30 &&
                              r.status === "pending" &&
                              remaining > 0 && (
                                <input
                                  aria-label={"Select " + r.id}
                                  type="checkbox"
                                  checked={ids.includes(r.id)}
                                  disabled={a.busy}
                                  onChange={(e) =>
                                    select(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))
                                  }
                                />
                              )}
                            <button onClick={() => open(r.id)}>{r.id}</button>
                          </span>
                        </td>
                        <td data-label="Agent">{r.agentDisplayName}</td>
                        <td data-label="Action">
                          <b>{r.payloadPreview}</b>
                        </td>
                        <td data-label="Target">{r.targetRef}</td>
                        <td data-label="Risk">
                          <Risk {...r} />
                        </td>
                        <td data-label="Age / SLA">
                          {duration(now - Date.parse(r.createdAt))} /{" "}
                          {r.status === "pending" ? (remaining > 0 ? duration(remaining) : "Expired") : "—"}
                        </td>
                        <td data-label="Approver">{r.approverTeamName || r.approverAccountId || "—"}</td>
                        <td data-label="Status">{format(r.status)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {(filter.cursor || q.data.nextCursor) && (
            <Pages cursor={q.data.nextCursor ?? undefined} next={(cursor) => change({ cursor })} />
          )}
        </>
      )}
      {id && (
        <Detail
          requestId={id}
          close={() => {
            open("");
            select([]);
            q.refresh();
          }}
        />
      )}
    </>
  );
}
function Issue({ issueKey }: { issueKey: string }) {
  const q = useQuery("listIssueRequests", { issueKey }),
    [id, open] = useState("");
  return (
    <main className="sheet stack">
      <div className="between">
        <h4>Agent requests · {issueKey}</h4>
        <button onClick={q.refresh}>Refresh</button>
      </div>
      {!q.data ? (
        <Status {...q} />
      ) : q.data.items.length ? (
        q.data.items.map((r) => (
          <div className="panel stack" key={r.id}>
            <div className="between">
              {r.id} · {r.agentDisplayName}
              <Risk {...r} />
            </div>
            <b>{r.payloadPreview}</b>
            <div className="between">
              {r.status}
              <button onClick={() => open(r.id)}>
                {r.status === "pending" ? "Review request" : "View details"}
              </button>
            </div>
          </div>
        ))
      ) : (
        "No requests linked to this work item."
      )}
      {id && (
        <Detail
          requestId={id}
          close={() => {
            open("");
            q.refresh();
          }}
        />
      )}
    </main>
  );
}
function Directory({ show }: { show: (id: string) => void }) {
  const q = useQuery("listAgents", {}),
    a = useAction();
  return (
    <>
      <Message text={a.message} />
      {!q.data ? (
        <Status {...q} />
      ) : !q.data.agents.length ? (
        "No connected agents. Open Setup & connect in Jira administration."
      ) : (
        <div className="grid3">
          {q.data.agents.map((r) => (
            <div className="panel stack" key={r.agentId}>
              <small>{r.revoked ? "REVOKED" : "CONNECTED"}</small>
              <h4>{r.displayName}</h4>
              {r.client} · Sponsored by {r.sponsorAccountId}
              <hr />
              <code>APPROVAL RATE</code>
              <h3>{Math.round(100 * r.approvalRate)}%</h3>
              {r.totalRequests} requests · Last seen {date(r.lastSeenAt)}
              <div className="row">
                <button onClick={() => show(r.agentId)}>View requests</button>
                <button
                  disabled={a.busy}
                  onClick={() =>
                    a.run(async () => {
                      await call("revokeAgent", { agentId: r.agentId, revoked: !r.revoked });
                    }, q.refresh)
                  }
                >
                  {r.revoked ? "Restore access" : "Revoke"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Audit() {
  const [filter, set] = useState<ListAuditEventsInput>({}),
    [id, open] = useState("");
  const q = useQuery("listAuditEvents", filter),
    a = useAction();
  return (
    <>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const get = (k: string) => String(data.get(k) || "").trim() || undefined;
          set({
            requestId: get("requestId"),
            actor: get("actor"),
            eventType: get("eventType"),
            from: get("from") && get("from") + "T00:00:00.000Z",
            to: get("to") && get("to") + "T23:59:59.999Z",
          });
        }}
      >
        {["requestId", "actor", "eventType", "from", "to"].map((x, i) => (
          <label key={x}>
            {["Request ID", "Actor", "Event type", "From (UTC)", "To (UTC)"][i]}
            <input name={x} type={i > 2 ? "date" : "text"} />
          </label>
        ))}
        <button>Apply filters</button>
      </form>
      <button
        disabled={a.busy}
        onClick={() =>
          a.run(async () => {
            const { csv, filename, rowCount } = await call("exportAuditCsv", {
              from: filter.from,
              to: filter.to,
            });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
            link.download = filename;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            return rowCount + " events exported";
          })
        }
      >
        Export date range as CSV ↓
      </button>
      <Message text={a.message} />
      {!q.data ? (
        <Status {...q} />
      ) : (
        <>
          <Events items={q.data.items} open={open} />
          {(filter.cursor || q.data.nextCursor) && (
            <Pages cursor={q.data.nextCursor ?? undefined} next={(cursor) => set({ ...filter, cursor })} />
          )}
        </>
      )}
      {id && (
        <Detail
          requestId={id}
          close={() => {
            open("");
            q.refresh();
          }}
        />
      )}
    </>
  );
}
function Dashboard() {
  const tabs = ["Approval queue", "Audit log", "Agent directory"];
  const [tab, set] = useState(tabs[0]),
    [agent, filter] = useState("");
  return (
    <Shell
      tabs={tabs}
      current={tab}
      onSelect={(x) => {
        filter("");
        set(x);
      }}
    >
      {tab === tabs[0] ? (
        <Queue key={agent} agentId={agent || undefined} />
      ) : tab === tabs[1] ? (
        <Audit />
      ) : (
        <Directory
          show={(id) => {
            filter(id);
            set(tabs[0]);
          }}
        />
      )}
    </Shell>
  );
}
const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<p>Loading Wardqueue…</p>);
  try {
    const ctx = await view.getContext();
    const issueKey = ctx.extension?.issue?.key;
    root.render(
      <App>
        {ctx.moduleKey === "issue-requests" ? (
          issueKey ? (
            <Issue issueKey={issueKey} />
          ) : (
            <p>Open Wardqueue on a Jira issue to review its requests.</p>
          )
        ) : (
          <Dashboard />
        )}
      </App>,
    );
  } catch {
    root.render(<button onClick={start}>Couldn’t open Jira context. Retry</button>);
  }
}
start();
