import { signals } from "./model";
export function Icon({ name, size = 16 }: { name: string | number; size?: number }) {
  return (
    <span
      aria-hidden
      className="icon"
      style={{
        width: size,
        height: size,
        backgroundImage: "url(/art/" + (typeof name === "number" ? "Icon" + name : name) + ".svg)",
      }}
    />
  );
}
export function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <a href="/" className="brand">
      <Icon name={footer ? "Mark2" : "Mark"} size={32} />
      Wardqueue
    </a>
  );
}
export function RiskCard({ variant }: { variant: "hero" | "safe" }) {
  const icons = variant === "hero" ? [6, 7, 8, 9] : [22, 23, 24, 25];
  return (
    <div className={"riskCard " + variant}>
      <div className="between">
        <code>
          <Icon name={icons[0]} /> WQ-17 / Claude Code
        </code>
        <small className="high">
          <Icon name={icons[1]} size={12} /> Needs approval
        </small>
      </div>
      <h3>Merge pull request #42</h3>
      <code>
        payments-api → <mark>main</mark>
      </code>
      <div className="inset">
        <div className="between">
          <strong>
            <Icon name={icons[2]} /> Risk assessment
          </strong>
          <code className="coral">78 / 100 · HIGH</code>
        </div>
        <div className="meter" />
        {signals.slice(0, 2).map(([name, , score]) => (
          <div className="between" key={name}>
            • {name}
            <code>+{score}</code>
          </div>
        ))}
      </div>
      <div className="between routed">
        <span>
          <Icon name={icons[3]} /> Routed to <b>Payments lead</b>
        </span>
        <code>AWAITING CLEARANCE</code>
      </div>
    </div>
  );
}
