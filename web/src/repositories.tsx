import { useCallback, useEffect, useRef, useState } from "react";
import { Switch } from "radix-ui";
import {
  ArrowUpRight,
  ArrowRight,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  FlaskConical,
  Github,
  Radio,
  ScanSearch,
  Radar,
  BookOpen,
  ServerCog,
} from "lucide-react";
import { inspectRepo, publicRead, projectKey, type Profile } from "../../src/catalog";
import { family, rules } from "../../src/rule-book";
import { repository } from "../../src/discovery";
import { candidates, type ProjectJob } from "../../src/targets";
import { RepairLog } from "./repair-log";
import { Modal } from "./ui";
import capture from "../../runs/external-01/repair.json";
import "./repositories.css";
type Job = ProjectJob & { profile?: Profile };
type State = { jobs: Job[]; localScan: boolean; draft: string };
const endpoint = "/api/repositories",
  cache = "nightops.projects.v2";
const empty: State = { jobs: [], localScan: false, draft: "" };
type Bookmark = { repo: string; sonar: string };
function remembered(): Bookmark[] {
  try {
    const rows = JSON.parse(localStorage.getItem(cache) ?? "[]");
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, 8).map((row) => ({
      repo: repository(row.repo),
      sonar: row.sonar ? projectKey(row.sonar) : "",
    }));
  } catch {
    return [];
  }
}
function bookmark(repo: string, sonar: string, remove = false) {
  try {
    const key = repository(repo);
    const keep = remembered().filter((item) => item.repo.toLowerCase() !== key.toLowerCase());
    if (!remove) keep.push({ repo: key, sonar: sonar ? projectKey(sonar) : "" });
    localStorage.setItem(cache, JSON.stringify(keep.slice(-8)));
    return true;
  } catch {
    return false;
  }
}
async function post(body: Record<string, string>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Check the public repository name, project key and GitHub rate limit.");
  return res.json();
}
function upsert(pages: Profile[], page: Profile) {
  if (pages.some((p) => p.repo === page.repo))
    return pages.map((p) => (p.repo === page.repo ? page : p));
  return [...pages, page].slice(-8);
}
const explain = (rule: string, path: string) =>
  ({
    "typescript:S2871": "Specify how strings should sort",
    "typescript:S6759": "Mark component props read-only",
    "typescript:S7773": "Use a static Number method",
    "javascript:S7773": "Use a static Number method",
  })[rule] ??
  rules[family(rule, path) as keyof typeof rules] ??
  rule;
function Meter({ page }: Readonly<{ page?: Profile }>) {
  return (
    <span className="mini-scope" aria-hidden="true">
      <span />
      <span />
      <span />
      <i />
      <b className={page?.analysis && page.total ? "attention" : ""} />
    </span>
  );
}
export function Repositories({ local, active }: Readonly<{ local: boolean; active: boolean }>) {
  const [pages, setPages] = useState<Profile[]>([]);
  const [selected, select] = useState("");
  const [root, setRoot] = useState<string | null>(null);
  const [input, setInput] = useState(""),
    [key, setKey] = useState("");
  const [watch, setWatch] = useState(false),
    [busy, loading] = useState(""),
    [fault, error] = useState("");
  const [state, update] = useState<State>(empty);
  const [issue, pick] = useState("");
  const [confirm, setConfirm] = useState("");
  const [evidence, showEvidence] = useState(location.hash === "#external");
  const [step, showStep] = useState(capture.log.length);
  const [replay, play] = useState(false);
  useEffect(() => {
    if (!replay || !active || !evidence) return;
    if (step >= capture.log.length) {
      play(false);
      return;
    }
    const timer = setTimeout(() => showStep(step + 1), 1050);
    return () => clearTimeout(timer);
  }, [active, evidence, replay, step]);
  const [offline, disconnect] = useState(false);
  const restored = useRef(false);
  const applied = useRef(new Set<string>());
  const activePage = pages.find((p) => p.repo === selected) ?? pages[0];
  const running = state.jobs.some((j) => j.status === "working");
  const job = state.jobs.find((j) => j.repo === activePage?.repo && j.sha === activePage.sha);
  const project =
    activePage?.projects.find((p) => p.root + "@" + p.manager === root) ??
    activePage?.projects.find((p) => p.supported) ??
    activePage?.projects[0];
  const choices = activePage && project?.supported ? candidates(activePage, project.root) : [];
  const finding = choices.find((i) => i.id === issue) ?? choices[0];
  const draft =
    activePage &&
    state.draft === activePage.repo &&
    activePage.sonar.startsWith("local:") &&
    state.localScan;

  useEffect(() => {
    if (!local || !active) return;
    let stop = false;
    async function read() {
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) throw Error();
        const data: State = await response.json();
        if (stop) return;
        update(data);
        disconnect(false);
        for (const recent of data.jobs) {
          const page = recent.profile;
          if (!page || applied.current.has(recent.started)) continue;
          applied.current.add(recent.started);
          setPages((prev) =>
            prev.some((p) => p.repo === page.repo && p.sha === page.sha && p.checked < page.checked)
              ? upsert(prev, page)
              : prev,
          );
        }
      } catch {
        if (!stop) disconnect(true);
      }
    }
    void read();
    const timer = setInterval(read, running ? 1200 : 5500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [local, active, running]);
  const connect = useCallback(
    async (name: string, sonar: string, focus = true) => {
      loading(name || "Inspecting");
      error("");
      try {
        const repo = repository(name.trim());
        if (sonar) projectKey(sonar);
        const profile: Profile = local
          ? (await post({ action: "inspect", repo, sonar })).profile
          : await inspectRepo(repo, sonar, publicRead);
        setPages((prev) => upsert(prev, profile));
        if (focus) {
          if (!bookmark(repo, sonar))
            error("Browser storage unavailable. Changes last until refresh.");
          select(profile.repo);
          setRoot(null);
          pick("");
          setInput("");
          setKey("");
        }
      } catch {
        error(
          "Could not inspect " +
            name +
            ". Use a public GitHub owner/repo and a valid Sonar key. Check access or API limits.",
        );
      } finally {
        loading("");
      }
    },
    [local],
  );
  useEffect(() => {
    if (!active || restored.current) return;
    restored.current = true;
    void (async () => {
      for (const item of remembered()) await connect(item.repo, item.sonar, false);
    })();
  }, [active, connect]);
  useEffect(() => {
    if (!watch || !pages.length || running) return;
    const timer = setInterval(async () => {
      for (const p of pages) await connect(p.repo, p.sonar, false);
    }, 300000);
    return () => clearInterval(timer);
  }, [watch, pages, running, connect]);
  async function start(action: string) {
    if (!activePage || !project) return;
    setConfirm("");
    loading(action);
    error("");
    try {
      const { repo, sha, sonar, analysis } = activePage;
      const { job } = await post({
        repo,
        sha,
        sonar,
        analysis,
        action,
        issue: finding?.id ?? "",
        root: project.root,
      });
      update((prev) => ({ ...prev, jobs: [...prev.jobs.filter((j) => j.repo !== repo), job] }));
    } catch {
      error("Could not start. Check local configuration and any running jobs.");
    } finally {
      loading("");
    }
  }
  const reading = !!busy || offline;
  const locked = reading || running;
  return (
    <div className="fleet" hidden={!active}>
      <form
        className="intake"
        onSubmit={(e) => {
          e.preventDefault();
          void connect(input, key.trim());
        }}
      >
        <div className="field">
          <Github />
          <input
            required
            aria-label="Public GitHub repository"
            placeholder="https://github.com/owner/repository"
            value={input}
            maxLength={300}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <div className="field sonarKey">
          <ScanSearch />
          <input
            aria-label="Sonar project key"
            placeholder="Sonar key · optional"
            value={key}
            maxLength={180}
            onChange={(e) => setKey(e.target.value)}
          />
        </div>
        <button type="submit" className="primary" disabled={reading}>
          <Plus />
          {busy && busy === input ? "Inspecting…" : "Connect repo"}
        </button>
        <label htmlFor="watch-repos">Watch · 5m</label>
        <Switch.Root
          className="watch"
          id="watch-repos"
          checked={watch}
          disabled={!pages.length}
          onCheckedChange={setWatch}
        >
          <Switch.Thumb />
        </Switch.Root>
      </form>
      <div className="assist">
        <span>
          {watch
            ? "Refreshing public checks every five minutes while this tab is open."
            : local
              ? "Public repositories only. Connecting reads metadata. Repairs require a separate action."
              : "Live public GitHub data · repair controls run in the local console."}
        </span>
        <button className="link" type="button" onClick={() => setConfirm("guide")}>
          <BookOpen />
          Setup guide
        </button>
      </div>
      {offline && (
        <p className="warn" role="alert">
          Disconnected from local runner. Showing the last observation.
        </p>
      )}
      {fault && (
        <p role="alert" className="warn">
          {fault}
        </p>
      )}
      <div className="fleetCards">
        {pages.map((p) => (
          <button
            key={p.repo}
            type="button"
            onClick={() => {
              select(p.repo);
              setRoot(null);
              pick("");
            }}
            aria-pressed={p === activePage}
            className="repoCard"
          >
            <Meter page={p} />
            <span>
              <small>{p.repo.split("/")[0]} /</small>
              <strong>{p.repo.split("/")[1]}</strong>
              <small>
                {p.projects[0]?.language ?? p.language} ·{" "}
                {p.analysis
                  ? p.total === 1
                    ? "1 finding"
                    : p.total + " findings"
                  : "Sonar " + p.gate}
              </small>
            </span>
          </button>
        ))}
      </div>
      <section className="recordExternal panel">
        <div className="fleetHead">
          <FlaskConical />
          <strong>Company Brain · draft #1</strong>
          <span>Recorded run · 20 Dec 2026</span>
          <span className="push">63 tests · one-line fix</span>
          <button
            type="button"
            className="link"
            aria-expanded={evidence}
            onClick={() => showEvidence(!evidence)}
          >
            {evidence ? "Hide evidence" : "Review the repair"} <ArrowRight />
          </button>
        </div>
        {evidence && (
          <>
            <div className="evidenceIntro">
              <p>
                SonarQube flagged two alphabetical sorts. Tirion proposed a comparator for the
                string set on line 72. The first baseline stopped before publication. Omega reused
                the saved edit on retry. Line 76 remains open.
              </p>
              <div className="repair-actions">
                <button
                  className="secondary"
                  type="button"
                  onClick={() => {
                    if (step === capture.log.length) showStep(1);
                    play(!replay);
                  }}
                >
                  {replay
                    ? "Pause replay"
                    : step === capture.log.length
                      ? "Replay verification"
                      : "Resume replay"}
                </button>
                <span>
                  {step} / {capture.log.length} · condensed
                </span>
                <a href="https://github.com/Manav9547/nightops/tree/main/runs/external-01">
                  Source evidence <ArrowUpRight />
                </a>
              </div>
            </div>
            <RepairLog
              job={{
                ...capture,
                status: step === capture.log.length ? "complete" : "working",
                log: capture.log.slice(0, step),
                result: step === capture.log.length ? capture.result : undefined,
              }}
            />
          </>
        )}
      </section>
      {!activePage && evidence ? null : !activePage ? (
        <div className="firstLook panel">
          <div className="scopeArt">
            <Meter />
          </div>
          <div>
            <span className="fleetTag">01 &nbsp; / &nbsp; CONNECT GITHUB</span>
            <h2>What's running tonight?</h2>
            <p>
              Enter a public repository above. NightOps finds the default branch, test commands and
              available quality checks.
            </p>
            <button
              type="button"
              className="secondary"
              disabled={reading}
              onClick={() => connect("Manav9547/company-brain", "")}
            >
              Try company-brain <ArrowRight />
            </button>
          </div>
        </div>
      ) : (
        <section className="fleetDetail panel">
          <div className="fleetHead">
            <FolderGit2 />
            <a href={"https://github.com/" + activePage.repo} target="_blank" rel="noreferrer">
              {activePage.repo}
              <ArrowUpRight />
            </a>
            <span>
              <GitBranch />
              {activePage.branch}
            </span>
            <a
              href={"https://github.com/" + activePage.repo + "/commit/" + activePage.sha}
              target="_blank"
              rel="noreferrer"
            >
              <GitCommitHorizontal />
              {activePage.sha.slice(0, 9)}
            </a>
            <span className="push">
              {busy === activePage.repo
                ? "Refreshing…"
                : "Checked " +
                  activePage.checked.slice(0, 10) +
                  " · " +
                  activePage.checked.slice(11, 19) +
                  " UTC"}
            </span>
            <button
              type="button"
              className="icon"
              aria-label="Refresh repository"
              disabled={reading}
              onClick={() => connect(activePage.repo, activePage.sonar, false)}
            >
              <RefreshCw />
            </button>
            <button
              type="button"
              className="icon"
              aria-label="Remove from watchlist"
              disabled={job?.status === "working"}
              onClick={() => {
                bookmark(activePage.repo, "", true);
                setPages(pages.filter((p) => p !== activePage));
                setRoot(null);
                pick("");
              }}
            >
              <Trash2 />
            </button>
          </div>
          {activePage.partial && <p className="warn">Partial discovery. Repairs are disabled.</p>}
          <div className="fleetBody">
            <div>
              <div className="fleetTag">
                <Terminal /> 01 / PACKAGE
              </div>
              {project ? (
                <>
                  <select
                    aria-label="Project folder"
                    value={project.root + "@" + project.manager}
                    onChange={(e) => {
                      setRoot(e.target.value);
                      pick("");
                    }}
                  >
                    {activePage.projects.map((p) => (
                      <option key={p.root + "@" + p.manager} value={p.root + "@" + p.manager}>
                        {p.root || "/"} · {p.framework || p.language} · {p.manager}
                      </option>
                    ))}
                  </select>
                  <p>
                    {project.language} ·{" "}
                    {project.supported ? "Supported npm plan" : "Inspection only"}
                  </p>
                  <div className="commands">
                    <code>{project.test || "No test detected"}</code>
                    <code>{project.build || "No build detected"}</code>
                  </div>
                </>
              ) : (
                <p>No supported manifest found. Monitoring checks only.</p>
              )}
            </div>
            <div>
              <div className="fleetTag">
                <Radio /> 02 / SIGNALS
              </div>
              <div className="signalRow">
                GitHub Actions <b>{activePage.ci}</b>
              </div>
              <div className="signalRow">
                SonarQube {activePage.sonar.startsWith("local:") ? "Local" : "Cloud"}
                <b className={activePage.gate === "OK" ? "good" : ""}>{activePage.gate}</b>
              </div>
              <p>
                {activePage.analysis
                  ? activePage.total + " unresolved · " + activePage.analysis.slice(0, 10)
                  : "No confirmed analysis at this SHA."}
              </p>
              {local && state.localScan && project?.supported && (
                <button
                  type="button"
                  className="secondary"
                  disabled={locked}
                  onClick={() => start("scan")}
                >
                  <Radar />
                  Scan locally
                </button>
              )}
            </div>
            <div>
              <div className="fleetTag">
                <ShieldCheck /> 03 / REPAIR
              </div>
              {finding ? (
                <>
                  <select
                    aria-label="Finding"
                    value={finding.id}
                    onChange={(e) => pick(e.target.value)}
                  >
                    {choices.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.rule.split(":").at(-1)} · {i.path.split("/").at(-1)}:{i.line}
                      </option>
                    ))}
                  </select>
                  <p>{explain(finding.rule, finding.path)}</p>
                  {local ? (
                    <div className="repair-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={locked}
                        onClick={() => setConfirm("patch")}
                      >
                        <FlaskConical />
                        Verify patch
                      </button>
                      {draft && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={locked}
                          onClick={() => setConfirm("draft")}
                        >
                          Open draft
                        </button>
                      )}
                    </div>
                  ) : (
                    <p>Open the local runner for Tirion and Docker.</p>
                  )}
                </>
              ) : (
                <>
                  <b>Observing only</b>
                  <p>
                    {!project?.supported
                      ? "This package does not match the npm sandbox."
                      : activePage.analysis
                        ? "No eligible finding with the current checks."
                        : "Connect a matching Sonar analysis to enable repairs."}
                  </p>
                </>
              )}
            </div>
          </div>
          {job && <RepairLog job={job} />}
          {activePage.findings.length > 0 && (
            <details className="issues">
              <summary>
                Open findings · {activePage.findings.length} of {activePage.total}
              </summary>
              {activePage.findings.map((i) => (
                <a
                  key={i.id}
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://github.com/" +
                    activePage.repo +
                    "/blob/" +
                    activePage.sha +
                    "/" +
                    i.path +
                    "#L" +
                    i.line
                  }
                >
                  <strong>{i.severity}</strong>
                  {i.rule} · {i.path}:{i.line}
                  <ArrowUpRight />
                </a>
              ))}
            </details>
          )}
        </section>
      )}
      {confirm && (
        <Modal
          name={
            confirm === "guide"
              ? "Connect a repository"
              : confirm === "draft"
                ? "Verify and open draft"
                : "Verify a repair"
          }
          desc={
            confirm === "guide"
              ? "GitHub · SonarQube · Docker"
              : activePage.repo + " · " + activePage.sha.slice(0, 9)
          }
          close={() => setConfirm("")}
        >
          {confirm === "guide" ? (
            <>
              <p>
                1. Paste a full public GitHub URL or owner/repo. The last eight repositories stay in
                this browser.
              </p>
              <p>
                2. Add a SonarQube Cloud project key if it differs from owner_repo. NightOps matches
                the latest analysis to the default branch commit.
              </p>
              <p>
                3. Choose a package. Local repair needs gh, Tirion and Docker. The watch switch
                refreshes checks without spending model credits.
              </p>
              <a href="https://github.com/Manav9547/nightops/blob/main/docs/operations.md#external-repositories">
                Open setup instructions ↗
              </a>
            </>
          ) : (
            <>
              <p>
                {finding?.rule} · {finding?.path}:{finding?.line}
              </p>
              <p>
                Send a short public code excerpt to Tirion and run the package’s tests and build in
                isolated containers. Uses model credits.
              </p>
              <p>
                {confirm === "draft"
                  ? "After verification, create a branch and one unmerged draft pull request."
                  : "Download a local patch. GitHub stays unchanged."}
              </p>
              <button
                type="button"
                className="primary"
                disabled={locked}
                onClick={() => start(confirm)}
              >
                <ServerCog />
                {confirm === "draft" ? "Run and create draft" : "Run verification"}
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
