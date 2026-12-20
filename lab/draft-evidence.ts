import { hash, type Receipt } from "../src/ledger.ts";

// Archive-specific content binding; this does not authenticate receipts or fetch GitHub.
export function checkDraft(events: Receipt[], head: string, source: string): string[] {
  const errors: string[] = [];
  const stages = [
    ["Engineer", "proposal", "completed"],
    ["Inspector", "isolation", "passed"],
    ["Publisher", "publish-intent", "pending"],
    ["Publisher", "draft", "pending"],
    ["Inspector", "remote", "reviewable"],
  ] as const;
  let previous = -1;
  const proposal = hash(source);
  if (!/^[a-f0-9]{40}$/.test(head)) errors.push("Require the full lowercase PR head.");
  for (const [stage, [role, action, outcome]] of stages.entries()) {
    const matches = events.flatMap((event, index) =>
      event.role === role && event.action === action ? [{ event, index }] : [],
    );
    const match = matches[0];
    if (matches.length !== 1 || !match) {
      errors.push(`Require exactly one ${role} ${action}.`);
      continue;
    }
    const { event, index } = match;
    if (index <= previous) errors.push(`${action} is out of order.`);
    previous = index;
    if (event.outcome !== outcome) errors.push(`${action} must be ${outcome}.`);
    const expected = stage < 3 ? proposal : head;
    if (event.digest !== expected) errors.push(`${action} digest differs from the public draft.`);
    if (action === "draft" && event.detail !== "https://github.com/Manav9547/nightops/pull/14")
      errors.push("Require the archived PR #14 URL.");
  }
  return errors;
}
