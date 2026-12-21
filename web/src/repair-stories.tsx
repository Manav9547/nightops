import { Tabs } from "radix-ui";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Fingerprint,
  GitPullRequestDraft,
  RotateCcw,
} from "lucide-react";
import "./repair-stories.css";

type Receipt = {
  seq: number;
  utc: string;
  action: string;
  outcome: string;
  detail: string;
  digest: string;
};
type Repair = {
  issue: { path: string; rule: string; line: number };
  failures: string[];
  tests: number;
  draft: { number: number; commit: string };
  scan: { before: number; after: number; gate: string };
};
type Repository = {
  repo: string;
  repair?: Repair;
  confirmed?: { gate: string };
};
type Handover = { repos: Repository[]; recent: Receipt[] };
type Retest = {
  before: { tests: number; failed: string[] };
  after: { tests: number; failed: string[] };
};
const archive = import.meta.glob<string>(
  [
    "../../runs/night-07-followup/cloud.json",
    "../../runs/night-07/handover.json",
    "../../runs/night-07-followup/handover.json",
    "../../runs/night-07/events.jsonl",
  ],
  { eager: true, query: "?raw", import: "default" },
);
function handover(run: string): Handover {
  return JSON.parse(
    archive[`../../runs/${run}/handover.json`] ?? '{"repos":[],"recent":[]}',
  ) as Handover;
}
const cloud = JSON.parse(archive["../../runs/night-07-followup/cloud.json"] ?? "{}");
const night = handover("night-07");
const followup = handover("night-07-followup");
const events = (archive["../../runs/night-07/events.jsonl"] ?? "")
  .split(/\r?\n/)
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line) as Receipt);
const recovery = events.filter(
  (event) =>
    event.action === "Manav9547/GlobalLaunchAI" &&
    ["terminated", "resume.completed", "reconciled", "draft"].includes(event.outcome),
);
const dossiers = [
  {
    id: "score",
    label: "Score bounds",
    repo: "Manav9547/GlobalLaunchAI",
    source: night,
    title: "An inverted score can no longer exceed 1.",
    description: "Clamp the score to 0–1, without changing nulls or fractions.",
  },
  {
    id: "names",
    label: "Company names",
    repo: "Manav9547/DALL-NEXUS",
    source: night,
    title: "A company name keeps its letters.",
    description: "Strip a suffix only at a word boundary. Zinc and Syncorp survive intact.",
  },
  {
    id: "config",
    label: "Config output",
    repo: "Manav9547/company-brain",
    source: followup,
    title: "Less branching. The same redacted output.",
    description:
      "The worker rejected an overlong plan during the shift. A separate retry simplified the display while preserving redaction.",
  },
];
const github = "https://github.com/";
const receipts = `${github}Manav9547/nightops/blob/main/runs/night-07/events.jsonl`;

function Counterexample({ id, repair }: { id: string; repair: Repair }) {
  return (
    <div className="rs-example">
      <div className="rs-overline">
        {id === "config" ? "Output preserved" : "Counterexample → corrected"}
      </div>
      {id === "score" ? (
        <>
          <div className="rs-input">
            <b>−1</b>
            <span>of 100 · inverted</span>
          </div>
          <div className="rs-transform">
            <del>1.01</del>
            <span role="img" aria-label="becomes">→</span>
            <strong>1.00</strong>
          </div>
          <div className="rs-example-note">Negative input, no score above one.</div>
        </>
      ) : id === "names" ? (
        <>
          <div className="rs-input">
            <b>Zinc</b>
            <span>company name</span>
          </div>
          <div className="rs-transform">
            <del>z</del>
            <span role="img" aria-label="becomes">→</span>
            <strong>zinc</strong>
          </div>
          <div className="rs-example-note">The letters “inc” belong to the name.</div>
        </>
      ) : (
        <>
          <div className="rs-redacted">
            <span aria-hidden="true">••••••••</span>
            <Check aria-hidden="true" /> unchanged
          </div>
          <div className="rs-transform">
            <del>{repair.scan.before}</del>
            <span role="img" aria-label="becomes">→</span>
            <strong>{repair.scan.after}</strong>
            <small>
              S3923
              <br />
              findings
            </small>
          </div>
          <div className="rs-example-note">Redaction stays upstream of display.</div>
        </>
      )}
    </div>
  );
}

function eventText(row: Receipt) {
  if (row.outcome === "draft")
    return ["One draft recorded", "Draft #" + row.detail + " · " + row.digest];
  const d = JSON.parse(row.detail);
  if (row.outcome === "terminated")
    return [
      d.stage === "verified"
        ? "Stopped after verification"
        : "Stopped after GitHub accepted the draft",
      d.signal + " · process " + d.pid,
    ];
  if (row.outcome === "reconciled")
    return ["Found the existing pull request", d.attempts + " edit attempt · " + row.digest];
  return ["Restored the verified edit", d.execution + " · SHA-256 " + d.digest.slice(0, 16) + "…"];
}
export function RepairStories() {
  return (
    <section className="repair-stories" aria-label="Archived repair evidence">
      <Tabs.Root defaultValue="score">
        <div className="rs-topline">
          <span className="rs-overline">
            <Fingerprint aria-hidden="true" /> Two shift drafts + one follow-up
          </span>
          <span className="rs-human">Unmerged · human review required</span>
        </div>
        <Tabs.List className="rs-tabs" aria-label="Repair dossiers">
          {dossiers.map((story, index) => (
            <Tabs.Trigger key={story.id} value={story.id} className="rs-tab">
              <span className="rs-index">0{index + 1}</span>
              {story.label}
              {story.id === "config" && <small>Post-shift</small>}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {dossiers.map((story) => {
          const repository = story.source.repos.find((item) => item.repo === story.repo);
          const repair = repository?.repair;
          if (!repair)
            return (
              <Tabs.Content key={story.id} value={story.id} className="rs-content">
                <p>Repair receipt unavailable.</p>
              </Tabs.Content>
            );
          const receipt = (story.id === "config" ? story.source.recent : events).find(
            (item) => item.action === story.repo && item.outcome === "retested",
          );
          const retest = receipt ? (JSON.parse(receipt.detail) as Retest) : null;
          const diff = `${github}${story.repo}/pull/${repair.draft.number}/files`;
          return (
            <Tabs.Content key={story.id} value={story.id} className="rs-content">
              <div className="rs-story">
                <div className="rs-repository">
                  {story.repo}
                  {story.id === "config" && <span>After the shift</span>}
                </div>
                <h3>{story.title}</h3>
                <p>{story.description}</p>
                <div className="rs-facts">
                  <span>
                    <b>
                      {retest?.before.failed.length ?? repair.failures.length} →{" "}
                      {retest?.after.failed.length ?? "—"}
                    </b>{" "}
                    failed tests
                  </span>
                  <span>
                    <b>{retest?.after.tests ?? repair.tests}</b> tests
                  </span>
                  <a href={diff} target="_blank" rel="noreferrer">
                    <GitPullRequestDraft aria-hidden="true" /> Draft #{repair.draft.number}
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
                <div className="rs-scope">
                  <Check aria-hidden="true" />
                  <span>
                    Local Sonar · 1 file · {repair.scan.before} → {repair.scan.after} findings
                    <br />
                    <code>{repair.issue.path}</code>
                  </span>
                </div>
                <div className="rs-cloud">
                  {story.id === "config" ? (
                    cloud.commit === repair.draft.commit ? (
                      <a
                        href="https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=3"
                        target="_blank"
                        rel="noreferrer"
                      >
                        SonarCloud {cloud.gate} · {cloud.newIssues} new issues ↗
                      </a>
                    ) : (
                      "Cloud unconfirmed"
                    )
                  ) : (
                    "Local checks only · Cloud project unavailable"
                  )}
                </div>
              </div>
              <Counterexample id={story.id} repair={repair} />
            </Tabs.Content>
          );
        })}
      </Tabs.Root>
      <details className="rs-recovery">
        <summary>
          <RotateCcw aria-hidden="true" />
          <span>
            Crash evidence <span className="rs-recovery-hint"> / two stops, one draft</span>
          </span>
          <ChevronDown className="rs-chevron" aria-hidden="true" />
        </summary>
        <div className="rs-recovery-body">
          <p>
            The supervisor killed the GlobalLaunchAI process after verification and again after
            GitHub accepted the draft. Both restarts used the same edit and workflow ID. The worker
            found draft #1 without opening a duplicate.
          </p>
          <ol>
            {recovery.map((event) => (
              <li key={event.seq} data-outcome={event.outcome}>
                <time dateTime={event.utc}>{event.utc.slice(11, 19)} UTC</time>
                <div>
                  <b>{eventText(event)[0]}</b>
                  <pre>{eventText(event)[1]}</pre>
                </div>
              </li>
            ))}
          </ol>
          <a href={receipts} target="_blank" rel="noreferrer">
            Raw receipt archive on GitHub <ArrowUpRight aria-hidden="true" />
          </a>
        </div>
      </details>
    </section>
  );
}
