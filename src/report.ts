import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Meta, Receipt } from "./ledger.ts";

/** Conservative presentation redaction; receipt digests are not recomputed. */
export function redact(text: string): string {
  return text
    .replace(/\bBearer\s+[^\s<>"']+/gi, "Bearer [REDACTED]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED]")
    .replace(/\b[\w.-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s,;<>]+)/g, "[REDACTED]")
    .replace(
      /\b(?:token|api[_-]?key|secret|password|authorization)\s*:\s*(?:"[^"]*"|'[^']*'|[^\s,;<>]+)/gi,
      "[REDACTED]",
    )
    .replace(
      /\b(?:gh[pousr]_[\w]+|github_pat_[\w]+|sk-[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g,
      "[REDACTED]",
    );
}
const escapeHtml = (text: string) =>
  redact(text).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
const safeMeta = (meta: Meta): Meta => ({
  id: redact(meta.id),
  mode: meta.mode,
  revision: redact(meta.revision),
  configHash: redact(meta.configHash),
  started: redact(meta.started),
});
const safeEvents = (events: Receipt[]): Receipt[] =>
  events.map((e) => ({
    seq: e.seq,
    utc: redact(e.utc),
    role: redact(e.role),
    action: redact(e.action),
    outcome: redact(e.outcome),
    ms: Number.isFinite(e.ms) ? Math.max(0, e.ms) : 0,
    detail: redact(e.detail),
    digest: redact(e.digest),
  }));
export const needsAttention = (e: Receipt) =>
  !/^(?:ok|success|passed|completed|skipped|resolved|stopped|live|dry-run|lab|observed)$/i.test(
    e.outcome,
  );
function decisions(rows: Receipt[]) {
  const unique = new Map<string, string>();
  for (const row of rows.filter(needsAttention)) {
    const detail =
      row.action === "sonar" && row.detail.includes("404")
        ? "Import Manav9547/nightops into SonarQube Cloud and verify the project key. No quality verdict is available."
        : row.detail;
    unique.set(
      row.role + row.action + row.outcome,
      `${row.role} · ${row.action} · ${row.outcome}${detail ? ` — ${detail}` : ""}`,
    );
  }
  return [...unique.values()];
}
export function markdown(meta: Meta, events: Receipt[]) {
  const rows = safeEvents(events);
  const s = summary(meta, rows);
  const clean = (text: string) => text.replace(/[^a-zA-Z0-9 .·—:/()_-]/g, " ");
  const attention = decisions(rows)
    .map((d) => "- " + clean(d))
    .join("\n");
  return `# NightOps morning report\n\n**${meta.mode}** · ${meta.id} · ${meta.started}\n\nRuntime ${meta.revision} · ${s.elapsedMs} ms · ${s.eventCount} receipts\n\n## Review queue\n\n${attention || "No receipts need attention."}\n\n## Coverage\n\n- ${rows.filter((e) => e.action === "scan" && e.outcome === "observed").length} completed GitHub scans\n- ${rows.filter((e) => e.action === "sonar" && e.outcome === "degraded").length} unavailable Sonar analyses\n- ${s.incidentCount} distinct incidents\n- ${rows.filter((e) => e.action === "draft").length} draft PRs recorded\n\nSee [the timeline](index.html) and [event ledger](events.jsonl).\n`;
}
function summary(meta: Meta, events: Receipt[]) {
  const start = Date.parse(meta.started);
  const ends = events.map((e) => Date.parse(e.utc)).filter(Number.isFinite);
  return {
    mode: meta.mode,
    runId: meta.id,
    revision: meta.revision,
    started: meta.started,
    elapsedMs: Number.isFinite(start) ? Math.max(0, ...ends.map((end) => end - start)) : null,
    eventCount: events.length,
    incidentCount: new Set(
      events
        .filter((e) => /^incident-[a-f0-9]{64}$/i.test(e.action))
        .map((e) => e.action.toLowerCase()),
    ).size,
    attentionCount: events.filter(needsAttention).length,
  };
}

const styles = `:root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif;background:#080f20;color:#e9edf5}*{box-sizing:border-box}body{margin:0}main{max-width:1080px;margin:auto;padding:32px 24px 64px}header{position:relative;overflow:hidden;padding:40px 0 28px;border-bottom:1px solid #29344b}header svg{position:absolute;right:0;top:0;width:65%;height:100%;opacity:.8;pointer-events:none}header>div{position:relative}h1{font-size:clamp(2.5rem,6vw,4.6rem);letter-spacing:-.06em;margin:12px 0}h2{font-size:1.15rem;margin-top:32px}.eyebrow{color:#ffc875;letter-spacing:.2em;font-size:.75rem;text-transform:uppercase}p,small{color:#aebbd1}code{overflow-wrap:anywhere}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:24px 0}.card,details{background:#111c30;border:1px solid #29344b;border-radius:12px;padding:18px}.card strong{display:block;font-size:1.7rem;margin-top:8px}label{display:inline-flex;gap:10px;align-items:center;margin:0 16px 16px 0}select{background:#111c30;color:inherit;border:1px solid #65718a;border-radius:6px;padding:8px}details{margin:10px 0}summary{cursor:pointer;line-height:1.7}summary span{color:#ffc875}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.9rem;color:#bfcbe0}li{margin:10px 0;overflow-wrap:anywhere}.signals{display:flex;gap:3px;overflow:hidden;align-items:end;height:56px}.signals svg{display:block;width:9px;background:#ffc875;border-radius:3px 3px 0 0;min-height:1px}[hidden]{display:none!important}:focus-visible{outline:2px solid #ffc875;outline-offset:4px}@media(max-width:640px){main{padding:16px}.stats{grid-template-columns:repeat(2,1fr)}header svg{width:100%;opacity:.4}label{display:flex}summary{overflow-wrap:anywhere}}
summary{overflow-wrap:anywhere}li{line-height:1.6}header svg{mask-image:linear-gradient(to right,transparent,#000 74%)}details[open]{border-color:#ffc875}ol{padding-left:1.4rem}`;
const filters = `(()=>{const role=document.getElementById('role'),outcome=document.getElementById('outcome'),items=[...document.querySelectorAll('details[data-role]')];function filter(){let visible=0;for(const item of items){item.hidden=!!((role.value&&item.dataset.role!==role.value)||(outcome.value&&item.dataset.outcome!==outcome.value));if(!item.hidden)visible++;}document.getElementById('empty').hidden=visible>0;}role.addEventListener('change',filter);outcome.addEventListener('change',filter);})();`;
const cspHash = (content: string) =>
  "'sha256-" + createHash("sha256").update(content).digest("base64") + "'";

export function render(meta: Meta, events: Receipt[]): string {
  const m = safeMeta(meta);
  const rows = safeEvents(events);
  const s = summary(m, rows);
  const options = (values: string[]) =>
    [...new Set(values)]
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`)
      .join("");
  const scans = rows.filter((e) => /scan/i.test(e.action));
  const maxScan = Math.max(1, ...scans.map((e) => e.ms));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspHash(styles)}; script-src ${cspHash(filters)}; base-uri 'none'; form-action 'none'"><title>NightOps · Morning report</title>
<style>${styles}</style></head><body><main><header>
<svg viewBox="0 0 640 240" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="dawn" x2="0" y2="1"><stop stop-color="#080f20"/><stop offset="1" stop-color="#b87539"/></linearGradient></defs><path fill="url(#dawn)" d="M0 0H640V240H0Z"/><g fill="#f4dfb6"><circle cx="84" cy="34" r="1.5"/><circle cx="211" cy="63" r="1"/><circle cx="332" cy="24" r="2"/><circle cx="483" cy="49" r="1.5"/><circle cx="576" cy="19" r="1"/></g><path d="M0 208Q170 176 330 206T640 200" fill="none" stroke="#ffc875" stroke-width="2"/><path d="M0 224Q180 198 350 223T640 218V240H0Z" fill="#080f20"/></svg>
<div><div class="eyebrow">NightOps / ${escapeHtml(m.mode)}</div><h1>Morning handover</h1><p>${scans.length} scans · ${rows.filter((e) => e.action === "contract" && e.outcome === "passed").length} contract checks passed · ${rows.filter((e) => e.action === "draft").length} drafts</p><small>Run <code>${escapeHtml(m.id)}</code> · Runtime SHA <code>${escapeHtml(m.revision)}</code><br>Started ${escapeHtml(m.started)}</small></div></header>
<section class="stats" aria-label="Run summary"><div class="card">Elapsed<strong>${s.elapsedMs === null ? "Unknown" : `${s.elapsedMs >= 3600000 ? Math.floor(s.elapsedMs / 3600000) + "h " + Math.floor((s.elapsedMs % 3600000) / 60000) + "m" : (s.elapsedMs / 1000).toFixed(1) + "s"}`}</strong></div><div class="card">Unique incidents<strong>${s.incidentCount}</strong></div><div class="card">Receipts<strong>${s.eventCount}</strong></div><div class="card">Attention<strong>${s.attentionCount}</strong></div></section>
<h2>Needs your review</h2>${
    s.attentionCount
      ? `<ol>${decisions(rows)
          .slice(0, 5)
          .map((d) => `<li>${escapeHtml(d)}</li>`)
          .join("")}</ol>`
      : "<p>No receipts need attention.</p>"
  }
<h2>GitHub scan times</h2>${scans.length ? `<div class="signals" aria-label="Actual scan durations">${scans.map((e) => `<svg width="9" height="${Math.max(1, Math.round((e.ms / maxScan) * 56))}"><title>${escapeHtml(e.action)}: ${e.ms} ms</title></svg>`).join("")}</div><small>Latest scan: ${scans.at(-1)?.ms} ms · Maximum: ${maxScan} ms</small>` : "<p>No scan durations recorded.</p>"}
<h2>Evidence timeline</h2><label>Role <select id="role"><option value="">All roles</option>${options(rows.map((e) => e.role))}</select></label><label>Outcome <select id="outcome"><option value="">All outcomes</option>${options(rows.map((e) => e.outcome))}</select></label>
<p id="empty"${rows.length ? " hidden" : ""}>${rows.length ? "No receipts match these filters." : "No receipts recorded. This run has no evidence yet."}</p>
${rows.map((e) => `<details data-role="${escapeHtml(e.role)}" data-outcome="${escapeHtml(e.outcome)}"><summary>#${e.seq} · ${escapeHtml(e.role)} / ${escapeHtml(e.action.replace(/^team:[a-f0-9]{64}:/, "handoff · "))} · <span>${escapeHtml(e.outcome)}</span> · ${e.ms} ms</summary><p>${escapeHtml(e.utc)}</p><pre>${escapeHtml(e.detail) || "No detail recorded."}</pre><small>Receipt digest <code>${escapeHtml(e.digest) || "Not recorded"}</code></small></details>`).join("\n")}
<footer><p>Local evidence only · No network requests · Elapsed time ends at the latest receipt timestamp.</p></footer></main>
<script>${filters}</script></body></html>`;
}

export function exportRun(dir: string, meta: Meta, events: Receipt[]): void {
  const m = safeMeta(meta);
  const rows = safeEvents(events);
  const s = summary(m, rows);
  const files: Record<string, string> = {
    "events.jsonl":
      rows
        .map((e) => JSON.stringify({ mode: m.mode, runId: m.id, revision: m.revision, ...e }))
        .join("\n") + (rows.length ? "\n" : ""),
    "morning.md": markdown(m, rows),
    "index.html": render(m, rows),
    "summary.json": JSON.stringify(s, null, 2) + "\n",
  };
  const manifest = Object.fromEntries(
    Object.entries(files).map(([name, body]) => [
      name,
      createHash("sha256").update(body).digest("hex"),
    ]),
  );
  mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
}
