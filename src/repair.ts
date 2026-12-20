import { spawn } from "node:child_process";
import { resolveExecutable } from "./executable.ts";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { classify, parseTransport, transportCandidate } from "../lab/transport.ts";

const target = "examples/rooms/src/rooms.ts";
const maxBytes = 64 * 1024;
const inventory = [
  "oracle: touching intervals are independently bookable",
  "oracle: repeated stale reads never authorize overlapping writes",
];

function reject(message: string): never {
  throw new Error(`Repair rejected: ${message}`);
}

function lines(source: string): string[] {
  const result = source.split("\n");
  if (result.at(-1) === "") result.pop();
  return result;
}

/** Only source for examples/rooms/src/rooms.ts is accepted, never paths or patches. */
export function checkPatch(before: string, after: string): string {
  if (before === after) reject("identical source");
  for (const source of [before, after]) {
    if (Buffer.byteLength(source) > maxBytes) reject("oversized source");
    if (
      Array.from(source).some(
        (c) =>
          (c.charCodeAt(0) < 32 && !"\n\r\t".includes(c)) ||
          c.charCodeAt(0) === 127 ||
          c === "\ufffd",
      )
    )
      reject("binary source");
    if (lines(source).length > 2000) reject("oversized line count");
  }
  // LCS computes insertions + deletions, including moved and repeated lines.
  const a = lines(before);
  const b = lines(after);
  let previous = new Uint16Array(b.length + 1);
  for (const left of a) {
    const current = new Uint16Array(b.length + 1);
    for (let j = 0; j < b.length; j++) {
      current[j + 1] =
        left === b[j] ? (previous[j] ?? 0) + 1 : Math.max(previous[j + 1] ?? 0, current[j] ?? 0);
    }
    previous = current;
  }
  if (a.length + b.length - 2 * (previous[b.length] ?? 0) > 100) reject("line budget exceeded");
  // Keep the complete static import surface byte-for-byte. Reject alternate loaders,
  // escapes and ambient capabilities conservatively, even inside comments/strings.
  const staticImport = /^import(?=\s)[^;]+;/gm;
  const imports = (source: string) => source.match(staticImport) ?? [];
  if (JSON.stringify(imports(before)) !== JSON.stringify(imports(after))) reject("changed imports");
  const body = after.replace(staticImport, "");
  if (/\b(?:import|require)\b|\bexport\s*\*|\bexport\s*\{[^}]*\}\s*from\b/u.test(body))
    reject("new dependencies");
  if (
    /(?:\\u|\\x|\b(?:eval|Function|AsyncFunction|process|globalThis|global|fetch|WebSocket|Worker|SharedArrayBuffer|Atomics|Deno|Bun|module|exports|Buffer|Reflect|Proxy|__proto__|prototype|constructor\s*\[)\b|\.\s*constructor\b|\[\s*["'`]|\b(?:setTimeout|setInterval|setImmediate)\b|\bconsole\b|\b(?:load_extension|ATTACH|VACUUM\s+INTO)\b|sourceMappingURL|sourceURL|node:|https?:\/\/)/u.test(
      body,
    )
  ) {
    reject("unsafe code");
  }
  return createHash("sha256").update(after).digest("hex");
}

/** Strict parser for the fixed, flat Node oracle TAP inventory. */
export function parseOracle(output: string, exitCode: number): string[] {
  const results: { name: string; failed: boolean }[] = [];
  let version = false;
  let plan = false;
  let diagnostics = false;
  const summaries = new Map<string, number>();
  for (const line of output.split(/\r?\n/u)) {
    if (!line) continue;
    if (line === "TAP version 13" && !version && results.length === 0) {
      version = true;
      continue;
    }
    if (line === "  ---" && results.length > 0 && !diagnostics) {
      diagnostics = true;
      continue;
    }
    if (diagnostics) {
      if (line === "  ...") diagnostics = false;
      else if (!/^\s/u.test(line)) reject("invalid TAP diagnostics");
      continue;
    }
    const result = /^(ok|not ok) (\d+) - (.+)$/u.exec(line);
    if (result) {
      const name = result[3] ?? "";
      if (
        !version ||
        plan ||
        Number(result[2]) !== results.length + 1 ||
        name !== inventory[results.length]
      )
        reject("unexpected oracle inventory");
      results.push({ name, failed: result[1] === "not ok" });
      continue;
    }
    if (/^# Subtest: /u.test(line)) {
      if (plan || line !== `# Subtest: ${inventory[results.length]}`) reject("unexpected subtest");
      continue;
    }
    if (/^ {4}# duration_ms: \d+(?:\.\d+)?$/u.test(line)) continue;
    if (line === `1..${inventory.length}` && !plan) {
      plan = true;
      continue;
    }
    const summary = /^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/u.exec(line);
    if (summary && plan) {
      const key = summary[1] ?? "";
      if (summaries.has(key)) reject("duplicate TAP summary");
      summaries.set(key, Number(summary[2]));
      continue;
    }
    if (/^# duration_ms \d+(?:\.\d+)?$/u.test(line) && plan) continue;
    reject("unexpected oracle output");
  }
  const failures = results.filter((result) => result.failed).map((result) => result.name);
  const expected = {
    tests: inventory.length,
    suites: 0,
    pass: inventory.length - failures.length,
    fail: failures.length,
    cancelled: 0,
    skipped: 0,
    todo: 0,
  };
  if (
    !version ||
    !plan ||
    diagnostics ||
    results.length !== inventory.length ||
    Object.entries(expected).some(([key, value]) => summaries.get(key) !== value) ||
    exitCode !== (failures.length ? 1 : 0)
  )
    reject("incomplete or inconsistent oracle output");
  return failures;
}

// No source, paths, environment values or user arguments are interpolated into commands.
const setup =
  "set -eu; mkdir /tmp/job; cd /tmp/job; cp -R /app/*.json /app/src /app/tests /app/lab /app/examples /app/runs .; chmod -R u+rwX examples; ln -s /app/node_modules node_modules; test -f examples/rooms/src/rooms.ts; test ! -L examples/rooms/src/rooms.ts; cat > examples/rooms/src/rooms.ts; ";
const httpSetup = setup.replaceAll("examples/rooms/src/rooms.ts", "examples/rooms/src/http.ts");
const commands = {
  transport: httpSetup + "exec node lab/transport-oracle.ts",
  transportCheck: httpSetup + "exec npm run check 2>&1",
  transportSmoke: httpSetup + "exec npm run test:smoke 2>&1",
  oracle: `${setup}exec node --test --test-reporter=tap tests/oracle.test.ts`,
  check: `${setup}exec npm run check 2>&1`,
  smoke: `${setup}exec npm run test:smoke 2>&1`,
};

function docker(
  args: string[],
  input: string,
  timeout: number,
): Promise<{ output: string; code: number }> {
  return new Promise((resolve, rejectPromise) => {
    const child = spawn(resolveExecutable("docker"), args, {
      shell: false,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: process.env.HOME,
        USERPROFILE: process.env.USERPROFILE,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let output = "";
    let stderr = "";
    let failure: Error | undefined;
    const stop = (message: string) => {
      failure = new Error(message);
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => stop("Docker timeout"), timeout);
    child.on("error", (error) => {
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      if (Buffer.byteLength(output) > 1024 * 1024) stop("oversized runner output");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (Buffer.byteLength(stderr) > 64 * 1024) stop("oversized runner stderr");
    });
    child.stdin.on("error", (error) => {
      failure = error;
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure || code === null || stderr.trim())
        rejectPromise(failure ?? new Error(`Unexpected Docker stderr or termination: ${stderr}`));
      else resolve({ output, code });
    });
    child.stdin.end(input);
  });
}

async function run(
  stage: keyof typeof commands,
  source: string,
  image: string,
): Promise<{ output: string; code: number }> {
  const name = `nightops-repair-${randomUUID()}`;
  try {
    return await docker(
      [
        "run",
        "--rm",
        "--name",
        name,
        "--pull=never",
        "--interactive",
        "--user",
        "1000:1000",
        "--network",
        "none",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--read-only",
        "--pids-limit",
        "128",
        "--cpus",
        "1",
        "--memory",
        "1024m",
        "--memory-swap",
        "1024m",
        "--ulimit",
        "nofile=1024:1024",
        "--workdir",
        "/app",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=1024m,mode=1777",
        "--env",
        "HOME=/tmp",
        "--env",
        "npm_config_cache=/tmp/npm-cache",
        "--env",
        "NODE_NO_WARNINGS=1",
        "--entrypoint",
        "/bin/sh",
        image,
        "-c",
        commands[stage],
      ],
      source,
      stage === "check" || stage === "transportCheck" ? 240_000 : 120_000,
    );
  } finally {
    // Also remove a container left running after a killed/timed-out Docker client.
    const cleanup = await docker(["rm", "--force", name], "", 10_000).catch((error: unknown) => {
      // --rm normally removed it already; absence is the sole tolerated error.
      if (error instanceof Error && /No such container:/u.test(error.message)) return undefined;
      throw error;
    });
    if (cleanup && cleanup.code !== 0) reject("container cleanup failed");
  }
}

export async function verify(before: string, after: string): Promise<void> {
  checkPatch(before, after);
  if (readFileSync(new URL(`../${target}`, import.meta.url), "utf8") !== before)
    reject("baseline does not match existing allowed file");
  await verifyIsolated(before, after);
}

export async function verifyIsolated(before: string, after: string) {
  checkPatch(before, after);
  const image = await verifierImage();
  await verifyOracles(before, after, image);
  await verifyChecks(after, image, false);
}

async function verifierImage() {
  const inspect = await docker(
    ["image", "inspect", "nightops-runner:local", "--format", "{{.Id}}"],
    "",
    15000,
  );
  const image = inspect.output.trim();
  if (inspect.code !== 0 || !/^sha256:[0-9a-f]{64}$/.test(image))
    reject("unavailable verifier image");
  return image;
}

async function verifyOracles(before: string, after: string, image: string) {
  const first = await run("oracle", before, image);
  const failures = parseOracle(first.output, first.code);
  if (!failures.length) reject("baseline oracle must actually fail");
  const second = await run("oracle", before, image);
  if (JSON.stringify(parseOracle(second.output, second.code)) !== JSON.stringify(failures))
    reject("unstable baseline failures");
  for (let round = 0; round < 2; round++) {
    const result = await run("oracle", after, image);
    if (parseOracle(result.output, result.code).length) reject("candidate oracle failed");
  }
}

async function verifyChecks(after: string, image: string, transport: boolean) {
  for (const stage of ["check", "smoke"] as const) {
    const suite = stage === "check" ? "transportCheck" : "transportSmoke";
    const result = await run(transport ? suite : stage, after, image);
    const required =
      stage === "check"
        ? ["> biome lint .", "> tsc --noEmit", "> tsc", "TAP version 13"]
        : ["TAP version 13"];
    if (
      result.code !== 0 ||
      required.some((text) => !result.output.includes(text)) ||
      !/^# tests [1-9]\d*\r?$/mu.test(result.output) ||
      !/^# pass [1-9]\d*\r?$/mu.test(result.output) ||
      ["fail", "skipped", "cancelled", "todo"].some(
        (key) =>
          !result.output.includes(`# ${key} 0`) ||
          new RegExp(`^# ${key} (?!0\\r?$)`, "mu").test(result.output),
      )
    ) {
      reject(`${stage} failed or missing test output`);
    }
  }
}

/** Re-read the protected HTTP source. The model supplies a single edit, never a shell command or path. */
export async function verifyTransport(reply: string, revision: string) {
  const before = readFileSync(new URL("../examples/rooms/src/http.ts", import.meta.url), "utf8");
  const after = transportCandidate(before, reply);
  const image = await verifierImage();
  const metadata = await docker(
    ["image", "inspect", image, "--format", "{{json .Config.Env}}"],
    "",
    15000,
  );
  if (
    metadata.code !== 0 ||
    !JSON.parse(metadata.output).includes("NIGHTOPS_IMAGE_SHA=" + revision)
  )
    reject("verifier revision changed");
  for (const expected of ["fragmented", "healthy"] as const) {
    for (let repetition = 0; repetition < 2; repetition++) {
      const sample = await run("transport", expected === "healthy" ? after : before, image);
      if (sample.code !== 0 || classify(parseTransport(sample.output)) !== expected)
        reject("transport reproduction or replay failed");
    }
  }
  await verifyChecks(after, image, true);
  return { before, after, image };
}
