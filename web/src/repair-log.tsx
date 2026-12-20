import * as React from "react";
import { CheckCircle2, Clock3, Download, ExternalLink, FileDiff, OctagonAlert } from "lucide-react";
import type { ProjectJob } from "../../src/targets";

// Apply the same redaction to visible text and the downloadable patch.
function redact(value: string) {
  return value
    .split("\n")
    .map((line) =>
      /PRIVATE KEY|gh[pousr]_|github_pat_|sk-[a-zA-Z0-9_-]{24}|AKIA[A-Z0-9]{16}|Bearer |password\s*=|api[_-]?key\s*=/i.test(
        line,
      )
        ? "[redacted]"
        : line,
    )
    .join("\n");
}

function draftUrl(repo: string, number: number): string | undefined {
  const match = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]{1,100})$/.exec(
    repo,
  );
  if (
    !match ||
    match[2] === "." ||
    match[2] === ".." ||
    !Number.isSafeInteger(number) ||
    number <= 0
  )
    return undefined;
  const url = `https://github.com/${match[1]}/${match[2]}/pull/${number}`;
  return /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d*$/.test(url)
    ? url
    : undefined;
}

function timestamp(utc: string): { label: string; iso?: string } {
  // Do not interpret an unzoned timestamp in the browser's local timezone.
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(utc)) return { label: "Unknown time" };
  const date = new Date(utc);
  if (!Number.isFinite(date.getTime())) return { label: "Unknown time" };
  const iso = date.toISOString();
  return { label: iso.slice(11, 19), iso };
}

export function RepairLog({ job }: Readonly<{ job: ProjectJob }>) {
  const result = job.result;
  const patch = React.useMemo(() => redact(result?.patch ?? ""), [result?.patch]);
  const [downloadError, setDownloadError] = React.useState(false);
  const status = { working: "Working", stopped: "Stopped", complete: "Complete" }[job.status];
  const StatusIcon =
    job.status === "working" ? Clock3 : job.status === "stopped" ? OctagonAlert : CheckCircle2;
  const href = result?.draft ? draftUrl(result.repo, result.draft.number) : undefined;

  function download() {
    let url: string | undefined;
    let anchor: HTMLAnchorElement | undefined;
    try {
      setDownloadError(false);
      url = URL.createObjectURL(new Blob([patch], { type: "text/plain;charset=utf-8" }));
      anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "nightops-repair.patch";
      document.body.appendChild(anchor);
      anchor.click();
    } catch {
      setDownloadError(true);
    } finally {
      anchor?.remove();
      if (url) {
        const objectUrl = url;
        // Allow the browser to consume the download before releasing its URL.
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }
    }
  }

  return (
    <section className="repair-log" aria-label="Repair log">
      <div className="repair-status">
        <strong>Repair activity</strong>
        <output
          aria-live="polite"
          aria-atomic="true"
          className={job.status === "complete" ? "good" : "warn"}
        >
          <StatusIcon aria-hidden="true" /> {status}
        </output>
      </div>
      <div
        role="log"
        aria-label="Latest five repair messages, times in UTC"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {job.log.length === 0 && <p>No log messages recorded.</p>}
        {job.log.slice(-5).map((entry, index) => {
          const time = timestamp(entry.utc);
          return (
            <div
              className="repair-line"
              key={`${job.log.length - Math.min(job.log.length, 5) + index}:${entry.utc}`}
            >
              <time dateTime={time.iso}>
                {time.label}
                {time.iso ? " UTC" : ""}
              </time>{" "}
              <span>{redact(entry.message)}</span>
            </div>
          );
        })}
      </div>
      {result && (
        <>
          <div className="repair-status">
            <span className="good">
              <CheckCircle2 aria-hidden="true" /> {result.tests} tests passed in both runs
            </span>
            <span className={result.build ? "good" : "warn"}>
              {result.build ? "Both production builds passed" : "No production build recorded"}
            </span>
            {result.scan ? (
              <span>
                Local findings · {result.scan.before} → {result.scan.after} · Gate{" "}
                {redact(result.scan.gate)}
              </span>
            ) : (
              <span className="warn">No local before/after scan recorded</span>
            )}
          </div>
          <details open>
            <summary>
              <FileDiff aria-hidden="true" /> Verified patch
            </summary>
            <pre className="repair-diff">
              <code>
                {patch
                  ? Array.from(patch.matchAll(/[^\n]+\n?/g), ({ 0: line, index: offset }) => (
                      <React.Fragment key={offset}>
                        <span
                          className={
                            line.startsWith("+") && !line.startsWith("+++")
                              ? "added"
                              : line.startsWith("-") && !line.startsWith("---")
                                ? "removed"
                                : undefined
                          }
                        >
                          {line}
                        </span>
                      </React.Fragment>
                    ))
                  : "No patch recorded."}
              </code>
            </pre>
          </details>
          {patch !== result.patch && (
            <p className="warn">Sensitive content detected. Patch download disabled.</p>
          )}
          <div className="repair-actions">
            <button
              type="button"
              className="secondary"
              onClick={download}
              disabled={!patch || patch !== result.patch}
            >
              <Download aria-hidden="true" /> Download .patch
            </button>
            {href && (
              <a
                className="primary"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                <ExternalLink aria-hidden="true" /> Open draft PR
              </a>
            )}
          </div>
          {downloadError && (
            <p className="warn" role="alert">
              Patch download failed. Please try again.
            </p>
          )}
        </>
      )}
    </section>
  );
}
