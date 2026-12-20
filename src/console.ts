import { projects } from "./project-jobs.ts";
import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Receipt } from "./ledger.ts";
import { redact } from "./report.ts";

type Kind = "scan" | "watch" | "live" | "lab";
type Status =
  | "idle"
  | "running"
  | "checkpoint"
  | "interrupted"
  | "stopping"
  | "stopped"
  | "failed"
  | "complete";
type State = {
  status: Status;
  kind: Kind;
  id: string;
  started: string;
  role: string;
  events: Receipt[];
  message: string;
};
const here = dirname(fileURLToPath(import.meta.url));
// Both source execution and the repository's dist/src build use the source CLI.
const root = resolve(here, basename(dirname(here)) === "dist" ? "../.." : "..");
const types: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
};

function environment(live: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const names = [
    "PATH",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "NIGHTOPS_IMAGE_SHA",
    "GITHUB_READ_TOKEN",
  ];
  if (live)
    names.push("TIRION_HOME", "TIRION_OPENAI_CODEX_AUTH_FILE", "TIRION_BUILD_PROVIDER_PROFILE");
  for (const name of names) if (process.env[name]) env[name] = process.env[name];
  return env;
}

function argumentsFor(kind: Kind, id: string, resume: boolean): string[] {
  if (kind === "lab")
    return ["--run-id", id, ...(resume ? ["--resume"] : ["--stop-after", "Engineer"])];
  return [
    "shift",
    "--mode",
    kind === "live" ? "live" : "dry-run",
    "--run-id",
    id,
    ...(kind === "watch" ? ["--duration", "7h", "--interval", "5m"] : ["--once"]),
  ];
}

function receiptFrom(value: unknown): Receipt | undefined {
  if (!value || typeof value !== "object") return;
  const r = value as Record<string, unknown>;
  if (!Number.isSafeInteger(r.seq) || typeof r.ms !== "number" || !Number.isFinite(r.ms)) return;
  const keys = ["utc", "role", "action", "outcome", "detail", "digest"] as const;
  if (!keys.every((key) => typeof r[key] === "string")) return;
  const text = (key: (typeof keys)[number]) => redact(String(r[key]));
  return {
    seq: Number(r.seq),
    ms: Math.max(0, r.ms),
    utc: text("utc"),
    role: text("role"),
    action: text("action"),
    outcome: text("outcome"),
    digest: text("digest"),
    detail: r.action === "advisory" ? "Read-only advisory recorded." : text("detail"),
  };
}

function reply(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function bodyFrom(req: IncomingMessage): Promise<string | undefined> {
  return new Promise((resolveBody) => {
    let size = 0;
    const chunks: Buffer[] = [];
    const finish = (body?: string) => {
      req.removeListener("data", data);
      req.removeListener("end", end);
      req.removeListener("aborted", abort);
      req.removeListener("error", abort);
      resolveBody(body);
    };
    const data = (bytes: Buffer) => {
      size += bytes.length;
      if (size > 1024) {
        finish();
        req.resume();
      } else chunks.push(bytes);
    };
    const end = () => finish(Buffer.concat(chunks).toString("utf8"));
    const abort = () => finish();
    req.on("data", data).once("end", end).once("aborted", abort).once("error", abort);
  });
}

async function actionFrom(req: IncomingMessage): Promise<string | undefined> {
  const body = await bodyFrom(req);
  if (body === undefined) return;
  const value: unknown = JSON.parse(body);
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 1 && typeof record.action === "string"
    ? record.action
    : undefined;
}

async function staticFile(path: string, res: ServerResponse) {
  const name = path === "/" ? "index.html" : path.slice(1);
  if (
    name !== "index.html" &&
    !/^assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:css|js|woff2?|ttf|otf|svg|png)$/.test(name)
  ) {
    reply(res, 404, { message: "Not found" });
    return;
  }
  try {
    const base = await realpath(join(root, "web", "dist"));
    const file = await realpath(join(base, name));
    // Reject symlinks escaping the exact bundled location as well as URL traversal.
    if (file !== join(base, name)) throw Error("Unsafe file");
    const data = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[name.split(".").at(-1) ?? ""] ?? "application/octet-stream",
    });
    res.end(data);
  } catch {
    reply(res, 404, { message: "Not found" });
  }
}

/** Local-only transport. The launcher must listen on 127.0.0.1. */
export function createConsole() {
  const fleet = projects();
  let state: State = {
    status: "idle",
    kind: "scan",
    id: "",
    started: "",
    role: "",
    events: [],
    message: "",
  };
  let child: ChildProcess | undefined;
  let closing = false;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const streams = new Set<ServerResponse>();
  const publish = () => {
    const frame = `data: ${JSON.stringify(state)}\n\n`;
    for (const stream of streams)
      if (stream.writableLength > 1048576) stream.destroy();
      else stream.write(frame);
  };
  const update = (status: Status, message: string) => {
    state.status = status;
    state.message = message;
    if (["complete", "stopped", "failed", "interrupted"].includes(status)) state.role = "";
    publish();
  };
  function terminate(status: "stopping", message: string) {
    if (!child) return;
    const target = child;
    update(status, message);
    target.kill();
    killTimer = setTimeout(() => target.kill("SIGKILL"), 2000);
    killTimer.unref();
  }
  function messages(target: ChildProcess) {
    target.on("message", (data: unknown) => {
      if (child !== target || !data || typeof data !== "object") return;
      const message = data as Record<string, unknown>;
      if (message.type === "role" && typeof message.role === "string") {
        state.role = redact(message.role);
        publish();
      }
      if (message.type !== "receipt") return;
      const receipt = receiptFrom(message.receipt);
      if (!receipt || state.events.some((event) => event.seq === receipt.seq)) return;
      state.events.push(receipt);
      publish();
    });
  }
  function output(target: ChildProcess) {
    let tail = "";
    target.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      if (child !== target || state.kind !== "lab" || state.status !== "running") return;
      const text = tail + chunk;
      tail = text.slice(-32);
      if (text.includes("INTERRUPT HERE"))
        update("checkpoint", "Lab checkpoint ready to interrupt.");
    });
    target.stderr?.resume();
  }
  function finish(code: number | null, failed: boolean) {
    if (state.status === "stopping") {
      update(state.message === "Interrupting lab." ? "interrupted" : "stopped", "Job stopped.");
      return;
    }
    if (failed || code !== 0 || !state.events.some((e) => e.action === "finish")) {
      update("failed", "Job failed. Review local receipts.");
      return;
    }
    const latest = state.events.findLast((e) =>
      ["workflow", "scan", "outage", "pause"].includes(e.action),
    );
    if (latest?.action === "pause") {
      update("stopped", "Paused by the local operator.");
    } else if (latest?.action === "outage") {
      update(
        "failed",
        state.kind === "live"
          ? "Review incomplete. Check provider access and Tirion sign-in."
          : "Observation failed. Check the activity log.",
      );
    } else {
      update("complete", "Job complete.");
    }
  }
  function start(kind: Kind, resume = false) {
    if (!resume)
      state = {
        status: "running",
        kind,
        id: randomUUID(),
        started: new Date().toISOString(),
        role: "",
        events: [],
        message: "Starting job.",
      };
    else state = { ...state, status: "running", role: "", message: "Resuming lab." };
    publish();
    try {
      const target = fork(
        join(root, kind === "lab" ? "lab/recover.ts" : "src/cli.ts"),
        argumentsFor(kind, state.id, resume),
        {
          cwd: root,
          env: environment(kind === "live"),
          execArgv: [],
          stdio: ["ignore", "pipe", "pipe", "ipc"],
          ...{ windowsHide: true },
        },
      );
      child = target;
      messages(target);
      output(target);
      let failed = false;
      target.on("error", () => {
        failed = true;
      });
      target.once("close", (code) => {
        if (child !== target) return;
        child = undefined;
        clearTimeout(killTimer);
        finish(code, failed);
      });
    } catch {
      child = undefined;
      update("failed", "Unable to start job.");
    }
  }
  function control(action: string | undefined): number {
    if (!["scan", "watch", "live", "lab", "interrupt", "resume", "stop"].includes(action ?? ""))
      return 400;
    if (closing || fleet.busy() || (state.status === "interrupted" && action !== "resume"))
      return 409;
    if (action === "interrupt") {
      if (!child || state.kind !== "lab" || state.status !== "checkpoint") return 409;
      terminate("stopping", "Interrupting lab.");
    } else if (action === "stop") {
      if (!child || state.status === "stopping") return 409;
      terminate("stopping", "Stopping job.");
    } else if (action === "resume") {
      if (child || state.kind !== "lab" || state.status !== "interrupted") return 409;
      start("lab", true);
    } else {
      if (child) return 409;
      start(action as Kind);
    }
    return 202;
  }
  async function route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    if (!allowed(req)) return reply(res, 403, { message: "Local same-origin access required." });
    const path = req.url;
    if (req.method === "GET" && path === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "GET" && path === "/api/fleet") {
      const file = join(root, ".nightops", "fleet", "latest.json");
      const body = await readFile(file, "utf8").catch(() => "null");
      return reply(res, 200, JSON.parse(body));
    }
    if (req.method === "GET" && path === "/api/state") return reply(res, 200, state);
    if (req.method === "GET" && path === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(`data: ${JSON.stringify(state)}\n\n`);
      streams.add(res);
      const timer = setInterval(() => {
        if (!res.write(": heartbeat\n\n")) res.destroy();
      }, 15000);
      timer.unref();
      res.once("close", () => {
        clearInterval(timer);
        streams.delete(res);
      });
      return;
    }
    if (req.method === "GET" && path === "/api/repositories") return reply(res, 200, fleet.state());
    if (req.method === "POST" && (path === "/api/repositories" || path === "/api/control"))
      return post(req, res);
    if (req.method === "GET" && path) return staticFile(path, res);
    reply(res, 404, { message: "Not found" });
  }
  async function post(req: IncomingMessage, res: ServerResponse) {
    if (
      req.headers.origin !== `http://${req.headers.host}` ||
      req.headers["content-type"] !== "application/json"
    ) {
      return reply(res, 400, { message: "Same-origin JSON required." });
    }
    try {
      if (req.url === "/api/repositories") {
        const input = JSON.parse((await bodyFrom(req)) ?? "");
        if (closing || (child && input?.action !== "inspect"))
          return reply(res, 409, { message: "Finish the active shift first." });
        return reply(res, 200, await fleet.request(input));
      }
      const code = control(await actionFrom(req));
      reply(res, code, {
        message: code === 202 ? "Accepted" : code === 409 ? "Job conflict" : "Invalid action",
      });
    } catch {
      if (!res.destroyed) reply(res, 400, { message: "Invalid request" });
    }
  }
  function allowed(req: IncomingMessage) {
    const address = server.address();
    if (!address || typeof address === "string" || address.address !== "127.0.0.1") return false;
    if (
      req.socket.remoteAddress !== "127.0.0.1" ||
      req.headers.host !== `127.0.0.1:${address.port}`
    )
      return false;
    const headers = req.rawHeaders
      .filter((_, index) => index % 2 === 0)
      .map((header) => header.toLowerCase());
    if (headers.filter((header) => header === "host").length !== 1) return false;
    return req.headers.origin === undefined || req.headers.origin === `http://${req.headers.host}`;
  }
  const server = createServer((req, res) => {
    void route(req, res).catch(() => {
      if (!res.headersSent) reply(res, 500, { message: "Console unavailable" });
      else res.destroy();
    });
  });
  server.requestTimeout = 10000;
  // close() must end SSE sockets before the native close callback can run.
  const close = server.close.bind(server);
  server.close = (callback?: (error?: Error) => void) => {
    closing = true;
    for (const stream of streams) stream.end();
    streams.clear();
    if (child && state.status !== "stopping") terminate("stopping", "Stopping job.");
    return close(callback);
  };
  return server;
}
