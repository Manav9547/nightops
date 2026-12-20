import { useEffect, useState, useRef } from "react";
import { Briefing } from "./briefing";
import { Sunrise } from "lucide-react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  Download,
  FlaskConical,
  GitBranch,
  Github,
  History,
  LayoutGrid,
  Moon,
  Play,
  Radio,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Terminal,
  TriangleAlert,
  X,
  Zap,
  ArrowUpRight,
  Pause,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, Modal, Avatar } from "./ui";
import {
  records,
  roles,
  colors,
  purpose,
  duration,
  names,
  summary,
  time,
  title,
  problem,
  type Receipt,
  type Run,
} from "./data";
import { drawHorizon } from "./horizon";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";
import { ShiftReport } from "./shift-report";
import { Repositories } from "./repositories";
import { FolderGit2 } from "lucide-react";

const repo = "https://github.com/Manav9547/nightops";
const local = location.hostname === "127.0.0.1";
const running = (s: string) => ["running", "checkpoint", "stopping"].includes(s);
function useConsole() {
  const [online, setOnline] = useState(false);
  const [jobs, setJobs] = useState<Run[]>([]);
  const [fault, error] = useState("");
  useEffect(() => {
    if (!local) return;
    const stream = new EventSource("/api/events");
    stream.onmessage = (e) => {
      const run: Run = JSON.parse(e.data);
      setOnline(true);
      if (run.id) setJobs((old) => [run, ...old.filter((j) => j.id !== run.id)].slice(0, 25));
    };
    stream.onerror = () => setOnline(false);
    return () => stream.close();
  }, []);
  async function send(action: string) {
    error("");
    try {
      const result = await fetch("/api/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!result.ok)
        error(
          result.status === 409
            ? "There is already a job in progress."
            : "Action unavailable. Check your local console.",
        );
    } catch {
      error("Lost connection to NightOps. Check the server and try again.");
    }
  }
  return { online, jobs, send, fault };
}
function Clock() {
  const [utc, set] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => set(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="clock">
      <Clock3 />
      {time(utc.toISOString())} UTC
    </span>
  );
}
function Crew({ run, select }: { run: Run; select: (name: string) => void }) {
  return (
    <section className="crew">
      <div className="sectionHead">
        <h2>Agent crew</h2>
        <span className="count">05</span>
        <span className="push dim">
          Powered by <b>Ω Omega</b>
        </span>
      </div>
      <div className="agents">
        {roles.map((name, i) => {
          const steps = run.events.filter((e) => e.role === name);
          const active = run.role === name && ["running", "replaying"].includes(run.status);
          const last = steps.at(-1);
          const state = active
            ? "Working"
            : last && problem(last)
              ? "Review"
              : last
                ? "Completed"
                : "Waiting";
          return (
            <button
              type="button"
              key={name}
              aria-label={name + " · " + state + " · " + steps.length + " events"}
              title={name + " · " + state}
              className={"agent agent" + i + (active ? " active" : "")}
              onClick={() => select(name)}
            >
              <span className="agentTop">
                <Avatar color={colors[i]} id={i} />
                <span>
                  <strong>{name}</strong>
                  <small>{purpose[i]}</small>
                </span>
              </span>
              <span className="agentBase">
                <span className={"state " + state}>
                  <i />
                  {state}
                </span>
                <span>
                  {steps.length} {steps.length === 1 ? "event" : "events"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
function Feed({ run }: { run: Run }) {
  const [q, filter] = useState("");
  const [search, toggle] = useState(false);
  const [frozen, freeze] = useState<Receipt[]>();
  const [detail, inspect] = useState<Receipt>();
  const rows = ((running(run.status) ? frozen : undefined) ?? run.events)
    .filter((e) =>
      [e.role, e.action, e.detail, e.outcome, title(e)]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
    )
    .reverse();
  return (
    <section className="panel feed">
      <div className="panelHead">
        <Terminal />
        <h2>Activity log</h2>
        <span className="push" />
        {running(run.status) && frozen && <small>Feed paused</small>}
        {running(run.status) && (
          <button
            type="button"
            className="icon"
            title={frozen ? "Resume feed" : "Pause feed"}
            onClick={() => freeze(frozen ? undefined : run.events)}
          >
            {frozen ? <Play /> : <Pause />}
          </button>
        )}
        <button
          type="button"
          title="Search activity"
          className="icon"
          onClick={() => {
            toggle(!search);
            filter("");
          }}
        >
          {search ? <X /> : <Search />}
        </button>
        <a
          className="icon"
          title="Download event log"
          href={
            "data:application/x-ndjson;charset=utf-8," +
            encodeURIComponent(run.events.map((e) => JSON.stringify(e)).join("\n"))
          }
          download={run.id + ".jsonl"}
        >
          <Download />
        </a>
      </div>
      {search && (
        <input
          placeholder="Search agents, results, or messages"
          value={q}
          onChange={(e) => filter(e.target.value)}
          aria-label="Search activity"
        />
      )}
      <div className="log" aria-live="polite">
        {!rows.length && <p>{search ? "No matching events" : "Waiting for the first receipt…"}</p>}
        {rows.map((e) => (
          <button type="button" key={e.seq} onClick={() => inspect(e)} className="row">
            <time>{time(e.utc)}</time>
            <span className={"role agent" + roles.indexOf(e.role)}>{e.role}</span>
            <span className="event">{title(e)}</span>
            {problem(e) ? <TriangleAlert className="warn" /> : <Check />}
          </button>
        ))}
      </div>
      {detail && (
        <Modal name={detail.role} desc={detail.utc} close={() => inspect(undefined)}>
          <pre>{JSON.stringify(detail, null, 2)}</pre>
        </Modal>
      )}
    </section>
  );
}
function Health({ run }: { run: Run }) {
  const { sha, ci, gate, issues, contract } = summary(run.events);
  const checks = [
    { label: "GitHub Actions", icon: <Github />, value: ci, href: repo + "/actions" },
    {
      label: "SonarQube",
      icon: <Radio />,
      value: gate,
      href: "https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main",
    },
    { label: "Booking contract", icon: <ShieldCheck />, value: contract },
  ];
  return (
    <section className="panel health">
      <div className="panelHead">
        <Activity />
        <h2>Run health</h2>
        <span className="push mono">{sha?.slice(0, 7)}</span>
      </div>
      {checks.map(({ label, icon, value, href }) => {
        const pass = value && ["success", "OK", "passed"].includes(value);
        return (
          <a
            key={label}
            className="check"
            href={href}
            target={href ? "_blank" : undefined}
            rel="noreferrer"
          >
            {icon}
            {label}
            {href && <ArrowUpRight />}
            <span className={"push " + (pass ? "good" : value ? "warn" : "dim")}>
              {pass ? (
                <>
                  <CircleCheck />
                  Passed
                </>
              ) : (
                (value ?? "—")
              )}
            </span>
          </a>
        );
      })}
      <div className="check">
        <GitBranch />
        Open findings<span className="push mono">{issues ?? "—"}</span>
      </div>
    </section>
  );
}
function Lab({ run }: { run: Run }) {
  const proposal = run.events.find((e) => e.role === "Engineer" && e.action === "evidence");
  const resumed = run.events.some((e) => e.action === "resume");
  const verified = run.events.find((e) => e.role === "Inspector" && e.action === "evidence");
  return (
    <section className="panel health">
      <div className="panelHead">
        <FlaskConical />
        <h2>Recovery lab</h2>
      </div>
      <div className="check">
        Saved proposal<code className="push">{proposal?.detail.slice(0, 12) ?? "—"}</code>
      </div>
      <div className="check">
        Checkpoint resumed<span className="push">{resumed ? "Yes" : "No"}</span>
      </div>
      <div className="check">
        Inspector<span className="push good">{verified?.outcome ?? "Pending"}</span>
      </div>
      <p>
        {verified?.detail ??
          "Interrupt after Engineer saves a proposal. Resume the same run at Inspector."}
      </p>
    </section>
  );
}
const modes = [
  ["scan", "Quick scan", "Check GitHub, SonarQube and the booking contract once. No model calls."],
  ["watch", "Night watch", "Monitor every five minutes for seven hours. No model calls."],
  [
    "live",
    "Tirion review",
    "One live check with two model reviews. Uses your configured Tirion account and quota.",
  ],
  [
    "lab",
    "Recovery lab",
    "Reproduce a booking bug locally and interrupt the controlled repair at its checkpoint.",
  ],
];
function Setup() {
  const [copied, set] = useState(false);
  const command = "npm ci --ignore-scripts && npm run dashboard";
  return (
    <>
      <p>
        Clone the repository and run this in its root using Node 24.24.0. Open the printed loopback
        URL to control the local Omega runner.
      </p>
      <pre>{command}</pre>
      <button
        type="button"
        className="primary"
        onClick={async () => {
          await navigator.clipboard.writeText(command);
          set(true);
        }}
      >
        <Copy />
        {copied ? "Copied" : "Copy command"}
      </button>
    </>
  );
}
function App() {
  const { online, jobs, send, fault } = useConsole();
  const [dialog, show] = useState("");
  const [tab, view] = useState(
    location.hash === "#repositories" || location.hash === "#external"
      ? "Repositories"
      : location.hash === "#morning"
        ? "Morning report"
        : "Overview",
  );
  const [chosen, pick] = useState("");
  const [replay, play] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) drawHorizon(canvas.current);
  }, []);
  const all = [...jobs, ...records];
  const latest = jobs[0];
  const lab = tab === "Recovery lab";
  const busy = latest && running(latest.status);
  const selected =
    all.find((r) => r.id === chosen) ?? (lab ? all.find((r) => r.kind === "lab")! : all[0]);
  const archived = records.includes(selected);
  const run = replay
    ? {
        ...selected,
        events: selected.events.slice(0, replay),
        status: "replaying",
        role: selected.events[replay - 1]?.role ?? "",
      }
    : selected;
  useEffect(() => {
    if (!replay) return;
    const timer = setTimeout(
      () => play(replay >= selected.events.length ? 0 : replay + 1),
      replay > 20 ? 110 : 750,
    );
    return () => clearTimeout(timer);
  }, [replay, selected]);
  function navigate(page: string, id = "") {
    history.replaceState(
      null,
      "",
      location.pathname +
        (page === "Morning report" ? "#morning" : page === "Repositories" ? "#repositories" : ""),
    );
    view(page);
    pick(id);
    play(0);
  }
  function act(action: string) {
    show("");
    navigate(["lab", "interrupt", "resume"].includes(action) ? "Recovery lab" : "Overview");
    void send(action);
  }
  const current = latest === selected;
  const paused = latest?.status === "interrupted";
  const stage = run.status;
  function controls() {
    if (tab === "Repositories") return null;
    if (tab === "Morning report")
      return (
        <button type="button" className="secondary" onClick={() => window.print()}>
          <Download /> Print report
        </button>
      );
    if (tab === "Run history")
      return (
        <button type="button" className="secondary" onClick={() => navigate("Overview")}>
          <Activity />
          View latest run
        </button>
      );
    if (replay)
      return (
        <button type="button" className="secondary" onClick={() => play(0)}>
          <Square />
          Stop replay
        </button>
      );
    if (!local)
      return (
        <>
          <button type="button" className="primary" onClick={() => play(1)}>
            <Play />
            Replay run
          </button>
          <button type="button" className="secondary" onClick={() => show("Local console")}>
            <Terminal />
            Run locally
          </button>
        </>
      );
    if (!online)
      return (
        <button type="button" className="secondary" disabled>
          Connecting…
        </button>
      );
    if ((busy || paused) && !current)
      return (
        <button
          type="button"
          className="primary"
          onClick={() => navigate(latest.kind === "lab" ? "Recovery lab" : "Overview")}
        >
          <Radio />
          View current job
        </button>
      );
    if (stage === "checkpoint")
      return (
        <button type="button" className="danger" onClick={() => act("interrupt")}>
          <Zap />
          Interrupt process
        </button>
      );
    if (paused)
      return (
        <button type="button" className="primary" onClick={() => act("resume")}>
          <RotateCcw />
          Resume at Inspector
        </button>
      );
    if (busy)
      return (
        <button
          type="button"
          className="danger"
          disabled={stage === "stopping"}
          onClick={() => act("stop")}
        >
          <Square />
          Stop run
        </button>
      );
    if (lab)
      return (
        <button type="button" className="primary" onClick={() => act("lab")}>
          <Play />
          Start recovery test
        </button>
      );
    return (
      <>
        <button type="button" className="primary" onClick={() => act("scan")}>
          <Play fill="currentColor" />
          Run scan
        </button>
        <button type="button" className="secondary" onClick={() => show("Start a shift")}>
          <Moon />
          Start shift
          <ChevronDown />
        </button>
      </>
    );
  }
  const status = archived && !replay ? "Recorded" : stage;
  return (
    <>
      <header>
        <div className="wrap bar">
          <button type="button" className="brand" onClick={() => navigate("Overview")}>
            <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36">
              <path fill="#64efc4" d="M22 2A16 16 0 1 0 34 23 15 15 0 0 1 22 2" />
              <path fill="#64efc4" d="m28 3 1.8 5.3L35 10l-5.2 1.8L28 17l-1.8-5.2L21 10l5.2-1.7Z" />
            </svg>
            NightOps
          </button>
          <Tabs value={tab} onValueChange={(v) => navigate(v)}>
            <TabsList aria-label="Console">
              {[
                ["Overview", LayoutGrid],
                ["Repositories", FolderGit2],
                ["Morning report", Sunrise],
                ["Run history", History],
                ["Recovery lab", FlaskConical],
              ].map(([label, Icon]) => (
                <TabsTrigger key={String(label)} value={String(label)}>
                  <Icon />
                  {String(label)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="tools">
            <span className={"connection " + (online ? "good" : "")}>
              <i />
              {online
                ? "Connected"
                : local
                  ? "Connecting"
                  : tab === "Repositories"
                    ? "Read only"
                    : "Replay mode"}
            </span>
            <a className="icon" href={repo} title="Open GitHub repository">
              <Github />
            </a>
            <button
              type="button"
              className="icon"
              title="Console settings"
              onClick={() => show("Local console")}
            >
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="hero">
          <canvas ref={canvas} width="840" height="174" />
          <div className="wrap intro">
            <div className="kicker">
              <span className="signal">▂▄▆</span> NIGHTOPS &nbsp;/&nbsp;{" "}
              {lab
                ? "CHECKPOINT TEST"
                : tab === "Morning report"
                  ? "SHIFT EVIDENCE · UTC"
                  : "OPERATIONS"}
            </div>
            <h1>{tab === "Overview" ? "Mission control" : tab}</h1>
            {tab === "Repositories" ? (
              <div className="repo">
                <Github />
                GitHub <span>/</span> <b>{local ? "Local runner" : "Public inspection"}</b>
              </div>
            ) : (
              <div className="repo">
                <Github />
                Manav9547 <span>/</span>
                <b>nightops</b>
                <span className="branch">
                  <GitBranch />
                  main
                </span>
              </div>
            )}
            <div className="controls">{controls()}</div>
            {tab !== "Morning report" && <Clock />}
          </div>
        </div>
        <div className="wrap body">
          {fault && (
            <p role="alert" className="warn">
              {fault}
            </p>
          )}
          <Repositories local={local} active={tab === "Repositories"} />
          {tab === "Repositories" ? null : tab === "Morning report" ? (
            <>
              <ShiftReport local={local} />
              <Briefing open={(id) => navigate("Overview", id)} />
            </>
          ) : tab === "Run history" ? (
            <section className="panel history">
              <div className="panelHead">
                <History />
                <h2>Run history</h2>
              </div>
              <p>
                Runs from this session and {records.length} recorded runs. Select a row to inspect
                its receipts.
              </p>
              {all.map((item) => (
                <button
                  type="button"
                  className="entry"
                  key={item.id}
                  onClick={() =>
                    navigate(item.kind === "lab" ? "Recovery lab" : "Overview", item.id)
                  }
                >
                  <strong>
                    {names[item.kind]} · {item.id.slice(0, 12)}
                  </strong>
                  <code>{item.id.slice(0, 12)}</code>
                  <span>
                    {item.started.slice(0, 10)} · {time(item.started)} UTC
                  </span>
                  <span>{item.events.length} events</span>
                  <span>
                    {duration(
                      Math.max(
                        0,
                        Date.parse(item.events.at(-1)?.utc ?? item.started) -
                          Date.parse(item.started),
                      ),
                    )}
                  </span>
                  <span>{item.status}</span>
                  <ChevronRight />
                </button>
              ))}
            </section>
          ) : (
            <>
              <Crew run={run} select={show} />
              <div className="runline">
                <b className={running(stage) ? "good" : ""}>
                  <i />
                  {status}
                </b>
                <span>{names[run.kind]}</span>
                <code>{run.id.slice(0, 12)}</code>
                <span>
                  <span className="date">{run.started.slice(0, 10)} · </span>
                  {time(run.started)} UTC
                </span>
                {stage === "running" && (
                  <strong>{run.role || (run.events.length ? "Processing…" : "Starting…")}</strong>
                )}
                {["failed", "stopped", "checkpoint"].includes(stage) && (
                  <strong>{run.message}</strong>
                )}
                {archived && local && !busy && !replay && (
                  <button type="button" className="link push" onClick={() => play(1)}>
                    <Play />
                    Replay
                  </button>
                )}
              </div>
              <div className="columns">
                <Feed key={run.id} run={run} />
                {run.kind === "lab" ? <Lab run={run} /> : <Health run={run} />}
              </div>
            </>
          )}
          <footer>
            <button type="button" className="link" onClick={() => navigate("Morning report")}>
              Morning report ↗
            </button>
            <a href={repo + "#judge-quick-start"}>Operator guide ↗</a>
          </footer>
        </div>
      </main>
      {dialog && (
        <Modal
          name={dialog}
          desc={
            roles.includes(dialog)
              ? purpose[roles.indexOf(dialog)] + " · " + run.id.slice(0, 12)
              : "Shift controls are read-only on GitHub"
          }
          close={() => show("")}
        >
          {dialog === "Start a shift" &&
            modes.map(([action, label, text]) => (
              <button type="button" className="mode" key={action} onClick={() => act(action)}>
                <strong>{label}</strong>
                <small>{text}</small>
              </button>
            ))}
          {dialog === "Local console" &&
            (local ? (
              <>
                <p>
                  {online ? "Connected via server-sent events" : "Waiting for local server"} at{" "}
                  {location.origin}. All times use UTC. Tirion reviews and repairs use model quota.
                </p>
                <a href={repo + "/blob/main/docs/operations.md"}>Open operator guide ↗</a>
              </>
            ) : (
              <Setup />
            ))}
          {roles.includes(dialog) && (
            <>
              <p>{run.events.filter((e) => e.role === dialog).length} events in this run</p>
              {run.events
                .filter((e) => e.role === dialog)
                .map((e) => (
                  <pre key={e.seq}>
                    {time(e.utc)} · {title(e)} · {duration(e.ms)}
                    {"\n"}
                    {e.detail || e.digest}
                  </pre>
                ))}
            </>
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
