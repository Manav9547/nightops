import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolveExecutable } from "./executable.ts";

export const contractIds = ["score", "suffix", "redundant"] as const;
export type Contract = (typeof contractIds)[number];
type Result = { tests: number; failed: string[] };

const labels: Record<Contract, readonly string[]> = {
  score: [
    "negative",
    "negative-inverted",
    "fractional",
    "fractional-inverted",
    "saturated",
    "saturated-inverted",
    "null",
    "null-inverted",
  ],
  suffix: ["zinc", "syncorp", "distinct-inc", "zinc-inc", "private-limited", "spaces", "empty"],
  redundant: ["public-member", "public-nonmember", "redacted-member", "redacted-nonmember"],
};

/** Treat container output as untrusted, including diagnostics and failure labels. */
export function validateContractResult(id: Contract, output: string): Result {
  try {
    if (!contractIds.includes(id) || Buffer.byteLength(output, "utf8") > 16_384) {
      throw new Error();
    }
    const value: unknown = JSON.parse(output);
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error();
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 2 || !keys.includes("tests") || !keys.includes("failed")) throw new Error();
    if (record.tests !== labels[id].length || !Array.isArray(record.failed)) throw new Error();
    const failed: string[] = [];
    for (const label of record.failed) {
      if (typeof label !== "string" || !labels[id].includes(label) || failed.includes(label)) {
        throw new Error();
      }
      failed.push(label);
    }
    return { tests: labels[id].length, failed };
  } catch {
    throw new Error("Invalid contract response");
  }
}

export async function probe(id: Contract, source: string): Promise<Result> {
  if (!contractIds.includes(id)) throw new Error("Unknown contract");
  if (typeof source !== "string" || Buffer.byteLength(source, "utf8") > 1_048_576) {
    throw new Error("Invalid contract source");
  }
  try {
    const script = await readFile(new URL("../lab/contracts.py", import.meta.url), "utf8");
    const docker = resolveExecutable("docker");
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        docker,
        [
          "run",
          "--rm",
          "-i",
          "--pull=never",
          "--network=none",
          "--read-only",
          "--cap-drop=ALL",
          "--security-opt=no-new-privileges",
          "--user=65534:65534",
          "--pids-limit=32",
          "--memory=128m",
          "--cpus=1",
          "python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14",
          "python",
          "-I",
          "-B",
          "-c",
          script,
          id,
        ],
        {
          env: {},
          timeout: 10_000,
          killSignal: "SIGKILL",
          maxBuffer: 16_384,
          encoding: "utf8",
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error || stderr.length !== 0) reject(new Error("Contract execution failed"));
          else resolve(stdout);
        },
      );
      child.stdin?.on("error", () => reject(new Error("Contract execution failed")));
      child.stdin?.end(source);
    });
    return validateContractResult(id, output);
  } catch {
    // Never expose candidate output, Docker diagnostics, host paths or environment.
    throw new Error("Contract probe failed");
  }
}
