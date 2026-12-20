import type { AgentWorkflowCheckpoint, ModelProvider } from "@future-agi/omega-core";
import { decide, type Ticket } from "./decisions.ts";
import { hash, type Ledger } from "./ledger.ts";
import { ask } from "./worker.ts";

export type Decision = Awaited<ReturnType<typeof decide>>;

export async function adjudicate(db: Ledger, tickets: Ticket[], generate = ask) {
  const key = "decision:" + hash(JSON.stringify(tickets));
  const cached = db.read<Decision>(key);
  if (cached) return cached;
  const provider: ModelProvider = {
    id: "tirion-decision",
    supports: ["text"],
    async generate(request) {
      if (request.tools?.length) throw Error("Unexpected tools");
      const prompt = request.messages.map((m) => m.content).join("\n");
      if (!prompt.includes("explicit operator approval") || prompt.length > 12000)
        throw Error("Invalid Omega decision context");
      const cache = "prompt:" + hash(prompt);
      let content = db.read<string>(cache);
      if (!content) {
        const calls = db.read<number>("decisionCalls") ?? 0;
        if (calls >= 4) throw Error("Decision budget reached");
        db.save("decisionCalls", calls + 1);
        const start = performance.now();
        content = await generate(prompt);
        db.save(cache, content);
        db.event(
          "Tirion",
          "decision",
          "received",
          hash(prompt),
          performance.now() - start,
          hash(content),
        );
      }
      return { content };
    },
  };
  const progress = key + ":checkpoint";
  const result = await decide(
    tickets,
    provider,
    async (id, cp) => {
      if (cp.phase === "failed") return;
      db.atomic(() => {
        db.save(progress, cp);
        if (cp.phase === "after_superstep")
          db.event("Omega", "decision", "checkpoint", cp.completedNodeIds.join(" → "), 0, hash(id));
      });
    },
    db.read<AgentWorkflowCheckpoint>(progress),
  );
  db.atomic(() => {
    db.save(key, result);
    db.event(
      "Skeptic",
      "decision",
      result.selected ? "accepted" : "deferred",
      result.execution,
      0,
      hash(JSON.stringify(result)),
    );
  });
  return result;
}
