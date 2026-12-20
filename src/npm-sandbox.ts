import { stripVTControlCharacters } from "node:util";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { buildScripts, safePath, testScripts } from "./discovery.ts";
import { resolveExecutable } from "./executable.ts";

const image =
  "node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8";
const limit = 10 * 1024 * 1024;
type Data = Record<string, unknown>;
function object(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid package data");
  return value as Data;
}
function filename(path: string): boolean {
  return (
    safePath(path) &&
    !path
      .split("/")
      .some(
        (part) =>
          /^(?:\.npmrc|\.env(?:\..*)?|\.git|node_modules|\.ssh|\.aws|\.azure|\.config|credentials?(?:\..*)?|.*credentials.*|id_rsa|id_dsa|id_ecdsa|id_ed25519|\.docker|\.kube|\.gnupg|\.netrc|\.git-credentials|npm-shrinkwrap\.json)$/i.test(
            part,
          ) || /\.(?:pem|key|p12|pfx)$/i.test(part),
      )
  );
}
const packageName = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/;
const version =
  /^(?:\^|~|>=?|<=?|=)?\s*(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
function dependencies(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  const result: Record<string, string> = {};
  for (const [name, spec] of Object.entries(object(value))) {
    if (
      !packageName.test(name) ||
      typeof spec !== "string" ||
      !spec.trim() ||
      spec.length > 512 ||
      !spec
        .trim()
        .replace(/([~^<>=])\s+/g, "$1")
        .split("||")
        .every((range) =>
          range
            .trim()
            .replace(/\s+/g, " ")
            .replaceAll(" - ", " ")
            .split(" ")
            .every((part) => version.test(part)),
        )
    ) {
      throw Error("Unsupported dependency specification");
    }
    result[name] = spec;
  }
  return result;
}
function forbidden(data: Data): void {
  if (Object.hasOwn(data, "workspaces") || Object.hasOwn(data, "overrides"))
    throw Error("Unsupported package layout");
}
function inspect(files: Record<string, string>) {
  let bytes = 0;
  for (const [path, text] of Object.entries(files)) {
    if (!filename(path) || typeof text !== "string" || text.includes("\0"))
      throw Error("Unsafe project file");
    bytes += Buffer.byteLength(path) + Buffer.byteLength(text);
    if (bytes > limit) throw Error("Project exceeds size limit");
  }
  const pkg = object(JSON.parse(files["package.json"] ?? "null"));
  const lock = object(JSON.parse(files["package-lock.json"] ?? "null"));
  forbidden(pkg);
  forbidden(lock);
  const scripts = object(pkg.scripts);
  if (
    typeof scripts.test !== "string" ||
    !testScripts.has(scripts.test.trim()) ||
    (Object.hasOwn(scripts, "build") &&
      (typeof scripts.build !== "string" || !buildScripts.has(scripts.build.trim())))
  ) {
    throw Error("Unsupported test or build script");
  }
  const manifest = {
    name: "nightops-sandbox",
    version: "1.0.0",
    dependencies: dependencies(pkg.dependencies),
    devDependencies: dependencies(pkg.devDependencies),
  };
  if (lock.lockfileVersion !== 3) throw Error("npm lockfile v3 required");
  const packages = object(lock.packages);
  const root = object(packages[""]);
  forbidden(root);
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ] as const) {
    dependencies(pkg[field]);
    dependencies(root[field]);
  }
  if (
    pkg.optionalDependencies !== undefined ||
    pkg.peerDependencies !== undefined ||
    root.optionalDependencies !== undefined ||
    root.peerDependencies !== undefined
  )
    throw Error("Unsupported root dependencies");
  const clean: Data = { "": manifest };
  for (const [path, value] of Object.entries(packages)) {
    const entry = object(value);
    forbidden(entry);
    if (Object.hasOwn(entry, "link")) throw Error("Linked dependencies forbidden");
    if (!path) continue;
    if (
      !safePath(path) ||
      !/^(?:node_modules\/(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*)(?:\/node_modules\/(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*)*$/.test(
        path,
      )
    )
      throw Error("Invalid lock package path");
    if (
      typeof entry.resolved !== "string" ||
      !/^https:\/\/registry\.npmjs\.org\/[A-Za-z0-9@_./%+-]+\.tgz$/.test(entry.resolved) ||
      typeof entry.integrity !== "string" ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity) ||
      typeof entry.version !== "string" ||
      !version.test(entry.version)
    )
      throw Error("Untrusted lock package");
    const selected: Data = {
      version: entry.version,
      resolved: entry.resolved,
      integrity: entry.integrity,
    };
    for (const key of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      if (entry[key] !== undefined) selected[key] = dependencies(entry[key]);
    }
    if (entry.peerDependenciesMeta !== undefined) {
      const meta: Data = {};
      for (const [key, value] of Object.entries(object(entry.peerDependenciesMeta))) {
        if (!packageName.test(key)) throw Error("Invalid peer metadata");
        meta[key] = { optional: object(value).optional === true };
      }
      selected.peerDependenciesMeta = meta;
    }
    if (entry.bin !== undefined) {
      const bins =
        typeof entry.bin === "string"
          ? { [path.split("/").at(-1) ?? "bin"]: entry.bin }
          : object(entry.bin);
      for (const [name, target] of Object.entries(bins)) {
        if (
          !/^[A-Za-z0-9._-]+$/.test(name) ||
          typeof target !== "string" ||
          !safePath(target.replace(/^\.\//, ""))
        )
          throw Error("Invalid package binary");
      }
      selected.bin = bins;
    }
    for (const key of ["os", "cpu"]) {
      if (entry[key] !== undefined) {
        if (
          !Array.isArray(entry[key]) ||
          !(entry[key] as unknown[]).every(
            (item) => typeof item === "string" && /^!?[a-z0-9_-]+$/.test(item),
          )
        )
          throw Error("Invalid package platform");
        selected[key] = entry[key];
      }
    }
    for (const key of ["dev", "optional", "devOptional", "peer"]) {
      if (entry[key] !== undefined) {
        if (typeof entry[key] !== "boolean") throw Error("Invalid lock flag");
        selected[key] = entry[key];
      }
    }
    clean[path] = selected;
  }
  return {
    manifest,
    lock: { name: manifest.name, version: manifest.version, lockfileVersion: 3, packages: clean },
    scripts: {
      test: scripts.test.trim(),
      ...(typeof scripts.build === "string" ? { build: scripts.build.trim() } : {}),
    },
  };
}
export function validatePackage(files: Record<string, string>): void {
  inspect(files);
}

/** Fail closed on missing, ambiguous or unsuccessful supported runner summaries. */
export function parseTestSummary(output: string): number {
  const text = stripVTControlCharacters(output);
  if (/\b(?:[1-9]\d*)\s+(?:failed|skipped|todo|pending|cancelled)\b|\bnot ok\b/i.test(text))
    throw Error("Tests did not all pass");
  const counts: number[] = [];
  for (const match of text.matchAll(
    /^[ \t]*Tests:?[ \t]+(\d+) passed(?:[ \t]*\((\d+)\)|,[ \t]*(\d+) total)?[ \t\r]*$/gm,
  )) {
    if (
      (match[2] !== undefined && match[2] !== match[1]) ||
      (match[3] !== undefined && match[3] !== match[1])
    )
      throw Error("Inconsistent test totals");
    counts.push(Number(match[1]));
  }
  if (
    /^# (?:skip|skipped|todo|cancelled|fail) [1-9]\d*\s*$/m.test(text) ||
    /^ok [^\n]*#\s*(?:SKIP|TODO)\b/im.test(text)
  )
    throw Error("Tests did not all pass");
  const tap = /^# pass (\d+)\s*$/m.exec(text);
  const total = /^# tests (\d+)\s*$/m.exec(text);
  if (tap && total && tap[1] === total[1] && /^# fail 0\s*$/m.test(text))
    counts.push(Number(tap[1]));
  if (counts.length !== 1 || !Number.isSafeInteger(counts[0]) || !counts[0])
    throw Error("Missing successful test count");
  return counts[0];
}

const install = `const fs=require('node:fs');let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{const d=JSON.parse(s);for(const [n,v] of Object.entries(d))fs.writeFileSync(n,JSON.stringify(v));const r=require('node:child_process').spawnSync('npm',['ci','--ignore-scripts','--no-fund','--no-audit','--registry=https://registry.npmjs.org'],{stdio:'inherit'});process.exit(r.status??1)});`;
const suite = `const fs=require('node:fs'),cp=require('node:child_process'),p=require('node:path');let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{fs.mkdirSync('/tmp/job');if(cp.spawnSync('cp',['-R','/home/node/node_modules','/tmp/job/']).status!==0)process.exit(1);const d=JSON.parse(s);for(const [n,v] of Object.entries(d)){const f=p.join('/tmp/job',n);fs.mkdirSync(p.dirname(f),{recursive:true});fs.writeFileSync(f,v)}process.chdir('/tmp/job');for(const args of [['test','--ignore-scripts'],...(JSON.parse(d['package.json']).scripts.build?[['run','build','--ignore-scripts']]:[])]){const r=cp.spawnSync('npm',args,{stdio:'inherit'});if(r.status!==0)process.exit(1)}});`;

export async function verifyPackage(
  files: Record<string, string>,
  path: string,
  after: string,
  log: (message: string) => void,
): Promise<number> {
  const data = inspect(files);
  if (
    !filename(path) ||
    !path.startsWith("src/") ||
    !Object.hasOwn(files, path) ||
    typeof after !== "string"
  )
    throw Error("Invalid candidate path");
  const changed = { ...files, [path]: after };
  inspect(changed);
  const docker = resolveExecutable("docker");
  const id = `nightops-${randomUUID()}`;
  const containers = [`${id}-install`, `${id}-before`, `${id}-after`];
  async function command(args: string[], input: string, timeout: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(docker, args, {
        shell: false,
        windowsHide: true,
        env: {},
        stdio: ["pipe", "pipe", "pipe"],
      });
      let output = "",
        size = 0,
        failed = false;
      const fail = () => {
        failed = true;
        child.kill();
        reject(Error("Sandbox operation failed or exceeded limits"));
      };
      const timer = setTimeout(fail, timeout);
      const read = (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) fail();
        else output += chunk.toString("utf8");
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.on("error", () => {
        clearTimeout(timer);
        fail();
      });
      child.stdin.on("error", () => {
        /* Exit status handles an early closed input. */
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (!failed) {
          if (code === 0) resolve(output);
          else
            reject(
              Error("Sandbox operation failed during " + (args[4]?.split("-").at(-1) ?? args[0])),
            );
        }
      });
      child.stdin.end(input);
    });
  }
  function run(name: string, readonly: boolean, program: string): string[] {
    return [
      "run",
      "--rm",
      "-i",
      "--name",
      name,
      "--user",
      "1000:1000",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--read-only",
      "--cpus=2",
      "--memory=2g",
      "--pids-limit=256",
      "--tmpfs",
      "/tmp:rw,exec,nosuid,nodev,size=1400m,mode=1777",
      "--mount",
      `type=volume,source=${id},target=/home/node${readonly ? ",readonly" : ""}`,
      ...(readonly ? ["--network", "none"] : []),
      "--env",
      "CI=true",
      "--env",
      "HOME=/tmp",
      "--env",
      "npm_config_cache=/tmp/npm-cache",
      "--workdir",
      "/home/node",
      image,
      "node",
      "-e",
      program,
    ];
  }
  try {
    log("Creating isolated npm dependency volume");
    await command(["volume", "create", id], "", 30_000);
    await command(
      run(containers[0] ?? "", false, install),
      JSON.stringify({ "package.json": data.manifest, "package-lock.json": data.lock }),
      600_000,
    );
    log("Dependencies installed without lifecycle scripts");
    const project = (source: Record<string, string>) =>
      JSON.stringify({
        ...source,
        "package.json": JSON.stringify({
          ...data.manifest,
          ...(object(JSON.parse(source["package.json"] ?? "null")).type === "module"
            ? { type: "module" }
            : {}),
          scripts: data.scripts,
        }),
        "package-lock.json": JSON.stringify(data.lock),
      });
    log("Running baseline tests offline");
    const before = parseTestSummary(
      await command(run(containers[1] ?? "", true, suite), project(files), 150_000),
    );
    log(`Baseline: ${before} tests passed`);
    log("Running candidate tests offline");
    const count = parseTestSummary(
      await command(run(containers[2] ?? "", true, suite), project(changed), 150_000),
    );
    if (count !== before) throw Error("Test counts changed");
    log(`Candidate: ${count} tests passed`);
    return count;
  } finally {
    for (const name of containers) {
      // Removing a missing --rm container is expected; volume removal below confirms release.
      await command(["rm", "--force", name], "", 30_000).catch(() => {});
    }
    await command(["volume", "rm", id], "", 30_000);
  }
}
