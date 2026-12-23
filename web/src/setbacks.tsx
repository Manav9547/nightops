import { TriangleAlert } from "lucide-react";
import "./setbacks.css";

type Receipt = { role: string; action: string; outcome: string; utc: string };

const log = import.meta.glob<string>("../../runs/night-07/events.jsonl", {
  query: "?raw",
  import: "default",
  eager: true,
});
const receipts: Receipt[] = (log["../../runs/night-07/events.jsonl"] ?? "")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const blocked = receipts.filter((row) => row.role === "Fleet" && row.outcome === "blocked");
const kills = receipts.filter((row) => row.role === "Supervisor" && row.outcome === "terminated");
const unconnected = new Set(
  receipts
    .filter((row) => row.role === "Sentinel" && row.outcome === "poll")
    .map((row) => row.action),
);
for (const row of receipts as (Receipt & { detail: string })[]) {
  if (row.outcome === "poll" && JSON.parse(row.detail).gate !== "not connected")
    unconnected.delete(row.action);
}
const clock = (row?: Receipt) => row?.utc.slice(11, 16) ?? "";
const repo = "https://github.com/Manav9547/";

/** Failures and limits of night-07, counted from its receipts. */
export function Setbacks() {
  if (!blocked.length) return null;
  return (
    <section className="setbacks" aria-labelledby="setbacks-title">
      <h3 id="setbacks-title">
        <TriangleAlert aria-hidden="true" />
        What went wrong
      </h3>
      <ul>
        <li>
          <strong>Company Brain got no fix, and it was NightOps’ fault.</strong>
          <p>
            The planner wrote 308 characters against its own 300-character limit. Each retry
            reloaded the same rejected answer. The repair was blocked {blocked.length} times between{" "}
            {clock(blocked[0])} and {clock(blocked.at(-1))} UTC, and no draft was opened.
          </p>
          <small>
            Fixed after the shift in <a href={repo + "nightops/pull/33"}>PR #33</a>. A separate run
            then opened <a href={repo + "company-brain/pull/3"}>draft #3</a>.
          </small>
        </li>
        <li>
          <strong>{unconnected.size} of 5 repositories had no SonarQube Cloud project.</strong>
          <p>
            The two Python fixes only had focused tests and a local Sonar scan. Neither full
            application was run.
          </p>
          <small>
            Both drafts{" "}
            <a href={repo + "nightops/tree/main/runs/night-07-cloud"}>passed SonarCloud</a> on
            December 23, after the owner connected them.
          </small>
        </li>
        <li>
          <strong>The repair process was killed {kills.length} times, on purpose.</strong>
          <p>
            The second kill came right after GitHub accepted a draft.
            After the restart, NightOps found that draft and did not open another.
          </p>
          <small>Expand “Crash evidence” above for the receipts.</small>
        </li>
      </ul>
    </section>
  );
}
