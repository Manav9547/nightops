import { classify, probeTransport } from "../lab/transport.ts";
import { blobText, githubBase, object, tree, type Profile } from "./catalog.ts";
import { reviewDraft, type Draft } from "./cloud-review.ts";
import { projectRead } from "./external.ts";
import type { Target } from "./fleet-policy.ts";
import type { Published } from "./fleet-repair.ts";
import { hash, type Ledger } from "./ledger.ts";
import { verifyTransport } from "./repair.ts";
import { httpSource, transportSource } from "./transport-draft.ts";

export async function checkDraft(db: Ledger, draft: Draft, current: string) {
  const { repo, number, commit, base } = draft;
  const observed = new Date().toISOString();
  let value:
    | { status: "unconfirmed"; commit: string }
    | ({ status: "verified" } & Awaited<ReturnType<typeof reviewDraft>>);
  try {
    const result = await reviewDraft(draft, projectRead);
    value = { ...result, status: "verified" };
  } catch {
    value = { status: "unconfirmed", commit };
  }
  const evidence = { number, base, observed, currentBase: current === base, ...value };
  db.save("pr:" + repo + ":" + number, evidence);
  db.event("Reviewer", repo, value.status, JSON.stringify(evidence));
}

export function watched(t: Target, published?: Published): Draft[] {
  const items = t.prior.map((item) => ({ repo: t.repo, branch: t.branch, key: t.key, ...item }));
  if (published)
    items.push({
      repo: t.repo,
      branch: t.branch,
      key: t.key,
      base: published.sha,
      ref: published.ref,
      ...published.draft,
    });
  return items;
}

// Only the pinned NightOps checkout runs on the host. The PR file must match the
// existing transport allowlist and is exercised inside a networkless verifier.
export async function replay(db: Ledger, t: Target, p: Profile) {
  if (t.mode !== "transport" || p.sha !== db.meta.revision) return;
  const draft = t.prior.find((d) => d.ref.startsWith("nightops/fix-http-"));
  if (!draft) throw Error("No registered transport draft");
  const pr = object(await projectRead(githubBase + t.repo + "/pulls/" + draft.number));
  const head = object(pr.head);
  if (
    pr.state !== "open" ||
    pr.draft !== true ||
    head.sha !== draft.commit ||
    head.ref !== draft.ref ||
    object(head.repo).full_name !== t.repo
  )
    throw Error("Draft changed");
  const result = probeTransport();
  const status = classify(result);
  db.event("Sentinel", p.repo, status, JSON.stringify(result));
  if (status !== "fragmented") return;
  const listing = await tree(p.repo, draft.commit, projectRead);
  const file = listing.files.find((f) => f.path === httpSource);
  if (!file || listing.truncated) throw Error("Missing transport file");
  const replacement = await blobText(p.repo, file.sha, projectRead);
  await verifyTransport(JSON.stringify({ old: transportSource(), replacement }), p.sha);
  const evidence = {
    number: draft.number,
    commit: draft.commit,
    base: draft.base,
    current: p.sha,
    digest: hash(replacement),
    retry: result.retry,
    control: result.control,
  };
  db.save("replay:" + p.repo, evidence);
  db.event("Inspector", p.repo, "replayed", JSON.stringify(evidence));
}
