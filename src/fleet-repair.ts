import type { Profile } from "./catalog.ts";
import { adjudicate } from "./adjudicate.ts";
import { cleared, projectRead, repairProject, scanPackage } from "./external.ts";
import { approved, reserve, same, shortlist, type Target } from "./fleet-policy.ts";
import { inspect } from "./inspection.ts";
import { hash, type Ledger } from "./ledger.ts";
import { localScan } from "./local-scan.ts";
import { prefix, snapshot } from "./project-github.ts";
import { typedSort } from "./sonar-policy.ts";
import { candidates, type RepairResult } from "./targets.ts";

export type Published = RepairResult & {
  failures?: string[];
  draft: { number: number; commit: string };
  ref: string;
};

export async function attempt(db: Ledger, t: Target, p: Profile, canPublish: () => boolean) {
  const { repo, root } = t;
  if (!approved(t, p) || db.read("published:" + repo) || db.read("veto:" + repo)) return;
  const budget = "attempts:" + repo;
  const tries = db.read<number>(budget) ?? 0;
  if (tries >= 2) return;
  const tickets = await shortlist(p, root, projectRead);
  const log = (message: string) => db.event("Fleet", repo, "progress", message);
  log("After duplicate suppression · " + tickets.length + " eligible");
  if (!tickets.length) return;
  db.save(budget, tries + 1);
  const baseline = "baseline:" + repo;
  const local = db.read<Profile>(baseline) ?? (await scanPackage(p, root, log));
  db.save(baseline, local);
  const eligible = candidates(local, root);
  const shared = tickets.filter((ticket) => eligible.some((i) => same(ticket, i)));
  if (!shared.length || local.sha !== p.sha) throw Error("Local and Cloud disagree");
  // Resolve the actual package types before asking the agents to weigh a sort.
  const needsTypes = shared.some((i) => i.rule === "typescript:S2871");
  const files = needsTypes
    ? Object.fromEntries(
        Object.entries(await snapshot(p, root, projectRead)).map(([path, text]) => [
          prefix(root) + path,
          text,
        ]),
      )
    : {};
  const screened = shared.filter((i) => i.rule !== "typescript:S2871" || typedSort(i, files));
  if (!screened.length || !approved(t, p) || !canPublish())
    throw Error("No authorized, type-checked candidate");
  const scope = { repo, sha: p.sha, cloud: p.analysis, local: local.analysis };
  db.event("Guard", repo, "screened", JSON.stringify({ ...scope, count: screened.length }));
  const decision = await adjudicate(db, screened, undefined, scope);
  db.save("plan:" + repo, decision);
  const ticket = decision.selected;
  if (!ticket) {
    db.save("veto:" + repo, true);
    return;
  }
  const issue = eligible.find((i) => same(i, ticket));
  if (!issue) throw Error("Invalid handoff");
  const id = reserve(db, p, issue);
  const result = await repairProject(
    {
      profile: local,
      root,
      issueId: issue.id,
      draft: true,
      decision,
      async beforePublish() {
        const fresh = await inspect(repo, t.key, projectRead);
        if (!approved(t, fresh) || fresh.analysis !== p.analysis || fresh.sha !== p.sha)
          throw Error("Approval or revision changed");
        const remaining = await shortlist(fresh, root, projectRead);
        if (!remaining.some((i) => same(i, ticket) && i.id === ticket.id) || !canPublish())
          throw Error("Draft deadline or evidence changed");
        reserve(db, fresh, issue);
      },
    },
    log,
  );
  if (!result.draft) throw Error("No draft returned");
  const published: Published = { ...result, draft: result.draft, ref: "nightops/fix-" + id };
  db.save("published:" + repo, published);
  db.event("Publisher", repo, "draft", String(result.draft.number), 0, result.draft.commit);
}

export async function confirmRemoval(db: Ledger, published: Published) {
  const { repo, root, sha, issue, draft, digest } = published;
  const prior = db.read<Profile>("baseline:" + repo);
  if (prior?.sha !== sha || prior.analysis !== published.analysis) throw Error("Missing baseline");
  const files = await snapshot({ repo, sha: draft.commit }, root, projectRead);
  const changed = files[issue.path.slice(prefix(root).length)];
  if (!changed || hash(changed) !== digest) throw Error("Published file differs");
  const scan = await localScan("nightops_draft_" + draft.commit, root, draft.commit, files);
  cleared(issue, prior, scan);
  const evidence = {
    commit: draft.commit,
    before: prior.total,
    after: scan.total,
    analysis: scan.analysis,
    gate: scan.gate,
    digest,
  };
  db.save("confirmed:" + repo, evidence);
  db.event("Inspector", repo, "rescanned", JSON.stringify(evidence));
}
