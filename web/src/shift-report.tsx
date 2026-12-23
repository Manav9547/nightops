import { useEffect, useState } from "react";
import { Progress } from "radix-ui";
import { ArrowUpRight, GitPullRequestDraft, Radio, Timer, Fingerprint } from "lucide-react";
import "./shift-report.css";
import { RepairStories } from "./repair-stories";
import { Setbacks } from "./setbacks";

type Sample = { action: string; outcome: string; detail: string; utc: string; ms: number };
type Observation = {
  slot: number;
  checked: string;
  sha: string;
  ci: string;
  gate: string;
  analysis: string;
  findings: number | null;
  execution: string;
};
type Review = {
  number: number;
  commit: string;
  status: string;
  currentBase?: boolean;
  gate?: string;
  ci?: string;
  newIssues?: number;
};
type Repo = {
  repo: string;
  latest?: Observation;
  reviews: Review[];
  replay?: { number: number; retry: number };
  decision?: { plan: string; review: string; selected: unknown };
  repair?: {
    draft: { number: number };
    issue: { rule: string; line: number; path: string };
    tests: number;
    build: boolean;
    failures?: string[];
  };
  confirmed?: { before: number; after: number };
};
type Report = {
  meta: { started: string; id: string; revision: string };
  updated: string;
  schedule: {
    elapsedMs: number;
    continuousMs: number;
    complete: boolean;
    uninterrupted: boolean;
    boots: number;
    failures: number;
    missed: number;
  };
  repos: Repo[];
  samples: Sample[];
};
const archive = import.meta.glob<string>(
  "../../runs/{night-06,night-07}/{handover.json,events.jsonl}",
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);
function recorded(id: string): Report | null {
  const summary = archive["../../runs/" + id + "/handover.json"];
  const rows = archive["../../runs/" + id + "/events.jsonl"];
  if (!summary || !rows) return null;
  return {
    ...JSON.parse(summary),
    samples: rows
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s))
      .filter((e) => e.role === "Sentinel" && ["poll", "unavailable"].includes(e.outcome)),
  };
}
const previous = recorded("night-06");
const latest = recorded("night-07");
const gh = "https://github.com/";
const slots = Array.from({ length: 96 }, (_, index) => index);
const at = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const duration = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const gate = (v: string) => (v === "NONE" ? "No verdict" : v);
const ci = (v: string) => (v === "none" ? "No Actions" : v);

function Reviews({ item }: { item: Repo }) {
  const { repair, confirmed, replay, decision } = item;
  return (
    <section className="sr-review">
      <div className="sr-repo">
        <GitPullRequestDraft />
        {item.repo.split("/")[1]}
        <span>Human review</span>
      </div>
      {repair ? (
        <>
          <h3>
            {repair.issue.rule} · Line {repair.issue.line}
          </h3>
          <p>
            {repair.issue.path.split("/").at(-1)} ·{" "}
            {repair.failures
              ? repair.failures.length +
                " failed before. All " +
                repair.tests +
                " focused checks passed twice after the change."
              : repair.tests +
                " tests" +
                (repair.build ? " and build" : "") +
                " passed on both versions."}
            {confirmed
              ? " Published branch rescan · " +
                confirmed.before +
                " → " +
                confirmed.after +
                " findings."
              : " Published branch rescan pending."}
          </p>
        </>
      ) : replay ? (
        <>
          <h3>Retry returned {replay.retry}</h3>
          <p>
            A split UTF-8 character corrupted the booking key. The draft’s decoder passed the
            isolated replay against this checkout.
          </p>
        </>
      ) : (
        <p>
          {decision && !decision.selected
            ? "The reviewer deferred this change."
            : "Monitoring the default branch and registered drafts."}
        </p>
      )}
      {decision && (
        <details>
          <summary>Omega decision</summary>
          <p>
            <b>Planner</b> {decision.plan}
          </p>
          <p>
            <b>Skeptic</b> {decision.review}
          </p>
        </details>
      )}
      {item.reviews.map((d) => (
        <a
          key={d.number}
          href={gh + item.repo + "/pull/" + d.number + "/files"}
          target="_blank"
          rel="noreferrer"
        >
          <b>#{d.number}</b>
          <code>{d.commit.slice(0, 7)}</code>
          <span>
            {d.status === "verified"
              ? "Sonar " + d.gate + " · " + ci(d.ci ?? "unknown")
              : d.status === "unconfirmed"
                ? "Cloud unconfirmed"
                : d.status}
            {d.currentBase === false ? " · Older base" : ""}
          </span>
          <ArrowUpRight />
        </a>
      ))}
    </section>
  );
}

function Timeline({ data }: { data: Report }) {
  const [manual, setManual] = useState<number | null>(null);
  const start = Date.parse(data.meta.started);
  const lanes = data.repos.map((item) => {
    const values = new Map<number, Observation | null>();
    for (const row of data.samples.filter((row) => row.action === item.repo)) {
      if (row.outcome === "unavailable") values.set(Number(row.detail), null);
      else {
        const sample: Observation = JSON.parse(row.detail);
        values.set(sample.slot, sample);
      }
    }
    return { item, values };
  });
  const last = data.schedule.complete
    ? 95
    : Math.max(0, ...lanes.flatMap((l) => [...l.values.keys()]));
  const pos = Math.min(manual ?? last, last);
  return (
    <div className="sr-timeline">
      <div className="sr-mark">
        <span>INSPECT POLL &nbsp; {String(pos + 1).padStart(2, "0")} / 96</span>
        <time>{at(start + pos * 300000)} UTC</time>
        <button type="button" disabled={manual === null} onClick={() => setManual(null)}>
          Latest
        </button>
      </div>
      {lanes.map(({ item, values }) => {
        const point = values.get(pos);
        const name = item.repo.split("/")[1];
        const received = [...values.values()].filter(Boolean).length;
        return (
          <div className="sr-lane" key={item.repo}>
            <div className="sr-line">
              <b>{name}</b>
              <span>{received} polls</span>
              {point ? (
                <>
                  <a
                    href={gh + item.repo + "/commit/" + point.sha}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {point.sha.slice(0, 7)}
                  </a>
                  <span>CI · {ci(point.ci)}</span>
                  <span>Sonar · {gate(point.gate)}</span>
                  <span>{point.findings === null ? "Unconfirmed" : point.findings + " open"}</span>
                </>
              ) : (
                <span>{point === null ? "Request failed" : "No receipt"}</span>
              )}
            </div>
            <div className="sr-track">
              {slots.map((i) => {
                const row = values.get(i);
                const state = row
                  ? row.analysis
                    ? "scan"
                    : "unknown"
                  : i <= last
                    ? "gap"
                    : "future";
                return <i key={i} data-state={state} className={i === pos ? "chosen" : ""} />;
              })}
              <input
                type="range"
                min={0}
                max={95}
                step={1}
                value={pos}
                aria-label={"Inspect " + name + " poll"}
                aria-valuetext={at(start + pos * 300000) + " UTC"}
                onChange={(e) => setManual(Math.min(last, e.target.valueAsNumber))}
              />
            </div>
          </div>
        );
      })}
      <div className="sr-axis">
        {Array.from({ length: 9 }, (_, i) => start + i * 3600000).map((time) => (
          <span key={time}>{at(time)}</span>
        ))}
      </div>
      <div className="sr-legend">
        <span>Analysis matched</span>
        <span>Unconfirmed</span>
        <span>Missing or failed</span>
        <small>Drag a track to compare the same five minutes.</small>
      </div>
    </div>
  );
}

export function ShiftReport({ local }: { local: boolean }) {
  const [live, setLive] = useState<Report | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!local) return;
    let mounted = true;
    const poll = async () => {
      try {
        const response = await fetch("/api/fleet", {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw Error();
        const value = await response.json();
        if (mounted) {
          setLive(value);
          setError(false);
        }
      } catch {
        if (mounted) setError(true);
      }
    };
    void poll();
    const timer = setInterval(poll, 15000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [local]);
  const [history, setHistory] = useState(false);
  const data = history ? previous : (live ?? latest ?? previous);
  if (!data) return null;
  const { meta, schedule, repos } = data;
  const archived = history || !live;
  const complete = schedule.complete;
  const stale = error || Date.now() - Date.parse(data.updated) > 390000;
  const status = complete
    ? !archived
      ? "Completed"
      : "Recorded"
    : stale
      ? "Last known state"
      : "Monitoring";
  const progress = Math.min(100, schedule.elapsedMs / 288000);
  return (
    <article className="shift-report">
      <div className="sr-head">
        <div>
          <div className="sr-eyebrow">
            <Radio />
            {status} &nbsp; / &nbsp; {meta.id}
          </div>
          <h2>{repos.length} repositories, one shift</h2>
          <p>
            {new Date(meta.started).toLocaleDateString("en-GB", {
              timeZone: "UTC",
              day: "numeric",
              month: "short",
              year: "numeric",
            })}{" "}
            · Started {meta.started.slice(11, 19)} UTC · {schedule.boots}{" "}
            {schedule.boots === 1 ? "boot" : "boots"} · {schedule.missed} missed ·{" "}
            {schedule.failures} failed polls
          </p>
        </div>
        <div className="sr-clock">
          <div>
            <Timer />
            {duration(schedule.elapsedMs)}
          </div>
          <Progress.Root value={progress} aria-label="Eight-hour shift progress">
            <Progress.Indicator style={{ transform: "translateX(-" + (100 - progress) + "%)" }} />
          </Progress.Root>
          <span>
            {complete
              ? schedule.uninterrupted
                ? "Uninterrupted"
                : "Continuity unverified"
              : "Elapsed at last receipt"}
          </span>
        </div>
      </div>
      {meta.id === "night-07" &&
        complete &&
        meta.revision === latest?.meta.revision &&
        meta.started === latest?.meta.started && (
          <>
            <RepairStories />
            <Setbacks />
          </>
        )}
      <div className="sr-switch">
        <strong>{data.samples.filter((s) => s.outcome === "poll").length} polls returned</strong>
        <span>
          {
            new Set(
              data.samples
                .filter((s) => s.outcome === "poll" && JSON.parse(s.detail).analysis)
                .map((s) => s.action),
            ).size
          }{" "}
          repositories with matching Sonar analyses
        </span>
        {previous && latest && (
          <button type="button" onClick={() => setHistory(!history)}>
            {history ? "Return to latest shift" : "Compare night-06"}
          </button>
        )}
      </div>
      <Timeline key={meta.id} data={data} />
      <div className="sr-columns">
        {repos.map((item) => (
          <Reviews key={item.repo} item={item} />
        ))}
      </div>
      <div className="sr-foot">
        <Fingerprint />
        <span>
          Worker{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href={gh + "Manav9547/nightops/commit/" + meta.revision}
          >
            {meta.revision.slice(0, 9)}
          </a>
        </span>
        <span>Updated {data.updated.slice(11, 19)} UTC</span>
        {archived && (
          <a href={gh + "Manav9547/nightops/tree/main/runs/" + meta.id}>All receipts ↗</a>
        )}
      </div>
    </article>
  );
}
