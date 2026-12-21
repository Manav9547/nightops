import { fork } from "node:child_process";
import type { Decision } from "./adjudicate.ts";
import type { Checks, Profile } from "./catalog.ts";
import { allows } from "./capability.ts";
import { confirmFile, ready, sourceAt } from "./contract-io.ts";
import { probe } from "./contracts.ts";
import type { Target } from "./fleet-policy.ts";
import type { Published } from "./fleet-repair.ts";
import { hash, type Ledger, type Receipt } from "./ledger.ts";
import { redact } from "./report.ts";

type Done = {
  result: Published;
  plan: Decision;
  baseline: Checks;
  restored: boolean;
  attempts: number;
};
type Message =
  | { type: "receipt"; receipt: Receipt }
  | { type: "checkpoint"; stage: string; digest: string }
  | { type: "blocked"; reason: string }
  | { type: "published"; value: Done };
export function contractState(t: Target, p: Profile, used: boolean) {
  if (
    !t.adapter ||
    t.mode !== "contract" ||
    p.repo !== t.repo ||
    p.branch !== t.branch ||
    p.sonar !== t.key ||
    !allows(p, t.adapter)
  )
    return "disabled";
  if (used) return "reserved";
  return ready(p, t.adapter.id === "redundant") ? "enabled" : "waiting";
}
function forward(db: Ledger, repo: string, r: Receipt) {
  const privateText = r.action === "advisory" || (r.action === "decision" && r.role === "Tirion");
  db.event(
    r.role,
    repo,
    r.action + "." + r.outcome,
    privateText ? hash(r.detail) : redact(r.detail).slice(0, 600),
    r.ms,
    r.digest,
  );
}
async function launch(db: Ledger, repo: string, stage: string, active: () => boolean) {
  return new Promise<Done | null>((resolve, reject) => {
    const worker = fork(
      new URL("../lab/contract-job.ts", import.meta.url),
      [repo, db.meta.id, db.meta.started, stage],
      {
        execArgv: [],
        env: { ...process.env, NIGHTOPS_REVISION: db.meta.revision },
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      },
    );
    const pid = worker.pid;
    const start = performance.now();
    let boundary = "",
      failure = "Contract subprocess failed",
      value: Done | undefined;
    db.event("Supervisor", repo, "launched", JSON.stringify({ pid, stage }));
    const timer = setInterval(() => {
      if (!active() || performance.now() - start > 1200000) worker.kill("SIGKILL");
    }, 1000);
    worker.on("message", (m: Message) => {
      if (m.type === "receipt") forward(db, repo, m.receipt);
      if (m.type === "published") value = m.value;
      if (m.type === "blocked") failure = m.reason;
      if (
        m.type === "checkpoint" &&
        m.stage === stage &&
        stage !== "normal" &&
        worker.kill("SIGKILL")
      )
        boundary = m.digest;
    });
    worker.on("error", () => {
      clearInterval(timer);
      reject(Error("Worker launch failed"));
    });
    worker.on("close", (code, signal) => {
      clearInterval(timer);
      if (boundary && code !== 0) {
        db.atomic(() => {
          db.save("interrupted:" + repo + ":" + stage, boundary);
          db.event(
            "Supervisor",
            repo,
            "terminated",
            JSON.stringify({ pid, stage, code, signal }),
            performance.now() - start,
            boundary,
          );
        });
        resolve(null);
      } else if (code === 0 && value) resolve(value);
      else reject(Error(failure));
    });
  });
}

export async function supervise(db: Ledger, t: Target, p: Profile, active: () => boolean) {
  const { repo, adapter } = t;
  const key = "published:" + repo;
  if (!adapter || contractState(t, p, !!db.read(key)) !== "enabled" || !active()) return;
  const tries = db.read<number>("starts:" + repo) ?? 0;
  if (tries >= 4 || db.read("veto:" + repo)) return;
  db.save("starts:" + repo, tries + 1);
  const stages = adapter.recovery ? ["verified", "published", "normal"] : ["normal"];
  for (const stage of stages) {
    if (db.read("interrupted:" + repo + ":" + stage)) continue;
    if (!active()) return;
    const complete = await launch(db, repo, stage, active).catch((e) => {
      if (e instanceof Error && e.message === "Contract decision vetoed")
        db.save("veto:" + repo, true);
      throw e;
    });
    if (!complete) continue;
    const { result, baseline, plan, restored, attempts } = complete;
    const verified = db.read<string>("interrupted:" + repo + ":verified");
    const published = db.read<string>("interrupted:" + repo + ":published");
    if (
      result.repo !== repo ||
      result.sha !== p.sha ||
      result.issue.path !== adapter.path ||
      !plan.selected ||
      !result.scan ||
      baseline.analysis !== result.analysis ||
      (verified && verified !== result.digest) ||
      (published && (published !== result.draft.commit || !restored))
    )
      throw Error("Recovery evidence mismatch");
    db.atomic(() => {
      db.save("baseline:" + repo, baseline);
      db.save(key, result);
      db.save("plan:" + repo, plan);
      db.event(
        "Supervisor",
        repo,
        restored ? "reconciled" : "completed",
        JSON.stringify({ attempts, execution: result.execution, digest: result.digest }),
        0,
        result.draft.commit,
      );
      db.event("Publisher", repo, "draft", String(result.draft.number), 0, result.draft.commit);
    });
    return;
  }
  throw Error("No verified result");
}

export async function confirmContract(db: Ledger, result: Published) {
  const { repo, draft, digest, issue } = result;
  const baseline = db.read<Checks>("baseline:" + repo);
  if (baseline?.analysis !== result.analysis) throw Error("No linked scan");
  const proof = await confirmFile(repo, draft.commit, digest, issue, baseline);
  db.save("confirmed:" + repo, proof);
  db.event("Inspector", repo, "rescanned", JSON.stringify(proof));
}

export async function retest(db: Ledger, t: Target, p: Profile, r: Published) {
  if (!t.adapter || p.sha !== r.sha) throw Error("Baseline moved");
  const before = await sourceAt(t.repo, p.sha, r.issue.path);
  const after = await sourceAt(t.repo, r.draft.commit, r.issue.path);
  if (hash(after) !== r.digest) throw Error("Recheck mismatch");
  const a = await probe(t.adapter.id, before);
  const b = await probe(t.adapter.id, after);
  if (
    JSON.stringify(a.failed) !== JSON.stringify(r.failures) ||
    b.failed.length ||
    b.tests !== r.tests ||
    a.tests !== r.tests
  )
    throw Error("Regression drift");
  db.event(
    "Inspector",
    t.repo,
    "retested",
    JSON.stringify({ before: a, after: b }),
    0,
    r.draft.commit,
  );
}
