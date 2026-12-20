import finalNight from "../../runs/night-04/events.jsonl?raw";
import interrupted from "../../runs/night-03/events.jsonl?raw";
import incident from "../../runs/night-02/events.jsonl?raw";
import night from "../../runs/night-01/events.jsonl?raw";
import recovery from "../../runs/unplug-01/events.jsonl?raw";
import followup from "../../runs/sonar-01.jsonl?raw";
export type Receipt = {
  utc: string;
  role: string;
  action: string;
  outcome: string;
  ms: number;
  detail: string;
  seq: number;
  digest: string;
};
export type Run = {
  id: string;
  status: string;
  kind: string;
  events: Receipt[];
  started: string;
  role: string;
  message: string;
};
function archive(text: string, kind: string): Run {
  const events = text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return {
    id: events[0].runId,
    started: events[0].utc,
    events,
    status: "complete",
    role: "",
    kind,
    message: "",
  };
}
export const watch = archive(finalNight, "watch");
export const repair = { ...archive(incident, "repair"), status: "paused" };
export const records = [
  watch,
  repair,
  { ...archive(interrupted, "watch"), status: "interrupted" },
  archive(followup, "live"),
  archive(recovery, "lab"),
  archive(night, "watch"),
];
export const roles = ["Sentinel", "Detective", "Engineer", "Inspector", "Reporter"];
export const purpose = [
  "Repository scan",
  "Diagnosis",
  "Patch proposal",
  "Verification",
  "Shift handover",
];
export const colors = ["#61e7be", "#7dbbff", "#bd9aff", "#ffbd71", "#fb92bc"];
export const names: Record<string, string> = {
  live: "Tirion review",
  lab: "Recovery lab",
  scan: "Quick scan",
  watch: "Night watch",
  repair: "HTTP repair",
};
export const time = (iso: string) => iso.slice(11, 19);
export const duration = (ms: number) =>
  ms >= 3600000
    ? Math.floor(ms / 3600000) + "h " + Math.floor((ms / 60000) % 60) + "m"
    : ms >= 1000
      ? (ms / 1000).toFixed(1) + "s"
      : ms + "ms";
export function summary(events: Receipt[]) {
  const scan = events.findLast((e) => e.action === "scan" || e.action === "outage");
  const match = scan?.detail.match(/^([\da-f]{40}) · CI (.+?) · Sonar (.+?) · (\d+) findings/);
  return {
    sha: match?.[1],
    ci: match?.[2],
    gate: match?.[3],
    issues: match?.[4],
    contract: events.findLast((e) => e.action === "contract")?.outcome,
  };
}
const actions: Record<string, string> = {
  Sentinel: "Repository scan complete",
  Detective: "Diagnosis complete",
  Engineer: "Patch decision recorded",
  Inspector: "Verification step complete",
  Reporter: "Handover prepared",
};
export function title(e: Receipt) {
  const step = e.action.split(":").at(-1) ?? "";
  if (actions[step]) return actions[step];
  switch (e.action) {
    case "outage":
      return "Observation interrupted · " + e.detail;
    case "scan":
      return "GitHub Actions · " + (summary([e]).ci ?? e.outcome);
    case "sonar":
      return "SonarQube quality gate · " + e.outcome;
    case "contract":
      return "Reservation contract " + e.outcome;
    case "advisory":
      return "Tirion review " + e.outcome;
    case "evidence":
      return e.detail;
    case "workflow":
      return "Omega workflow " + e.outcome;
    case "finish":
      return "Run finished";
    case "start":
      return "Run started · " + e.outcome;
    case "handover":
      return "Morning handover ready";
    case "resume":
      return "Restored Omega checkpoint";
    default:
      return e.action.startsWith("incident-") ? "Finding recorded" : e.action + " · " + e.outcome;
  }
}
export const problem = (e: Receipt) =>
  ["failed", "failure", "degraded", "rejected", "exhausted"].includes(e.outcome);
