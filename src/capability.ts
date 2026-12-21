import { z } from "zod";
import { contractIds } from "./contracts.ts";
import { safePath, repository } from "./discovery.ts";
import type { Profile } from "./catalog.ts";
export const adapter = z.strictObject({
  id: z.enum(contractIds),
  path: z.string().refine((p) => safePath(p) && p.endsWith(".py") && p.length < 100),
  recovery: z.boolean(),
});
export type Adapter = z.infer<typeof adapter>;
const capability = z.strictObject({
  repo: z.string().refine((s) => repository(s) === s),
  sha: z.string().regex(/^[a-f0-9]{40}$/),
  branch: z.literal("main"),
  path: adapter.shape.path,
  id: z.enum(contractIds),
});
export function pins(value = process.env.NIGHTOPS_PINS) {
  const list = z
    .array(capability)
    .max(3)
    .parse(JSON.parse(value ?? "[]"));
  if (new Set(list.map((p) => p.repo.toLowerCase())).size !== list.length)
    throw Error("Duplicate Python repair scope");
  return list;
}
export function allows(
  profile: Pick<Profile, "sha" | "repo" | "branch">,
  spec: Adapter,
  grants = pins(),
) {
  return grants.some(
    (p) =>
      p.repo === profile.repo &&
      p.branch === profile.branch &&
      p.sha === profile.sha &&
      spec.id === p.id &&
      p.path === spec.path,
  );
}
