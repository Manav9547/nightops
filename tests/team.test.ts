import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AgentWorkflowCheckpoint,
  ModelProvider,
  ModelRequest,
  ModelResponse,
} from "@future-agi/omega-core";
import { runTeam, type TeamRole } from "../src/team.ts";

/** No keys, network, or SDK internals: controlled responses through the public provider port. */
class ControlledProvider implements ModelProvider {
  readonly id = "controlled-team";
  readonly supports = ["text"] as const;
  readonly requests: ModelRequest[] = [];
  async generate(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push(request);
    assert.equal(request.tools.length, 0);
    return { content: `advisory-${this.requests.length}` };
  }
}

const roles: TeamRole[] = ["Sentinel", "Detective", "Engineer", "Inspector", "Reporter"];

test("team hands off facts in order and returns two distinct advisory reviews", async () => {
  const provider = new ControlledProvider();
  const calls: [TeamRole, string][] = [];
  let persisted = 0;
  const result = await runTeam({
    input: "incident",
    provider,
    async runRole(role, previous) {
      calls.push([role, previous]);
      assert.ok(persisted > 0, "checkpoint callback finishes before the next role");
      return `${previous}/${role}`;
    },
    async onCheckpoint(id) {
      assert.ok(id);
      await new Promise<void>((resolve) => setImmediate(resolve));
      persisted++;
    },
  });
  assert.equal(result.status, "succeeded");
  assert.deepEqual(
    calls,
    roles.map((role, index) => [role, ["incident", ...roles.slice(0, index)].join("/")]),
  );
  assert.deepEqual(result.output, {
    fact: "incident/Sentinel/Detective/Engineer/Inspector/Reporter",
    detectiveFindings: "advisory-1",
    reporterFindings: "advisory-2",
  });
  assert.equal(provider.requests.length, 2);
  assert.notDeepEqual(provider.requests[0], provider.requests[1]);
  const reviews = result.steps.filter((step) => step.kind === "agent");
  assert.deepEqual(
    reviews.map((step) => [step.nodeId, step.input]),
    [
      ["DetectiveReview", "incident/Sentinel/Detective"],
      ["ReporterReview", "incident/Sentinel/Detective/Engineer/Inspector/Reporter"],
    ],
  );
});

test("serialized Engineer checkpoint resumes without replaying completed tools or review", async () => {
  let checkpoint: AgentWorkflowCheckpoint | undefined;
  await assert.rejects(
    runTeam({
      input: "incident",
      provider: new ControlledProvider(),
      async runRole(role, previous) {
        assert.equal(checkpoint, undefined, "no later role starts before persistence settles");
        return `${previous}/${role}`;
      },
      async onCheckpoint(_id, current) {
        if (current.phase === "after_superstep" && current.completedNodeIds.includes("Engineer")) {
          await new Promise<void>((resolve) => setImmediate(resolve));
          checkpoint = JSON.parse(JSON.stringify(current));
          throw new Error("simulated persistence boundary stop");
        }
      },
    }),
  );
  assert.ok(checkpoint);
  const calls: TeamRole[] = [];
  const provider = new ControlledProvider();
  const result = await runTeam({
    input: "incident",
    provider,
    checkpoint,
    async runRole(role, previous) {
      calls.push(role);
      return `${previous}/${role}`;
    },
  });
  assert.equal(result.status, "succeeded");
  assert.deepEqual(calls, ["Inspector", "Reporter"]);
  assert.equal(provider.requests.length, 1);
  assert.deepEqual(result.output, {
    fact: "incident/Sentinel/Detective/Engineer/Inspector/Reporter",
    detectiveFindings: "advisory-1",
    reporterFindings: "advisory-1",
  });
});

test("team throws on role and model failures", async () => {
  await assert.rejects(
    runTeam({
      input: "incident",
      provider: new ControlledProvider(),
      async runRole() {
        throw new Error("role failed");
      },
    }),
    /Team workflow failed/,
  );
  const provider = new ControlledProvider();
  provider.generate = async () => {
    throw new Error("model failed");
  };
  const calls: TeamRole[] = [];
  await assert.rejects(
    runTeam({
      input: "incident",
      provider,
      async runRole(role, previous) {
        calls.push(role);
        return previous;
      },
    }),
    /Team workflow failed/,
  );
  assert.deepEqual(calls, ["Sentinel", "Detective"]);
});
