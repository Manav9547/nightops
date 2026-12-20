import type { Issue, Profile } from "./catalog.ts";
import { safePath } from "./discovery.ts";
export function candidates(profile: Profile, root: string) {
  const base = root ? root + "/src/" : "src/";
  if (
    profile.partial ||
    !profile.analysis ||
    !["success", "none"].includes(profile.ci) ||
    !["OK", "ERROR", "NONE", "WARN"].includes(profile.gate) ||
    !profile.projects.some((p) => p.root === root && p.supported)
  )
    return [];
  return profile.findings.filter(
    (i) =>
      i.line > 0 &&
      safePath(i.path) &&
      i.path.startsWith(base) &&
      !/(?:^|[/.])(?:__tests__|tests?|spec|fixtures?|mocks?|__mocks__)(?:[/.]|$)|\.d\.ts$|(?:^|\/)\./i.test(
        i.path,
      ) &&
      ((i.rule === "typescript:S2871" && /\.tsx?$/.test(i.path)) ||
        (i.rule === "typescript:S6759" && i.path.endsWith(".tsx")) ||
        (["javascript:S7773", "typescript:S7773"].includes(i.rule) && /\.[jt]sx?$/.test(i.path))),
  );
}
export function selected(profile: Profile, root: string, id: string): Issue {
  const matches = candidates(profile, root).filter((issue) => issue.id === id);
  if (matches.length !== 1 || !matches[0])
    throw Error("Finding no longer eligible on this revision");
  return matches[0];
}
export type RepairResult = {
  repo: string;
  sha: string;
  root: string;
  issue: Issue;
  execution: string;
  analysis: string;
  tests: number;
  build: boolean;
  digest: string;
  patch: string;
  scan?: { analysis: string; gate: string; before: number; after: number; revision: string };
  draft?: { number: number; commit: string };
};
export type ProjectJob = {
  repo: string;
  sha: string;
  started: string;
  status: "working" | "stopped" | "complete";
  log: { utc: string; message: string }[];
  result?: RepairResult;
};
