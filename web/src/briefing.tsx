import { useState } from "react";
import {
  ArrowUpRight,
  GitPullRequest,
  ShieldCheck,
  ArrowRight,
  Files,
  ArrowDownToLine,
} from "lucide-react";
import { repair, watch, time, type Receipt } from "./data";
import "./briefing.css";

const repo = "https://github.com/Manav9547/nightops";
const log = (id: string, seq?: number) =>
  repo + "/blob/main/runs/" + id + "/events.jsonl" + (seq ? "#L" + seq : "");
const events = watch.events;
const polls = events.filter((e) => e.action === "scan" || e.action === "outage");
const scans = polls.filter((e) => e.action === "scan");
const misses = polls.filter((e) => e.action === "outage");
const gates = events.filter((e) => e.action === "sonar" && e.outcome === "passed");
const contracts = events.filter((e) => e.action === "contract" && e.outcome === "passed");
const ms = (e: Receipt) => Date.parse(e.utc);
const span = (n: number) =>
  [3600000, 60000, 1000]
    .map((unit, i) => String(Math.floor(n / unit) % (i ? 60 : 100)).padStart(2, "0"))
    .join(":");
const start = events[0],
  finish = events.at(-1)!;
const moments = [start, ...scans, finish];
const longest = Math.max(...moments.slice(1).map((e, i) => ms(e) - ms(moments[i])));
const draft = repair.events.find((e) => e.action === "draft")!;
const steps = repair.events.filter((e) =>
  ["reproduce", "proposal", "isolation", "draft", "remote"].includes(e.action),
);
const labels = ["Reproduced", "Proposed", "Verified", "Drafted", "Checks passed"];
function Signal() {
  const [cursor, select] = useState(polls.indexOf(misses[0]));
  const row = polls[cursor];
  const outage = row.action === "outage";
  const next = polls.slice(cursor + 1).find((e) => e.action === "scan");
  const progress = (100 * cursor) / (polls.length - 1);
  function advance() {
    select(polls.findIndex((e) => e === (misses.find((m) => m.seq > row.seq) ?? misses[0])));
  }
  return (
    <section className="br-watch">
      <div className="br-line">
        <h2>Eight hours on watch</h2>
        <a href={log(watch.id)}>
          Raw log <ArrowUpRight />
        </a>
      </div>
      <div className="br-meta">
        {watch.id} · {time(start.utc)} – {time(finish.utc)} UTC · {span(ms(finish) - ms(start))}{" "}
        elapsed
      </div>
      <div className="br-stats">
        {[
          [gates.length, "Sonar passes"],
          [contracts.length, "Contract passes"],
          [misses.length, "Missed polls"],
          [span(longest).slice(3), "Longest gap"],
        ].map(([n, label]) => (
          <div key={label}>
            <strong>{n}</strong>
            {label}
          </div>
        ))}
      </div>
      <div className="br-line">
        <small>Poll history · {polls.length} attempts</small>
        <button type="button" onClick={advance}>
          Next outage <ArrowRight />
        </button>
      </div>
      <div className="br-track">
        {polls.map((e) => (
          <span
            aria-hidden="true"
            key={e.seq}
            className={e.action === "outage" ? "br-miss" : ""}
            style={{ height: e.action === "outage" ? "100%" : Math.min(92, 28 + e.ms / 180) + "%" }}
          />
        ))}
        <i style={{ left: progress + "%" }} />
        <input
          type="range"
          aria-label="Inspect a scheduled poll"
          min={0}
          max={polls.length - 1}
          value={cursor}
          onChange={(e) => select(Number(e.target.value))}
          aria-valuetext={time(row.utc) + " UTC · " + row.action}
        />
      </div>
      <div className="br-axis">
        <span>{time(start.utc)}</span>
        <span>UTC</span>
        <span>{time(finish.utc)}</span>
      </div>
      <div className="br-poll" aria-live="polite">
        <div>
          <strong>
            {time(row.utc)} · {outage ? row.detail : "CI success · Sonar OK"}
          </strong>
          <p>
            {outage && next ? "Next successful scan at " + time(next.utc) + " UTC." : row.detail}
          </p>
        </div>
        <a href={log(watch.id, row.seq)}>#{row.seq} ↗</a>
      </div>
      <p>
        {scans.length} completed scans checked {new Set(gates.map((e) => e.detail)).size} Sonar
        analysis on <a href={repo + "/commit/" + start.detail}>{start.detail.slice(0, 7)}</a>. Amber
        marks a failed poll. Mint bar height shows response time. The worker recovered
        automatically.
      </p>
    </section>
  );
}
export function Briefing({ open }: { open: (id: string) => void }) {
  return (
    <article className="briefing">
      <div className="br-grid">
        <section className="br-decision">
          <div className="br-line">
            <span className="br-tag">
              <GitPullRequest /> Review requested
            </span>
            <a href={draft.detail}>
              Draft #14 <ArrowUpRight />
            </a>
          </div>
          <h2>
            One booking.
            <br />
            Two different keys.
          </h2>
          <p>
            A network split inside <b>ü</b> changed the stored booking key. Retrying the same
            request returned a conflict. Tirion proposed a one-line fix.
          </p>
          <div className="br-diff">
            <div>
              <span>Main</span>
              <code>Z��rich</code>
              <b>409 Conflict</b>
            </div>
            <div>
              <span>Draft</span>
              <code>Zürich</code>
              <b>200 Replay</b>
            </div>
          </div>
          <div className="br-test">
            <ShieldCheck /> Docker verified two failures, then two passes.
          </div>
          <p>
            Review the 64 KiB boundary and retry behavior. Recheck the draft against current main
            before any merge.
          </p>
          <div className="br-actions">
            <a className="br-cta" href={draft.detail + "/files"}>
              Inspect the diff <ArrowUpRight />
            </a>
            <button type="button" onClick={() => open(repair.id)}>
              Open incident <ArrowRight />
            </button>
          </div>
        </section>
        <Signal />
      </div>
      <section className="br-trail">
        <div className="br-line">
          <h2>How the draft got here</h2>
          <a href={draft.detail + "/checks"}>
            PR checks <ArrowUpRight />
          </a>
        </div>
        <p>
          {repair.id} · Separate repair run on 19 December. Hibernation broke continuity after the
          draft passed both checks. No repair was merged.
        </p>
        <div className="br-chain">
          {steps.map((e, i) => (
            <a key={e.seq} href={log(repair.id, e.seq)}>
              <small>{time(e.utc)} UTC</small>
              <strong>{labels[i]}</strong>
              {e.role} · #{e.seq} ↗
            </a>
          ))}
        </div>
        <details>
          <summary>Verification details and run history</summary>
          <p>
            The probe split UTF-8 bytes in the sample HTTP handler. CI and Sonar were green on main.
            The probe exposed a defect those checks missed. The draft preserves decoder state
            between chunks. Verification covered normal requests, multibyte keys, the body limit and
            single-write behavior.
          </p>
          {steps.map((e) => (
            <div key={e.seq} className="br-fact">
              <b>{e.role}</b> {e.detail}
              <code>{e.digest}</code>
            </div>
          ))}
          <p>
            <a href={log("night-03")}>night-03</a> ended in a reboot. Only{" "}
            <a href={log(watch.id)}>night-04</a> counts toward these eight hours. It monitored the
            pinned revision with publishing disabled. Inspect the{" "}
            <a href={repo + "/tree/main/runs/night-04"}>manifest and report</a> or run{" "}
            <code>npm run verify:submission</code>.
          </p>
        </details>
      </section>
      <div className="br-links">
        <button type="button" onClick={() => open(watch.id)}>
          <Files /> Browse all {events.length} receipts
        </button>
        <a href={repo + "/raw/refs/heads/main/runs/night-04/events.jsonl"}>
          <ArrowDownToLine /> Download JSONL
        </a>
        <a href={repo + "/blob/main/runs/night-04/morning.md"}>Markdown report ↗</a>
      </div>
    </article>
  );
}
