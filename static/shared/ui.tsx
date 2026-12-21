import { router, view } from "@forge/bridge";
import { token } from "@atlaskit/tokens";
import { useEffect, useState, type ReactNode } from "react";
import type { RiskSignalDTO } from "../../src/types/contract";
import "./style.css";
export const actions = [
  "jira.comment",
  "jira.update_fields",
  "jira.transition",
  "jira.assign",
  "bitbucket.merge_pr",
  "bitbucket.trigger_pipeline",
  "jsm.resolve_incident",
];
export const format = (s: string) => s.replaceAll("_", " ");
export const date = (s: string) => new Date(s).toLocaleString();
export function Status({ error, refresh }: { error?: string; refresh: () => void }) {
  return (
    <div className="panel stack" role="status">
      {error || "Loading…"}
      {error && <button onClick={refresh}>Retry</button>}
    </div>
  );
}
export function Message({ text }: { text: string }) {
  return text ? (
    <p role="status" className="inset">
      {text}
    </p>
  ) : null;
}
export function Risk({ riskBand, riskScore }: { riskBand: string; riskScore: number }) {
  return (
    <small className={riskBand === "blocked" ? "neutral" : riskBand.toUpperCase()}>
      {riskBand.toUpperCase()} · {riskScore}
    </small>
  );
}
export function Signals({ signals }: { signals: RiskSignalDTO[] }) {
  return (
    <div className="stack">
      {signals.map(({ signal, observedValue, evidenceUrl, contribution }, i) => (
        <div key={i}>
          <div className="between">
            <b>{format(signal)}</b>
            <code>
              {contribution > 0 ? "+" : ""}
              {contribution}
            </code>
          </div>
          <progress max="100" value={Math.abs(contribution)} />
          <p>
            {observedValue}{" "}
            {evidenceUrl && <button onClick={() => router.open(evidenceUrl)}>Evidence ↗</button>}
          </p>
        </div>
      ))}
    </div>
  );
}
export function Shell({
  tabs,
  current,
  onSelect,
  children,
}: {
  tabs: string[];
  current: string;
  onSelect: (s: string) => void;
  children: ReactNode;
}) {
  const icons = tabs[0] === "Approval queue" ? ["Q", "Audit", "Agent"] : ["Pol", "Freeze", "Setup"];
  return (
    <>
      <header className="workspaceHead row">
        <b className="brand">
          <img width="32" height="32" src="./icon.svg" alt="" /> Wardqueue
        </b>
        <code>/　JIRA</code>
      </header>
      <div className="workspace">
        <aside>
          <code>WARDQUEUE / JIRA</code>
          {tabs.map((t, i) => (
            <button
              key={t}
              className={current === t ? "active" : ""}
              aria-pressed={current === t}
              onClick={() => onSelect(t)}
            >
              <img
                alt=""
                width="16"
                height="16"
                src={
                  "./" +
                  icons[i] +
                  "Glyph" +
                  ((current === t) !== (icons[i] === "Setup") ? "Alt" : "") +
                  ".svg"
                }
              />
              {t}
            </button>
          ))}
        </aside>
        <main className="work stack">
          <div className="heading">
            <code>WORKSPACE / {current.toUpperCase()}</code>
            <h1>{current}</h1>
          </div>
          {children}
        </main>
      </div>
    </>
  );
}
export function App({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const sync = () => setDark(document.documentElement.dataset.colorMode === "dark");
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-mode"] });
    sync();
    view.theme
      .enable()
      .then(sync)
      .catch(() => {});
    return () => observer.disconnect();
  }, []);
  return (
    <div className={dark ? "app" : "app light"} style={{ color: token("color.text.subtle", "var(--muted)") }}>
      {children}
    </div>
  );
}
