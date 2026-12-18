import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ToolRegistry,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from "@future-agi/omega-core";
import type { Snapshot } from "./observe.ts";

// Run every poll through Omega. Only changed evidence warrants the full repair team.
export async function patrol(read: () => Promise<Snapshot>) {
  const tools = new ToolRegistry();
  let snapshot: Snapshot | undefined;
  let failure: unknown;
  const sentinel = tool({
    name: "CollectTrustedRevision",
    description: "Read main, its approved workflow and current Sonar status",
    inputSchema: {},
    async execute() {
      try {
        snapshot = await read();
        return {
          sha: snapshot.sha,
          ci: snapshot.ci,
          gate: snapshot.gate,
          issues: snapshot.findings.length,
        };
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  tools.register(sentinel);
  const flow = defineWorkflow({
    id: "nightops-patrol",
    name: "NightOps periodic inspection",
    steps: [
      inputStep(),
      toolStep("inspect", sentinel, { arguments: {} }),
      outputStep("receipt", { inputFrom: "nodes.inspect.content" }),
    ],
  });
  const runner = new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools }), journal: false });
  const output = await runner.run(flow.workflow, { input: "main" });
  if (failure) throw failure;
  if (!snapshot || output.status !== "succeeded") throw Error("Omega observation unavailable");
  return { snapshot, execution: output.id };
}
