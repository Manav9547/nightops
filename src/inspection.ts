import { inspectRepo, publicRead, localBase, type Profile, type Reader } from "./catalog.ts";
import { patrol } from "./patrol.ts";
import { hash } from "./ledger.ts";
export const readProject: Reader = async (url) => {
  if (!url.startsWith(localBase)) return publicRead(url);
  if (process.env.NIGHTOPS_LOCAL_SONAR !== "1") throw Error("Local analysis disabled");
  const token = process.env.NIGHTOPS_LOCAL_TOKEN;
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(18000),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return r.json();
};
export async function inspect(
  input: string,
  key = "",
  read: Reader = readProject,
): Promise<Profile> {
  let page: Profile | undefined;
  const { execution } = await patrol(async () => {
    const profile = await inspectRepo(input, key, read);
    page = profile;
    const { sha, ci, gate, analysis, findings } = profile;
    return {
      sha,
      ci,
      gate,
      analysisId: analysis,
      scanned: findings.length,
      findings: findings.map((i) => ({
        id: hash(profile.repo + sha + i.id),
        kind: "sonar" as const,
        ref: i.rule,
      })),
    };
  });
  if (!page) throw Error("Incomplete inspection");
  return { ...page, execution };
}
