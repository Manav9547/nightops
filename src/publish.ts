export interface Remote {
  base(): Promise<string>;
  head(branch: string): Promise<string | null>;
  create(branch: string, sha: string): Promise<void>;
  find(branch: string): Promise<{ number: number; state: string; sha: string; marker: string }[]>;
  draft(branch: string, marker: string): Promise<number>;
}

const fullSha = /^[0-9a-f]{40}$/u;

function refuse(message: string): never {
  throw new Error(`Publish rejected: ${message}`);
}

/** Retry the entire invocation after an uncertain response; never overwrite a ref. */
export async function publish(
  remote: Remote,
  base: string,
  sha: string,
  incident: string,
  type: "rooms" | "transport" = "rooms",
): Promise<number> {
  if (!fullSha.test(base) || !fullSha.test(sha)) refuse("invalid full SHA");
  if (!/^[0-9a-f]{64}$/u.test(incident)) refuse("invalid incident");
  const branch = `nightops/fix-${type === "transport" ? "http-" : ""}${incident}`;
  const marker = `<!-- nightops:incident:${incident} -->`;
  const refs = async (required: boolean) => {
    if ((await remote.base()) !== base) refuse("main moved");
    const head = await remote.head(branch);
    if (head !== sha && (required || head !== null)) refuse("branch moved");
    return head;
  };
  const existing = async () => {
    const prs = await remote.find(branch);
    if (prs.length > 1) refuse("ambiguous PRs");
    const pr = prs[0];
    if (pr && (pr.state !== "open" || pr.sha !== sha || pr.marker !== marker))
      refuse("closed or mismatched PR");
    if (pr && (!Number.isSafeInteger(pr.number) || pr.number <= 0)) refuse("invalid PR number");
    return pr?.number;
  };

  const head = await refs(false);
  let number = await existing();
  if (number !== undefined) {
    await refs(true);
    return number;
  }
  if (head === null) {
    await refs(false);
    await remote.create(branch, sha);
  }
  await refs(true);
  number = await existing();
  if (number !== undefined) {
    await refs(true);
    return number;
  }
  await refs(true);
  const created = await remote.draft(branch, marker);
  await refs(true);
  number = await existing();
  if (number !== created) refuse("draft not reconciled");
  return created;
}

export function verdict(
  head: string,
  ci: { sha: string; status: string },
  sonar: { sha: string; status: string },
): "pending" | "failed" | "reviewable" {
  if (!fullSha.test(head) || ci.sha !== head || sonar.sha !== head) return "pending";
  const statuses = [ci.status, sonar.status];
  if (
    statuses.some((status) =>
      ["failure", "failed", "error", "cancelled", "timed_out"].includes(status),
    )
  )
    return "failed";
  return statuses.every((status) => status === "success") ? "reviewable" : "pending";
}
