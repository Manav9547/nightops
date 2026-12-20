import type { Receipt } from "../src/ledger.ts";

// Complements audit(): this checks monitored-shift evidence, not ledger integrity.
export function checkNight(events: Receipt[]): string[] {
  const problems: string[] = [];
  const starts = events.filter((e) => e.action === "start");
  const finishes = events.filter((e) => e.action === "finish");
  const start = starts[0];
  const finish = finishes[0];
  const pinned = start?.detail ?? "";
  if (starts.length !== 1 || !/^[a-fA-F0-9]{40}$/.test(pinned))
    problems.push("Require one start with a pinned 40-hex revision.");
  const elapsed = Date.parse(finish?.utc ?? "") - Date.parse(start?.utc ?? "");
  if (finishes.length !== 1 || !Number.isFinite(elapsed) || elapsed < 8 * 3600000)
    problems.push("Require a finish at least eight elapsed hours after start.");

  const executions = new Set<string>();
  let scans = 0;
  let contracts = 0;
  const scanPattern =
    /^([a-fA-F0-9]{40}) · CI success · Sonar OK · 0 findings · Omega (workflow_run_[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12})$/;
  const sonarPattern = /^OK · ([a-fA-F0-9]{40}) · analysis (\S+)$/;
  for (const [i, event] of events.entries()) {
    if (event.role === "Inspector" && event.action === "contract" && event.outcome === "passed")
      contracts++;
    if (event.role !== "Sentinel") continue;
    if (event.action === "sonar") {
      const previous = events[i - 1];
      if (previous?.role !== "Sentinel" || previous.action !== "scan")
        problems.push(`Receipt ${event.seq}: orphan Sentinel Sonar receipt.`);
    }
    if (event.action !== "scan") continue;
    scans++;
    const match = scanPattern.exec(event.detail);
    if (event.outcome !== "observed" || !match || match[1] !== pinned)
      problems.push(
        `Receipt ${event.seq}: scan must observe the pinned revision, CI success, Sonar OK and zero findings with an Omega execution ID.`,
      );
    const execution = match?.[2];
    if (execution) {
      if (executions.has(execution))
        problems.push(`Receipt ${event.seq}: duplicate Omega workflow execution ID.`);
      executions.add(execution);
    }
    const sonar = events[i + 1];
    const analysis = sonarPattern.exec(sonar?.detail ?? "");
    if (
      sonar?.role !== "Sentinel" ||
      sonar.action !== "sonar" ||
      sonar.outcome !== "passed" ||
      !analysis ||
      analysis[1] !== pinned ||
      analysis[1] !== match?.[1]
    )
      problems.push(
        `Receipt ${event.seq}: scan needs an immediately following passed Sentinel Sonar receipt for the same revision with a nonempty analysis ID.`,
      );
  }
  if (!scans) problems.push("Require at least one Sentinel scan.");
  if (!contracts) problems.push("Require at least one passed Inspector contract.");
  return problems;
}
