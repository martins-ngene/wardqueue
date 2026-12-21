"use client";
const installUrl =
  process.env.NEXT_PUBLIC_FORGE_INSTALL_URL ||
  "https://developer.atlassian.com/console/install/2e15fd22-7706-44ab-bd2b-d423bf307eec?signature=AYABeE5qQ2vwhxYBQSaAzIjOexsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB337cKxFRax3w2GJflUU3IwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE1QzpZzlu%2BZiawB7wIBEIA7RdzUyP5APddVj7tOv72VwWyB7c12diJPPQ6X8AuL6S7qZBeN3wR1AME40SmyD0eVbm%2FlDkDyGk3SalkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHVNWBuT7EU2eSCKvT6OVPrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMOCwMSHsHaBs%2BNFhxAgEQgDuk7I88jrIvCFdGSSzyE6KtEPskQ89G04BFmLqMAMwNi5CD2CnkfDTTp5KO8JqfqYVwkD053CzjHn6JkgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAVggQ%2BA9EvU6OO6MdH3sZ8QAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw9Gb91Ma7j7eirM%2BwCARCAOwj0DN2LYmtbLjBBJuF%2F0hEOUlcmPtDQXcKu8a148TEXtZren%2F2WzKA6GtI%2FWw7YoqvCLhfrVGoNBP3lAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKr%2B3X%2Fh6f%2FyhUH7gi6U4%2FH%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKIojEu8Ltr7AtR1zUhgcAZWFqx6WGnzg6P543Tq144YM3f3TN%2BiZxRGoK5bqUuit0ZaTb%2Bkf3DV7xwpJQd%2F149h%2BU%3D&product=jira";
import { useState } from "react";
import { Brand, Icon, RiskCard } from "./ui";
import { agents, signals } from "./model";

const steps = [
  [
    "Request the action",
    "Your agent asks Wardqueue to merge a PR, update a Jira issue, or trigger a pipeline through Atlassian MCP.",
  ],
  [
    "Score the context",
    "Wardqueue weighs live incidents, freeze windows, branch protections, and work item priority to explain the risk.",
  ],
  [
    "Clear it or block it",
    "Low-risk work runs automatically. Riskier actions go to the right owner. Policy violations are blocked and explained.",
  ],
];
const safeguards = [
  [
    "Policies & freeze windows",
    "Set rules for which actions can run, which need review, and what must wait until a freeze ends.",
  ],
  [
    "Approval with context",
    "Route requests to the owning team or project lead. Show the proposed change and explain why it needs review.",
  ],
  [
    "An audit trail for every action",
    "Trace who requested an action, who cleared it, and what Wardqueue executed.",
  ],
];
const scenarios = [
  [
    "Protected merge",
    "Merge pull request #42",
    "payments-api → main",
    "bitbucket.merge_pr",
    "A P1 incident is active. The Payments lead must clear this merge before Wardqueue runs it.",
    "Needs approval",
  ],
  [
    "Jira comment",
    "Add Jira comment",
    "PAY-231",
    "jira.comment",
    "Routine comments are allowed automatically.",
    "Allowed",
  ],
  [
    "Production deploy",
    "Trigger pipeline",
    "production",
    "bitbucket.trigger_pipeline",
    "The active Payments freeze blocks production changes.",
    "Blocked",
  ],
];
function Demo() {
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState("");
  const [, title, target, action, reason, status] = scenarios[index];
  return (
    <div className="demoBox panel stack">
      <div className="row">
        {scenarios.map(([name], i) => (
          <button
            key={name}
            className={i === index ? "primary" : ""}
            onClick={() => {
              setIndex(i);
              setResult("");
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="inset stack">
        <div className="between">
          <code>
            WQ-{[17, 16, 15][index]} / {index === 1 ? "Rovo Dev" : "Claude Code"}
          </code>
          <code className="coral">{status}</code>
        </div>
        <h4>
          <Icon name={14} size={22} /> {title}
        </h4>
        <code>{target}</code>
        <div className="between">
          <code>Risk signals</code>
          <code className="coral">{[78, 12, 85][index]} / 100</code>
        </div>
        {index === 0 ? (
          signals.map(([key, , value]) => (
            <div className="between" key={key}>
              {key}
              <code>+{value}</code>
            </div>
          ))
        ) : (
          <p>{index === 1 ? "Low-risk work item" : "Active freeze window"}</p>
        )}
        <hr />
        <p>{reason}</p>
        {index === 0 && (
          <div className="row">
            <button className="primary" onClick={() => setResult("Approved · PR #42 merged into main.")}>
              <Icon name={15} /> Approve
            </button>
            <button onClick={() => setResult("Denied · No changes made.")}>Deny</button>
          </div>
        )}
      </div>
      <div className="terminal">
        <div className="between">
          <b>
            <Icon name={16} /> Agent terminal
          </b>
          <button onClick={() => setResult("Request received → Risk evaluated → " + status)}>
            <Icon name={17} /> Run trace
          </button>
        </div>
        <pre aria-live="polite">
          {"> await request_action({\n  action: "}
          <em>&quot;{action}&quot;</em>
          {"\n  target: "}
          <em>&quot;{index === 0 ? "PR #42" : target}&quot;</em>
          {"\n})\n\n"}
          {result || "Ready to run a simulated request."}
        </pre>
      </div>
    </div>
  );
}
function Install() {
  return (
    <a className="btn primary" href={installUrl} target="_blank" rel="noopener noreferrer">
      Install on Atlassian <Icon name={3} />
    </a>
  );
}
export function Landing() {
  return (
    <main className="landing">
      <header className="between">
        <Brand />
        <nav className="row">
          <a href="#how">How it works</a>
          <a href="#demo">Demo</a>
          <details>
            <summary>
              Docs <Icon name="Icon" size={14} />
            </summary>
            <div className="panel stack">
              <a href="/docs/setup">Setup guide</a>
              <a href="#safeguards">Team safeguards</a>
              <a href="/docs/agents">Connect agents</a>
              <a href="/docs/policies">Policies</a>
            </div>
          </details>
        </nav>
        <a className="btn outline" href={installUrl} target="_blank" rel="noopener noreferrer">
          Install on Atlassian <Icon name={1} />
        </a>
      </header>
      <section className="heroBanner">
        <div className="intro">
          <code className="eyebrow">
            <Icon name={5} /> AI agent governance
          </code>
          <h1>
            Agents move fast.
            <br />
            <em>You clear the queue.</em>
          </h1>
          <p>
            Wardqueue is the context-aware approval gate for AI coding agents in Jira and Bitbucket. Let
            low-risk work run and put production changes in the right hands.
          </p>
          <code>
            <Icon name={2} /> Built on Atlassian Forge　·　MCP-native
          </code>
          <div className="row">
            <Install />
            <a className="btn" href="#demo">
              <Icon name={4} /> Try the demo
            </a>
          </div>
        </div>
        <div className="scene">
          <RiskCard variant="hero" />
        </div>
      </section>
      <section className="tools">
        <code className="eyebrow">For the tools your team already uses</code>
        <div className="row">
          {[...agents, "Jira", "Bitbucket"].map((name, i) => (
            <b key={name}>
              <Icon name={"IntegrationMark" + (i || "")} size={24} /> {name}
            </b>
          ))}
        </div>
      </section>
      <section className="paper band" id="how">
        <code className="eyebrow">01 / How it works</code>
        <h2>From agent request to cleared action.</h2>
        <p>
          The same action can be routine on Tuesday and risky during an incident. Wardqueue uses what’s
          happening in your workspace to decide what needs a human.
        </p>
        <div className="grid3">
          {steps.map(([name, body], i) => (
            <article key={name}>
              <div className="between">
                <Icon name={10 + i} size={20} />
                <code>
                  0{i + 1} / {["REQUEST", "EVALUATE", "DECIDE"][i]}
                </code>
              </div>
              <h4>{name}</h4>
              {body}
            </article>
          ))}
        </div>
      </section>
      <section className="band" id="demo">
        <div>
          <code className="eyebrow">02 / Interactive demo</code>
          <h2>Take the approver’s seat.</h2>
          <p>
            Pick a scenario and run the agent trace to see each step. For a protected merge, make the approval
            decision yourself and watch the terminal record the result.
          </p>
          <span>
            <Icon name={13} /> Simulation only. No Jira or Bitbucket changes.
          </span>
        </div>
        <Demo />
      </section>
      <section className="paper band" id="safeguards">
        <div>
          <code className="eyebrow">03 / Team safeguards</code>
          <h2>Know what ran, and why.</h2>
          {safeguards.map(([name, body], i) => (
            <div className="feature" key={name}>
              <Icon name={18 + i} size={19} />
              <div>
                <h5>{name}</h5>
                {body}
              </div>
            </div>
          ))}
        </div>
        <div className="reviewer">
          <RiskCard variant="safe" />
          <span>
            <Icon name={21} /> Human judgment stays in the loop
          </span>
        </div>
      </section>
      <section className="cta">
        <Icon name="Mark1" size={42} />
        <h2>
          Give agents room to work.
          <br />
          <em>Keep production in your hands.</em>
        </h2>
        <p>Connect your first agent and decide what can run automatically and what needs a human.</p>
        <div className="row">
          <Install />
          <a href="/docs/setup" className="btn">
            Read the setup guide <Icon name={26} />
          </a>
        </div>
      </section>
      <footer className="between">
        <Brand footer />
        Built for Atlassian Codegeist 2026
        <div className="row">
          <a href="/docs/setup">Docs</a>
          <a href="/support">Support</a>
        </div>
      </footer>
    </main>
  );
}
