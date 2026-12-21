import "@fontsource-variable/dm-sans/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import { createRoot } from "react-dom/client";
import { call, useAction, useQuery } from "../shared/api";
import { App, Shell, Signals, Risk, Message, Status, date, actions, format } from "../shared/ui";
import { useState, type FormEvent } from "react";
import type {
  PolicyTemplateName,
  PolicyDTO,
  FreezeWindowDTO,
  ActionType,
  SimulateRequestOutput,
  GetSetupConfigOutput,
} from "../../src/types/contract";
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) || "").trim();
}
function Scope({ value = "global" }: { value?: string }) {
  return (
    <label>
      Scope
      <input
        required
        name="scope"
        defaultValue={value}
        pattern="global|project:[A-Z][A-Z0-9_]*|repo:.+"
        title="global, project:KEY or repo:workspace/repository"
      />
    </label>
  );
}
function Action({ value, all = false }: { value?: string; all?: boolean }) {
  return (
    <label>
      Agent action
      <select name="actionType" defaultValue={value}>
        {all && <option value="*">All actions</option>}
        {actions.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function Buttons({ busy, cancel, label }: { busy: boolean; cancel: () => void; label: string }) {
  return (
    <div className="row">
      <button disabled={busy} className="primary">
        {label}
      </button>
      <button disabled={busy} type="button" onClick={cancel}>
        Cancel
      </button>
    </div>
  );
}
function object(text: string) {
  let value;
  try {
    value = JSON.parse(text || "{}");
  } catch {
    throw Error("Enter a valid JSON object.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Enter a JSON object.");
  return value as Record<string, unknown>;
}
function Simulation({ cancel }: { cancel: () => void }) {
  const [result, set] = useState<SimulateRequestOutput>(),
    a = useAction();
  return (
    <div className="split">
      <form
        className="panel stack"
        onChange={() => set(undefined)}
        onSubmit={(e) => {
          const f = fields(e);
          a.run(async () => {
            set(
              await call("simulateRequest", {
                actionType: f("actionType") as ActionType,
                targetRef: f("targetRef"),
                relatedIssueKey: f("issue") || undefined,
                agentId: f("agent") || undefined,
                payload: object(f("payload")),
              }),
            );
          });
        }}
      >
        <code>SIMULATION INPUT</code>
        <h4>Test a request</h4>Use the current workspace policies and context. No action will run.
        <Action />
        <label>
          Issue key or repository target
          <input name="targetRef" required />
        </label>
        <label>
          Related issue key
          <input name="issue" />
        </label>
        <label>
          Agent ID
          <input name="agent" />
        </label>
        <label>
          Action payload (JSON)
          <textarea rows={4} name="payload" defaultValue="{}" />
        </label>
        <Message text={a.message} />
        <Buttons busy={a.busy} cancel={cancel} label="Run simulation" />
      </form>
      <div className="panel stack">
        <code>DRY-RUN RESULT</code>
        {result ? (
          <>
            <h4>{format(result.projectedStatus)}</h4>
            <Risk {...result} />
            <Signals signals={result.signals} />
            <hr />
            Matched rule · {result.matchedPolicy?.name || "No matching rule"}
            <p>Approver · {result.routedApprover || "—"}</p>
          </>
        ) : a.busy ? (
          "Evaluating…"
        ) : (
          "Run a simulation to see the projected outcome."
        )}
      </div>
    </div>
  );
}
const flags = {
  duringFreeze: "Freeze window is active",
  productionOnly: "Production environment",
  protectedBranchOnly: "Protected branch",
  duringActiveIncident: "Active incident",
};
function Editor({ item, done, cancel }: { item?: PolicyDTO; done: () => void; cancel: () => void }) {
  const a = useAction(),
    [strategy, set] = useState(item?.approverStrategy || "owner");
  const extra = Object.fromEntries(Object.entries(item?.conditions || {}).filter(([key]) => !(key in flags)));
  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        const f = fields(e);
        a.run(async () => {
          const conditions = object(f("conditions"));
          for (const key of Object.keys(flags)) {
            delete conditions[key];
            if (f(key)) conditions[key] = true;
          }
          await call("savePolicy", {
            policy: {
              id: item?.id,
              name: f("name"),
              scope: f("scope"),
              actionType: f("actionType") as PolicyDTO["actionType"],
              effect: f("effect") as PolicyDTO["effect"],
              conditions,
              enabled: !!f("enabled"),
              approverStrategy: strategy,
              namedApproverAccountId: strategy === "named" ? f("named") : undefined,
              approvalThreshold: f("threshold") ? Number(f("threshold")) : undefined,
            },
          });
          done();
        });
      }}
    >
      <code>RULE BUILDER</code>
      <h4>{item ? "Edit" : "Add"} policy rule</h4>
      <div className="fields">
        <label>
          Rule name
          <input required maxLength={200} name="name" defaultValue={item?.name} />
        </label>
        <Scope value={item?.scope} />
        <Action all value={item?.actionType} />
        <label>
          Effect
          <select name="effect" defaultValue={item?.effect || "require_approval"}>
            <option value="require_approval">Require approval</option>
            <option value="deny">Block request</option>
            <option value="allow">Allow</option>
          </select>
        </label>
        <label>
          Approver
          <select value={strategy} onChange={(e) => set(e.target.value as PolicyDTO["approverStrategy"])}>
            <option value="owner">Owner</option>
            <option value="project_lead">Project lead</option>
            <option value="named">Named approver</option>
          </select>
        </label>
        {strategy === "named" && (
          <label>
            Approver account ID
            <input required name="named" defaultValue={item?.namedApproverAccountId} />
          </label>
        )}
        <label>
          Approval threshold
          <input type="number" min="0" max="100" name="threshold" defaultValue={item?.approvalThreshold} />
        </label>
        {Object.entries(flags).map(([key, label]) => (
          <label className="row" key={key}>
            <input name={key} type="checkbox" defaultChecked={item?.conditions[key] === true} />
            {label}
          </label>
        ))}
      </div>
      <label>
        Additional conditions (JSON)
        <textarea name="conditions" defaultValue={JSON.stringify(extra, null, 2)} />
      </label>
      <label className="row">
        <input type="checkbox" name="enabled" defaultChecked={item?.enabled ?? true} />
        Enabled
      </label>
      <Message text={a.message} />
      <Buttons busy={a.busy} cancel={cancel} label="Save rule" />
    </form>
  );
}
function Policies() {
  const q = useQuery("listPolicies", {}),
    a = useAction();
  const [editing, set] = useState<PolicyDTO | "new" | "test">(),
    [template, choose] = useState<PolicyTemplateName>(),
    [remove, confirm] = useState("");
  const cancel = () => set(undefined);
  if (editing === "test") return <Simulation cancel={cancel} />;
  if (editing)
    return (
      <Editor
        item={editing === "new" ? undefined : editing}
        cancel={cancel}
        done={() => {
          cancel();
          q.refresh();
        }}
      />
    );
  return (
    <>
      <div className="between">
        Control what runs automatically, what needs review, and what gets blocked.
        <div className="row">
          <button onClick={() => set("test")}>Test a request</button>
          <button className="primary" onClick={() => set("new")}>
            Add rule ＋
          </button>
        </div>
      </div>
      <div className="grid3">
        {(["strict", "balanced", "startup"] as const).map((t, i) => (
          <div key={t} className="panel stack">
            <h5>{t[0].toUpperCase() + t.slice(1)}</h5>
            {
              [
                "Require more review for sensitive changes.",
                "Let routine work run and review production changes.",
                "Keep routine changes moving with fewer approval gates.",
              ][i]
            }
            <button disabled={!q.data || a.busy} onClick={() => choose(t)}>
              Apply {t} template…
            </button>
          </div>
        ))}
      </div>
      {template && (
        <form
          className="inset stack"
          onSubmit={(e) => {
            const f = fields(e);
            a.run(async () => {
              const res = await call("applyPolicyTemplate", { template, scope: f("scope") });
              choose(undefined);
              return res.policies.length + " policies applied.";
            }, q.refresh);
          }}
        >
          <b>Replace every rule in the selected scope with the {template} template?</b>
          <Scope />
          <Buttons busy={a.busy} label="Replace policies" cancel={() => choose(undefined)} />
        </form>
      )}
      <Message text={a.message} />
      {!q.data ? (
        <Status {...q} />
      ) : !q.data.policies.length ? (
        "No rules yet. Add a rule or apply a template."
      ) : (
        <div className="table">
          <table>
            <thead>
              <tr>
                {["Rule", "Scope", "Action", "Conditions", "Effect", "Manage"].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.policies.map((p) => (
                <tr key={p.id}>
                  <td data-label="Rule">
                    {p.name}
                    {!p.enabled && " (disabled)"}
                  </td>
                  <td data-label="Scope">{p.scope}</td>
                  <td data-label="Action">{p.actionType}</td>
                  <td data-label="Conditions">
                    <code>{JSON.stringify(p.conditions)}</code>
                  </td>
                  <td data-label="Effect">
                    <small className={p.effect === "deny" ? "neutral" : p.effect === "allow" ? "" : "MEDIUM"}>
                      {format(p.effect)}
                    </small>
                  </td>
                  <td data-label="Manage">
                    <div className="row">
                      <button onClick={() => set(p)}>Edit</button>
                      {remove === p.id ? (
                        <>
                          <button
                            disabled={a.busy}
                            className="danger"
                            onClick={() =>
                              a.run(async () => {
                                await call("deletePolicy", { policyId: p.id });
                                confirm("");
                              }, q.refresh)
                            }
                          >
                            Confirm delete
                          </button>
                          <button onClick={() => confirm("")}>Cancel</button>
                        </>
                      ) : (
                        <button onClick={() => confirm(p.id)}>Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
function weekday(d: Date) {
  return days[d.getUTCDay()];
}
function calendarHit(w: FreezeWindowDTO, day: Date) {
  const ms = day.getTime();
  if (ms < Date.parse(w.endsAt) && ms + 86400000 > Date.parse(w.startsAt)) return true;
  const match = w.recurrenceCronOrRule
    ?.toUpperCase()
    .match(/^(?:WEEKLY:)?([A-Z]{3})[ @]+(\d+:\d+)\s*(?:-|TO)\s*([A-Z]{3})[ @]+(\d+:\d+)/);
  if (!match) return false;
  const [, from, start, to, end] = match;
  const span = (days.indexOf(to) - days.indexOf(from) + 7) % 7,
    offset = (day.getUTCDay() - days.indexOf(from) + 7) % 7;
  if (!span && start >= end) return true;
  return offset < span || (offset === span && end !== "00:00");
}
function Calendar({ windows }: { windows: FreezeWindowDTO[] }) {
  const [month, set] = useState(new Date());
  const first = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  function shift(step: number) {
    return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + step, 1));
  }
  return (
    <div className="panel stack">
      <div className="between">
        <h5>{first.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" })}</h5>
        <div className="row">
          <button aria-label="Previous month" onClick={() => set(shift(-1))}>
            ‹
          </button>
          <button aria-label="Next month" onClick={() => set(shift(1))}>
            ›
          </button>
        </div>
      </div>
      <div className="calendar">
        {[...days.slice(1), days[0]].map((x) => (
          <code key={x}>{x}</code>
        ))}
        {Array.from({ length: (+shift(1) - +first) / 86400000 }, (_, i) => {
          const d = new Date(+first + i * 86400000),
            hits = windows.filter((w) => calendarHit(w, d));
          return (
            <code
              key={i}
              style={i ? {} : { gridColumn: ((first.getUTCDay() + 6) % 7) + 1 }}
              title={hits.map((x) => x.reason).join(", ")}
              className={hits.length ? "highlight" : ""}
            >
              {i + 1}
              {hits.length ? "•" : ""}
            </code>
          );
        })}
      </div>
      <small>• FREEZE WINDOW · UTC</small>
    </div>
  );
}
function Freezes() {
  const q = useQuery("listFreezeWindows", {}),
    a = useAction();
  const [editing, set] = useState<FreezeWindowDTO | "new">(),
    [remove, confirm] = useState("");
  const item = editing === "new" ? undefined : editing;
  if (editing)
    return (
      <form
        className="panel stack"
        onSubmit={(e) => {
          const f = fields(e);
          a.run(async () => {
            const start = new Date(f("start") + "Z"),
              end = new Date(f("end") + "Z");
            if (!(start < end)) throw Error("End must follow start.");
            if (f("weekly") && +end - +start >= 604800000)
              throw Error("A weekly window must be shorter than seven days.");
            const stamp = (d: Date) => weekday(d) + "@" + d.toISOString().slice(11, 16);
            await call("saveFreezeWindow", {
              window: {
                id: item?.id,
                scope: f("scope"),
                reason: f("reason"),
                startsAt: start.toISOString(),
                endsAt: end.toISOString(),
                recurrenceCronOrRule: f("weekly") ? "WEEKLY:" + stamp(start) + "-" + stamp(end) : undefined,
              },
            });
            set(undefined);
            q.refresh();
            return "Freeze window saved.";
          });
        }}
      >
        <code>WINDOW SETTINGS</code>
        <h4>Schedule a change freeze</h4>
        <div className="fields">
          <Scope value={item?.scope} />
          <label className="row">
            <input type="checkbox" name="weekly" defaultChecked={!!item?.recurrenceCronOrRule} />
            Repeat weekly at these UTC times
          </label>
          <label>
            Starts (UTC)
            <input type="datetime-local" name="start" required defaultValue={item?.startsAt.slice(0, 16)} />
          </label>
          <label>
            Ends (UTC)
            <input type="datetime-local" name="end" required defaultValue={item?.endsAt.slice(0, 16)} />
          </label>
        </div>
        <label>
          Reason shown to agents
          <textarea required name="reason" maxLength={500} defaultValue={item?.reason} />
        </label>
        <Message text={a.message} />
        <Buttons busy={a.busy} label="Save freeze window" cancel={() => set(undefined)} />
      </form>
    );
  return (
    <>
      <div className="between">
        <small>TIME ZONE · UTC</small>
        <button className="primary" onClick={() => set("new")}>
          New freeze window ＋
        </button>
      </div>
      <Message text={a.message} />
      {!q.data ? (
        <Status {...q} />
      ) : (
        <div className="split">
          <div className="panel stack">
            <h4>Schedule</h4>
            {!q.data.windows.length && "No freezes scheduled."}
            {q.data.windows.map((w) => (
              <div className="inset stack" key={w.id}>
                <h5>{w.scope}</h5>
                <code>
                  {w.startsAt} → {w.endsAt}
                </code>
                {w.recurrenceCronOrRule && <small>{w.recurrenceCronOrRule}</small>}
                {w.reason}
                <div className="row">
                  <button onClick={() => set(w)}>Edit window</button>
                  {remove === w.id ? (
                    <>
                      <button
                        disabled={a.busy}
                        className="danger"
                        onClick={() =>
                          a.run(async () => {
                            await call("deleteFreezeWindow", { windowId: w.id });
                            confirm("");
                          }, q.refresh)
                        }
                      >
                        Confirm delete
                      </button>
                      <button onClick={() => confirm("")}>Cancel</button>
                    </>
                  ) : (
                    <button onClick={() => confirm(w.id)}>Delete</button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Calendar windows={q.data.windows} />
        </div>
      )}
    </>
  );
}
function Setup() {
  const q = useQuery("getSetupConfig", {}),
    a = useAction();
  const [client, set] = useState<keyof GetSetupConfigOutput["snippets"]>("claudeCode");
  if (!q.data) return <Status {...q} />;
  const { mcpEndpointUrl: url, snippets, lastPingAt } = q.data;
  if (url.includes("<"))
    return (
      <Status
        error="The Forge app ID is missing. Configure FORGE_APP_ID before connecting a client."
        refresh={q.refresh}
      />
    );
  function copy(text: string) {
    a.run(async () => {
      await navigator.clipboard.writeText(text);
      return "Copied.";
    });
  }
  return (
    <>
      <Message text={a.message} />
      <div className="split setup">
        <div className="panel stack">
          <code>01 / ENDPOINT</code>
          <h4>Atlassian MCP endpoint</h4>Copy the shared endpoint for this Forge installation into your MCP
          client.
          <div className="inset between">
            <code>{url}</code>
            <button onClick={() => copy(url)}>Copy URL</button>
          </div>
        </div>
        <form
          className="panel stack"
          onSubmit={(e) => {
            const f = fields(e);
            a.run(async () => {
              const { request } = await call("sendSetupTestRequest", { issueKey: f("key").toUpperCase() });
              return request.id + " · " + request.status + " · " + request.payloadPreview;
            }, q.refresh);
          }}
        >
          <code>CONNECTION HEALTH</code>
          <h4>{lastPingAt ? "Last ping" : "Ready to test"}</h4>
          {lastPingAt && date(lastPingAt)}
          <label>
            Jira issue key
            <input required name="key" />
          </label>
          This test requests a real comment on the issue and may post it immediately.
          <button className="primary" disabled={a.busy}>
            Send test request
          </button>
        </form>
      </div>
      <div className="panel stack">
        <code>02 / CLIENT</code>
        <h4>Configure your agent</h4>
        <div className="row">
          {(["claudeCode", "cursor", "rovoDev"] as const).map((x, i) => (
            <button key={x} className={x === client ? "primary" : ""} onClick={() => set(x)}>
              {["Claude Code", "Cursor", "Rovo Dev"][i]}
            </button>
          ))}
        </div>
        <pre className="inset">{snippets[client]}</pre>
        <button onClick={() => copy(snippets[client])}>Copy configuration</button>
      </div>
    </>
  );
}
function Admin() {
  const tabs = ["Policies", "Freeze windows", "Setup & connect"];
  const [tab, set] = useState(tabs[0]);
  return (
    <Shell tabs={tabs} current={tab} onSelect={set}>
      {tab === tabs[0] ? <Policies /> : tab === tabs[1] ? <Freezes /> : <Setup />}
    </Shell>
  );
}
createRoot(document.getElementById("root")!).render(
  <App>
    <Admin />
  </App>,
);
