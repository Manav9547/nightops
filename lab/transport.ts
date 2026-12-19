import { execFileSync } from "node:child_process";
import { z } from "zod";
import { applyReplacement } from "../src/worker.ts";

const schema = z.strictObject({
  first: z.number().int().min(100).max(599),
  key: z.string(),
  retry: z.number().int().min(100).max(599),
  same: z.boolean(),
  oneWrite: z.boolean(),
  oversize: z.number().int().min(100).max(599),
  control: z.boolean(),
});
export type Transport = z.infer<typeof schema>;

export function parseTransport(output: string): Transport {
  return schema.parse(JSON.parse(output));
}

export function classify(result: Transport): "healthy" | "fragmented" | "unknown" {
  if (result.first !== 201 || !result.oneWrite || result.oversize !== 400 || !result.control) {
    return "unknown";
  }
  if (result.key === "Zürich" && result.retry === 200 && result.same) return "healthy";
  if (result.key === "Z��rich" && result.retry === 409 && !result.same) return "fragmented";
  return "unknown";
}

export function probeTransport(): Transport {
  const env: NodeJS.ProcessEnv = {};
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return parseTransport(
    execFileSync(process.execPath, ["lab/transport-oracle.ts"], {
      timeout: 15000,
      encoding: "utf8",
      env,
    }),
  );
}

export function transportCandidate(before: string, rawTirionReply: string): string {
  const after = applyReplacement(before, rawTirionReply);
  const loop = /^( +)for await \(const chunk of request\) \{/gm;
  const matches = [...before.matchAll(loop)];
  const match = matches[0];
  if (matches.length !== 1 || !match || before.includes("request.setEncoding")) {
    throw Error("Unsupported transport source");
  }
  const append = "body += chunk.toString();";
  if (before.split(append).length !== 2) throw Error("Ambiguous body decoder");
  const newline = before.includes("\r\n") ? "\r\n" : "\n";
  for (const quote of ['"', "'"]) {
    for (const encoding of ["utf8", "utf-8"]) {
      const insertion = `${match[1]}request.setEncoding(${quote}${encoding}${quote});${newline}`;
      const approved = before.slice(0, match.index) + insertion + before.slice(match.index);
      if (after === approved || after === approved.replace(append, "body += chunk;")) return after;
    }
  }
  throw Error("Unapproved transport repair");
}
