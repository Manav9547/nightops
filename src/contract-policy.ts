import type { Contract } from "./contracts.ts";
import type { Issue } from "./catalog.ts";
import { hash } from "./ledger.ts";
import { safePath } from "./discovery.ts";
import type { Ticket } from "./decisions.ts";

const dependency =
  "from app_config import SECRET_VARS, load_config, load_env, missing_required  # noqa: E402";
const definitions = {
  score: {
    rule: "contract:bounded-score",
    title: "Clamp negative indicators before inverting country scores",
    line: "    norm = min(val / max_val, 1.0)",
    failures: ["negative", "negative-inverted"],
    goal: "The documented safe_norm range is 0 to 1. Negative inputs produce a negative score or an inverted score above 1. Clamp the quotient with nested min and max and floating bounds 0.0 and 1.0, keeping null and fractional behavior.",
  },
  suffix: {
    rule: "contract:name-boundary",
    title: "Preserve company names that end inside a suffix token",
    line: "        if suffix_stripped.endswith(suffix):",
    failures: ["zinc", "syncorp"],
    goal: "Zinc and Syncorp lose letters. Keep the existing endswith guard and require that the whole name equals the suffix or that the preceding character is not alphanumeric. Use len(suffix_stripped) == len(suffix) and not suffix_stripped[-len(suffix) - 1].isalnum() as the two alternatives. Preserve punctuation boundaries and standalone suffixes.",
  },
  redundant: {
    rule: "python:S3923",
    title: "Simplify the display of already redacted configuration values",
    line: "        shown = value if name not in SECRET_VARS else value",
    failures: [],
    goal: "The loop already consumes config.redacted(). Remove the identical display branches by assigning the unchanged value directly to shown. Keep redaction intact. The host removes only the unused SECRET_VARS import.",
  },
} as const;
export function contractInfo(id: Contract) {
  return definitions[id];
}

export function locate(id: Contract, path: string, source: string): Ticket {
  const d = definitions[id];
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(newline);
  const line = lines.indexOf(d.line) + 1;
  if (
    !safePath(path) ||
    !path.endsWith(".py") ||
    !line ||
    lines.lastIndexOf(d.line) !== line - 1 ||
    lines.some((s) => /[\r\n]/.test(s)) ||
    Buffer.byteLength(source) > 100000
  )
    throw Error("Unrecognized Python source");
  if (
    id === "redundant" &&
    (!lines.includes(dependency) ||
      source.split("SECRET_VARS").length !== 3 ||
      !source.includes("for name, value in config.redacted().items():"))
  )
    throw Error("Unknown redaction path");
  return {
    id: hash(JSON.stringify([path, d.rule, hash(source)])),
    rule: d.rule,
    path,
    line,
    severity: id === "redundant" ? "MINOR" : "MAJOR",
    goal: d.goal,
  };
}
function allowed(id: Contract) {
  if (id === "score")
    return [
      "    norm = max(0.0, min(val / max_val, 1.0))",
      "    norm = min(max(val / max_val, 0.0), 1.0)",
      "    norm = max(0.0, min(1.0, val / max_val))",
      "    norm = min(1.0, max(0.0, val / max_val))",
    ];
  if (id === "suffix")
    return ["len(suffix_stripped) == len(suffix)", "suffix_stripped == suffix"].map(
      (equality) =>
        "        if suffix_stripped.endswith(suffix) and (" +
        equality +
        " or not suffix_stripped[-len(suffix) - 1].isalnum()):",
    );
  return ["        shown = value"];
}
// The model supplies exactly one line. Only the host may prune the unused import.
export function boundedEdit(id: Contract, ticket: Ticket, source: string, line: string) {
  const current = locate(id, ticket.path, source);
  if (
    current.id !== ticket.id ||
    current.line !== ticket.line ||
    current.rule !== ticket.rule ||
    !allowed(id).includes(line)
  )
    throw Error("Outside Python contract policy");
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(newline);
  lines[current.line - 1] = line;
  if (id === "redundant")
    lines[lines.indexOf(dependency)] = dependency.replace("SECRET_VARS, ", "");
  return lines.join(newline);
}
export function verifiedScan(issue: Issue, before: Issue[], after: Issue[]) {
  const key = (i: Issue) => JSON.stringify([i.rule, i.path, i.line]);
  const remaining = before.map(key);
  if (issue.rule === "python:S3923") {
    const index = remaining.indexOf(key(issue));
    if (index < 0 || after.some((i) => key(i) === key(issue))) throw Error("Removal unconfirmed");
    remaining.splice(index, 1);
  }
  for (const i of after) {
    const index = remaining.indexOf(key(i));
    if (index < 0) throw Error("New local finding");
    remaining.splice(index, 1);
  }
}
