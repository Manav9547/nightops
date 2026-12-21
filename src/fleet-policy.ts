import { adapter } from "./capability.ts";
import { z } from "zod";
import { githubBase, projectKey, type Profile, type Reader, type Issue } from "./catalog.ts";
import { repository, safePath } from "./discovery.ts";
import { hash, type Ledger } from "./ledger.ts";
import { family, rules } from "./rule-book.ts";
import { candidates } from "./targets.ts";

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const ref = z.string().regex(/^nightops\/fix-(?:http-)?[a-f0-9]{64}$/);
const target = z.strictObject({
  repo: z.string().refine((s) => repository(s) === s),
  key: z.string().refine((s) => projectKey(s) === s && !s.startsWith("local:")),
  branch: z.string().refine((s) => safePath(s) && !s.startsWith("-")),
  root: z.string().refine((s) => !s || safePath(s)),
  mode: z.enum(["monitor", "draft", "transport", "contract"]),
  adapter: adapter.optional(),
  prior: z
    .array(z.strictObject({ number: z.number().int().positive(), commit: sha, base: sha, ref }))
    .max(5),
});
export type Target = z.infer<typeof target>;
export function readFleet(input: unknown) {
  const rows = z.array(target).min(2).max(8).parse(input);
  if (new Set(rows.map((t) => t.repo.toLowerCase())).size !== rows.length)
    throw Error("Duplicate repository");
  if (rows.some((t) => t.adapter) && rows.some((t) => t.mode === "draft"))
    throw Error("Do not combine draft policies");
  for (const t of rows) {
    if (
      (t.mode === "contract") !== Boolean(t.adapter) ||
      (t.adapter && (t.root || t.branch !== "main"))
    )
      throw Error("Invalid contract mode");
    if (
      t.mode === "transport" &&
      (t.repo !== "Manav9547/nightops" ||
        !t.prior.some((d) => d.ref.startsWith("nightops/fix-http-")))
    )
      throw Error("HTTP replay requires the NightOps adapter");
  }
  return rows;
}

export function incident(p: Profile, i: Issue) {
  return hash(JSON.stringify([p.repo, p.sha, i.rule, i.path, i.line]));
}

export async function shortlist(p: Profile, root: string, read: Reader) {
  if (!p.analysis || p.total !== p.findings.length || p.partial) throw Error("Incomplete baseline");
  const rows = z
    .array(z.object({ head: z.object({ ref: z.string() }) }))
    .max(99)
    .parse(
      await read(
        githubBase +
          p.repo +
          "/pulls?state=all&base=" +
          encodeURIComponent(p.branch) +
          "&per_page=100",
      ),
    );
  const refs = new Set(rows.map((row) => row.head.ref));
  return candidates(p, root)
    .filter((i) => !refs.has("nightops/fix-" + incident(p, i)))
    .slice(0, 10)
    .map((i) => {
      const code = family(i.rule, i.path);
      if (!code) throw Error("Unsupported finding");
      return { ...i, goal: rules[code] };
    });
}

export function approved(t: Target, p: Profile, env = process.env) {
  return (
    t.mode === "draft" &&
    t.repo === env.NIGHTOPS_DRAFT_REPO &&
    p.repo === t.repo &&
    p.branch === t.branch &&
    p.sonar === t.key &&
    p.sha === env.NIGHTOPS_DRAFT_BASE
  );
}

export function reserve(db: Ledger, p: Profile, issue: Issue) {
  const key = "reserved:" + p.repo;
  const id = incident(p, issue);
  db.atomic(() => {
    const existing = db.read<string>(key);
    if (existing && existing !== id) throw Error("Draft slot already reserved");
    if (!existing) {
      db.save(key, id);
      db.event("Publisher", p.repo, "reserved", id);
    }
  });
  return id;
}

export function same(a: Issue, b: Issue) {
  return a.rule === b.rule && a.line === b.line && a.path === b.path;
}
