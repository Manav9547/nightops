import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { adjudicate } from "../src/adjudicate.ts";
import { Ledger } from "../src/ledger.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AgentWorkflowCheckpoint,
  ModelProvider,
  ModelRequest,
  ModelResponse,
} from "@future-agi/omega-core";
import { decide, type Ticket } from "../src/decisions.ts";

const tickets: Ticket[] = [
  {
    id: "a",
    rule: "supported-rule",
    path: "src/a.ts",
    line: 1,
    severity: "warning",
    goal: "Scoped repair",
  },
  {
    id: "b",
    rule: "supported-rule",
    path: "src/b.ts",
    line: 2,
    severity: "warning",
    goal: "Other repair",
  },
];
const plan = "Run independent offline tests and a local rescan.";
const proposal = (id: string | null = "a") => JSON.stringify({ id, plan });
const review = (id: string | null = "a", allow = true) =>
  JSON.stringify({ id, allow, review: "A scoped attempt is worthwhile with tests and rescan." });
const persist = async () => {};
class FakeProvider implements ModelProvider {
  readonly id = "decision-fake";
  readonly supports = ["text"] as const;
  readonly requests: ModelRequest[] = [];
  private readonly answers: string[];
  constructor(answers: string[]) {
    this.answers = answers;
  }
  async generate(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push(request);
    assert.equal(request.tools.length, 0);
    const content = this.answers.shift();
    assert.notEqual(content, undefined, "unexpected model call");
    if (content === undefined) throw new Error("No response queued");
    return { content };
  }
}

test("real agent steps serialize exact planner/guard/skeptic handoffs and preserve execution ID", async () => {
  const provider = new FakeProvider([proposal(), review()]);
  const ids: string[] = [];
  const result = await decide(tickets, provider, async (id) => {
    ids.push(id);
  });
  assert.deepEqual(result.selected, tickets[0]);
  assert.equal(result.plan, plan);
  assert.ok(result.execution);
  assert.ok(ids.length > 0);
  assert.ok(ids.every((id) => id === result.execution));
  assert.equal(provider.requests.length, 2);
  const planner = JSON.stringify(provider.requests[0]?.messages);
  const skeptic = JSON.stringify(provider.requests[1]?.messages);
  assert.match(planner, /explicit operator approval/);
  assert.match(planner, /untrusted data/);
  assert.match(planner, /Scoped repair/);
  assert.match(skeptic, /choice/);
  assert.match(skeptic, /independent offline tests/);
  assert.match(skeptic, /Scoped repair/);
  assert.notEqual(planner, skeptic);
});

for (const [name, answer] of [
  ["false", review("a", false)],
  ["null", review(null)],
] as const) {
  test(`skeptic veto via ${name}`, async () => {
    const result = await decide(tickets, new FakeProvider([proposal(), answer]), persist);
    assert.equal(result.selected, null);
  });
}

test("planner deferral cannot be upgraded by the skeptic", async () => {
  assert.equal(
    (await decide(tickets, new FakeProvider([proposal(null), review(null)]), persist)).selected,
    null,
  );
  await assert.rejects(decide(tickets, new FakeProvider([proposal(null), review("a")]), persist));
});

for (const answer of [
  "",
  "not json",
  "{}",
  proposal("missing"),
  JSON.stringify({ id: "a", plan: "" }),
  JSON.stringify({ id: "a", plan, extra: true }),
  JSON.stringify({ id: "a", plan: "x".repeat(308), extra: true }),
  JSON.stringify({ id: 12, plan: "x".repeat(308) }),
]) {
  test(`guard rejects malformed planner answer ${answer.slice(0, 35)}`, async () => {
    const provider = new FakeProvider([answer, review()]);
    await assert.rejects(decide(tickets, provider, persist));
    assert.equal(provider.requests.length, 1);
  });
}
for (const answer of [
  "",
  "{}",
  "not json",
  review("b"),
  review("missing"),
  JSON.stringify({ id: "a", allow: "true", review: "No." }),
  JSON.stringify({ id: "a", allow: true, review: "" }),
  JSON.stringify({ id: "a", allow: true, review: "x".repeat(301) }),
  JSON.stringify({ id: "a", allow: true, review: "Fine.", extra: true }),
]) {
  test(`rejects malformed or swapped skeptic answer ${answer.slice(0, 35)}`, async () => {
    await assert.rejects(decide(tickets, new FakeProvider([proposal(), answer]), persist));
  });
}

const oversized = (id: string | null = "a") => JSON.stringify({ id, plan: "x".repeat(308) });

test("308-character planner response is corrected before exact guard/skeptic handoff", async () => {
  const provider = new FakeProvider([oversized(), proposal(), review()]);
  const result = await decide(tickets, provider, persist);
  assert.equal(result.plan, plan);
  assert.deepEqual(result.selected, tickets[0]);
  assert.equal(provider.requests.length, 3);
  const correction = JSON.stringify(provider.requests[1]?.messages);
  assert.doesNotMatch(correction, /x{308}/);
  assert.match(correction, /original plan is intentionally omitted/);
  assert.match(JSON.stringify(provider.requests[2]?.messages), /Run independent offline tests/);
});

for (const [name, corrected] of [
  ["swapped id", proposal("b")],
  ["still overlong", oversized()],
  ["extra field", JSON.stringify({ id: "a", plan, extra: true })],
  ["empty plan", JSON.stringify({ id: "a", plan: "" })],
  ["invalid JSON", "not json"],
] as const) {
  test(`planner correction fails closed for ${name} without another retry`, async () => {
    const provider = new FakeProvider([oversized(), corrected]);
    await assert.rejects(decide(tickets, provider, persist));
    assert.equal(provider.requests.length, 2);
  });
}

test("oversized deferral retains null and cannot be upgraded during correction", async () => {
  const provider = new FakeProvider([oversized(null), proposal(null), review(null)]);
  assert.equal((await decide(tickets, provider, persist)).selected, null);
  const swapped = new FakeProvider([oversized(null), proposal()]);
  await assert.rejects(decide(tickets, swapped, persist));
  assert.equal(swapped.requests.length, 2);
});

test("oversized unknown or normalized identity is never corrected", async () => {
  for (const id of ["missing", " a "]) {
    const provider = new FakeProvider([oversized(id)]);
    await assert.rejects(decide(tickets, provider, persist));
    assert.equal(provider.requests.length, 1);
  }
});

test("corrected planner checkpoint resumes without correction and preserves a veto", async () => {
  let checkpoint: AgentWorkflowCheckpoint | undefined;
  const first = new FakeProvider([oversized(), proposal()]);
  await assert.rejects(
    decide(tickets, first, async (_id, cp) => {
      if (cp.phase === "after_superstep" && cp.completedNodeIds.includes("Planner")) {
        checkpoint = JSON.parse(JSON.stringify(cp));
        assert.doesNotMatch(JSON.stringify(cp), /x{308}/);
        throw Error("restart boundary");
      }
    }),
  );
  assert.ok(checkpoint);
  assert.equal(first.requests.length, 2);
  const resumed = new FakeProvider([review("a", false)]);
  assert.equal((await decide(tickets, resumed, persist, checkpoint)).selected, null);
  assert.equal(resumed.requests.length, 1);
});

test("serialized planner checkpoint resumes without repeating planner and binds input identity", async () => {
  let checkpoint: AgentWorkflowCheckpoint | undefined;
  let execution = "";
  const first = new FakeProvider([proposal()]);
  await assert.rejects(
    decide(tickets, first, async (id, current) => {
      if (current.phase === "after_superstep" && current.completedNodeIds.includes("Planner")) {
        execution = id;
        checkpoint = JSON.parse(JSON.stringify(current));
        throw new Error("persistence boundary stop");
      }
    }),
  );
  assert.ok(checkpoint);
  assert.equal(first.requests.length, 1);
  const resumed = new FakeProvider([review()]);
  const result = await decide(tickets, resumed, persist, checkpoint);
  assert.ok(execution);
  assert.ok(result.execution); // Omega assigns a new execution to a resumed run.
  assert.equal(resumed.requests.length, 1);
  assert.match(JSON.stringify(resumed.requests[0]), /choice/);
  assert.deepEqual(result.selected, tickets[0]);
  await assert.rejects(decide(tickets.slice(1), new FakeProvider([review()]), persist, checkpoint));
});

test("completed checkpoints still validate results against current candidates", async () => {
  let saved: AgentWorkflowCheckpoint | undefined;
  await decide(tickets, new FakeProvider([proposal(), review()]), async (_id, cp) => {
    if (cp.phase === "finished") saved = JSON.parse(JSON.stringify(cp));
  });
  assert.ok(saved);
  const provider = new FakeProvider([]);
  assert.deepEqual((await decide(tickets, provider, persist, saved)).selected, tickets[0]);
  assert.equal(provider.requests.length, 0);
  await assert.rejects(
    decide(
      [
        {
          ...tickets[0],
          id: "a",
          rule: "changed",
          path: "x",
          line: 1,
          severity: "warning",
          goal: "changed",
        },
      ],
      provider,
      persist,
      saved,
    ),
  );
});

test("candidate bounds and duplicate identities are rejected before model calls", async () => {
  const provider = new FakeProvider([]);
  await assert.rejects(decide([], provider, persist));
  await assert.rejects(decide([...tickets, ...tickets], provider, persist));
  await assert.rejects(
    decide(
      Array.from({ length: 11 }, (_, i) => ({
        id: String(i),
        rule: "r",
        path: "a",
        line: 1,
        severity: "warning",
        goal: "g",
      })),
      provider,
      persist,
    ),
  );
  assert.equal(provider.requests.length, 0);
});

test("durable corrected veto survives ledger restart within the unchanged call budget", async () => {
  const dir = mkdtempSync(join(tmpdir(), "decide-correction-"));
  const metadata = {
    id: "correction",
    mode: "lab" as const,
    started: new Date().toISOString(),
    revision: "test",
    configHash: "test",
  };
  let db = new Ledger(dir, metadata);
  const prompts: string[] = [];
  const answers = [oversized(), proposal(), review("a", false)];
  const fake = async (prompt: string) => {
    prompts.push(prompt);
    const answer = answers.shift();
    assert.notEqual(answer, undefined);
    return answer as string;
  };
  try {
    assert.equal((await adjudicate(db, tickets, fake)).selected, null);
    assert.equal(db.read<number>("decisionCalls"), 3);
    assert.doesNotMatch(prompts[1] ?? "", /x{308}/);
    db.close();
    db = new Ledger(dir, metadata);
    assert.equal((await adjudicate(db, tickets, fake)).selected, null);
    assert.equal(prompts.length, 3);
    assert.equal(db.read<number>("decisionCalls"), 3);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const exhausted of [false, true]) {
  test(`failed correction is not retried after restart (budget exhausted: ${exhausted})`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "decide-failed-correction-"));
    const metadata = {
      id: "failed-correction",
      mode: "lab" as const,
      started: new Date().toISOString(),
      revision: "test",
      configHash: "test",
    };
    let db = new Ledger(dir, metadata);
    let calls = 0;
    const fake = async () => {
      calls++;
      return oversized();
    };
    try {
      if (exhausted) db.save("decisionCalls", 3);
      await assert.rejects(adjudicate(db, tickets, fake));
      assert.equal(calls, exhausted ? 1 : 2);
      assert.equal(db.read<number>("decisionCalls"), exhausted ? 4 : 2);
      db.close();
      db = new Ledger(dir, metadata);
      await assert.rejects(adjudicate(db, tickets, fake));
      assert.equal(calls, exhausted ? 1 : 2);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("Tirion receives each Omega instruction once, reuses durable answer and veto", async () => {
  const dir = mkdtempSync(join(tmpdir(), "decide-"));
  const db = new Ledger(dir, {
    id: "veto",
    mode: "lab",
    started: new Date().toISOString(),
    revision: "test",
    configHash: "test",
  });
  const prompts: string[] = [];
  const fake = async (prompt: string) => {
    prompts.push(prompt);
    return prompts.length === 1 ? proposal() : review("a", false);
  };
  try {
    for (let i = 0; i < 2; i++) assert.equal((await adjudicate(db, tickets, fake)).selected, null);
    assert.equal(prompts.length, 2);
    assert.doesNotMatch(prompts[0] ?? "", /approval is present/);
    assert.match(prompts[0] ?? "", /Rank the supplied/);
    assert.match(prompts[1] ?? "", /Review only/);
    assert.match(prompts[1] ?? "", /independent offline tests and a local rescan/);
    const scoped = await adjudicate(
      db,
      tickets,
      async (prompt) => {
        prompts.push(prompt);
        return prompts.length === 3 ? proposal() : review("a", false);
      },
      { repo: "demo/app", sha: "a".repeat(40), cloud: "cloud", local: "local" },
    );
    assert.equal(scoped.selected, null);
    assert.equal(prompts.length, 4);
    for (const text of prompts.slice(2)) {
      assert.match(text, /approval is present for at most one unmerged draft in demo\/app/);
      assert.match(text, /You may veto/);
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
