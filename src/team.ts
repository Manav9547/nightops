import {
  type AgentWorkflowCheckpoint,
  AgentWorkflowRunner,
  type AgentWorkflowRunOutput,
  agent,
  agentStep,
  defineWorkflow,
  inputStep,
  type ModelProvider,
  OmegaRuntime,
  outputStep,
  ProviderRegistry,
  ToolRegistry,
  tool,
  toolStep,
} from "@future-agi/omega-core";

export type TeamRole = "Sentinel" | "Detective" | "Engineer" | "Inspector" | "Reporter";

export interface RunTeamOptions {
  input: string;
  provider: ModelProvider;
  runRole: (role: TeamRole, previous: string) => Promise<string>;
  checkpoint?: AgentWorkflowCheckpoint;
  onCheckpoint?: (workflowRunId: string, checkpoint: AgentWorkflowCheckpoint) => Promise<void>;
}

/** Model reviews are advisory: only role-tool facts feed subsequent role tools. */
export async function runTeam(options: RunTeamOptions): Promise<AgentWorkflowRunOutput> {
  const tools = new ToolRegistry({ validateInput: true });
  const roleStep = (role: TeamRole, previous: string) => {
    const definition = tool<{ previous: string }, { fact: string }>({
      name: role,
      description: `Run the caller-owned ${role} operation.`,
      inputSchema: { previous: "string" },
      async execute({ previous }) {
        return { fact: await options.runRole(role, previous) };
      },
    });
    tools.register(definition);
    return toolStep(role, definition, { arguments: { previous } });
  };
  const review = (id: string, mission: string, source: TeamRole) =>
    agentStep(
      id,
      agent({
        id,
        name: id,
        model: options.provider.id,
        instructions: `${mission} Read-only advisory review only. Do not perform actions, call tools, delegate, or claim changes were made. Return text findings only.`,
        tools: [],
        handoffs: [],
        memory: false,
        learning: false,
      }),
      { inline: true, input: `{{nodes.${source}.content.fact}}` },
    );
  const workflow = defineWorkflow({
    id: "nightops-team",
    name: "NightOps team",
    steps: [
      inputStep("Input"),
      roleStep("Sentinel", "{{input}}"),
      roleStep("Detective", "{{nodes.Sentinel.content.fact}}"),
      review(
        "DetectiveReview",
        "Assess the investigation evidence for gaps and alternative explanations.",
        "Detective",
      ),
      roleStep("Engineer", "{{nodes.Detective.content.fact}}"),
      roleStep("Inspector", "{{nodes.Engineer.content.fact}}"),
      roleStep("Reporter", "{{nodes.Inspector.content.fact}}"),
      review(
        "ReporterReview",
        "Assess the final report for clarity, unsupported claims, and residual risks.",
        "Reporter",
      ),
      outputStep("Results", {
        input: {
          fact: "{{nodes.Reporter.content.fact}}",
          detectiveFindings: "{{nodes.DetectiveReview.content}}",
          reporterFindings: "{{nodes.ReporterReview.content}}",
        },
      }),
    ],
  });
  const runtime = new OmegaRuntime({
    providers: new ProviderRegistry().register(options.provider),
    tools,
  });
  const runner = new AgentWorkflowRunner({
    runtime,
    // Persistence belongs to the caller; resume skips completed checkpoint nodes.
    journal: false,
    async onEvent(event) {
      if (event.kind === "workflow.checkpointed" && event.checkpoint) {
        await options.onCheckpoint?.(event.workflowRunId, event.checkpoint);
      }
    },
  });
  const input = { input: options.input };
  const result = options.checkpoint
    ? await runner.resume(workflow.workflow, input, {
        checkpoint: options.checkpoint,
      })
    : await runner.run(workflow.workflow, input);
  if (result.status === "failed") {
    throw new Error(
      `Team workflow failed: ${result.steps.find((step) => step.status === "failed")?.error ?? result.statusReason ?? "unknown failure"}`,
    );
  }
  return result;
}
