import assert from "node:assert";
import { readFileSync } from "node:fs";
import { validate, route, scoreAgents, runTask } from "./runtime.js";

const net = JSON.parse(readFileSync(new URL("./radar_agent_network.network.json", import.meta.url)));
let n = 0; const ok = (name, fn) => { fn(); console.log("PASS", ++n, name); };
const okAsync = async (name, fn) => { await fn(); console.log("PASS", ++n, name); };

ok("network has 9 agents and validates", () => {
  assert.equal(net.tools.length, 9); assert.equal(validate(net), true);
});
ok("duplicate agent rejected", () => {
  const c = structuredClone(net); c.tools.push(structuredClone(c.tools[1]));
  assert.throws(() => validate(c), /duplicate/);
});
ok("unknown tool rejected", () => {
  const c = structuredClone(net); c.tools[0].tools.push("ghost_agent");
  assert.throws(() => validate(c), /unknown tool/);
});
ok("unknown fallback rejected", () => {
  const c = structuredClone(net); c.tools[1].x_radar.fallback = ["ghost_agent"];
  assert.throws(() => validate(c), /unknown fallback/);
});
ok("missing capabilities rejected", () => {
  const c = structuredClone(net); c.tools[1].x_radar.capabilities = [];
  assert.throws(() => validate(c), /capabilities/);
});
ok("review task wants reviewer, skips limited, lands healthy", () => {
  const r = route(net, "Review this plan before it ships");
  assert.equal(r.wanted, "reviewer_agent");
  assert.notEqual(r.chosen, "reviewer_agent");
  assert.ok(r.skipped.some(s => s.agent === "reviewer_agent" && /resets in/.test(s.reason)));
});
ok("code task -> coder", () => assert.equal(route(net, "Fix the bug in this code").chosen, "coder_agent"));
ok("research task -> research", () => assert.equal(route(net, "Research and compare free LLM providers").chosen, "research_agent"));
ok("ops task -> ops", () => assert.equal(route(net, "Deploy the server and monitor the daemon heartbeat").chosen, "ops_agent"));
ok("writing task -> writer", () => assert.equal(route(net, "Write a caption and headline for this post").chosen, "writer_agent"));
ok("data task wants data_agent, limited so falls back healthy", () => {
  const r = route(net, "Build a dashboard from this spreadsheet data");
  assert.equal(r.wanted, "data_agent"); assert.notEqual(r.chosen, "data_agent");
});
ok("planning task -> lead", () => assert.equal(route(net, "Plan the launch strategy and make the final call").chosen, "lead_agent"));
ok("audit task -> auditor", () => assert.equal(route(net, "Audit the security risk and report findings").chosen, "auditor_agent"));
ok("trace explains every skip and the choice", () => {
  const r = route(net, "Review this plan before it ships");
  assert.ok(r.trace.some(t => t.step === "skip" && t.reason));
  assert.ok(r.trace.some(t => t.step === "choose" && t.agent === r.chosen && t.reason));
  assert.ok(r.candidates.length === 8 && r.candidates[0].score >= r.candidates[7].score);
});
ok("scoring is capability-driven, not headroom-driven", () => {
  const s = scoreAgents(net, "Fix the bug in this code");
  assert.equal(s[0].agent, "coder_agent"); assert.ok(s[0].capabilityScore >= 4);
});
ok("all limited throws", () => {
  const c = structuredClone(net);
  for (const a of c.tools) if (a.x_radar) a.x_radar.status = "limited";
  assert.throws(() => route(c, "anything"), /all agents limited/);
});
await okAsync("demo mode without key still routes", async () => {
  const r = await runTask(net, "Fix the bug in this code");
  assert.equal(r.live, false); assert.equal(r.chosen, "coder_agent");
});
await okAsync("live call via mock fetch returns answer", async () => {
  const fetchFn = async () => ({ ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: "done" } }] }) });
  const r = await runTask(net, "Fix the bug", { apiKey: "k", fetchFn });
  assert.equal(r.live, true); assert.equal(r.answer, "done"); assert.equal(r.attempts, 1);
});
await okAsync("500 then success retries once", async () => {
  let calls = 0;
  const fetchFn = async () => ++calls === 1
    ? { ok: false, status: 500, json: async () => ({}) }
    : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ok2" } }] }) };
  const r = await runTask(net, "Fix the bug", { apiKey: "k", fetchFn, backoffMs: 1 });
  assert.equal(r.answer, "ok2"); assert.equal(r.attempts, 2);
});
await okAsync("timeout aborts with clear error", async () => {
  const fetchFn = (url, opts) => new Promise((_, rej) =>
    opts.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  await assert.rejects(runTask(net, "Fix the bug", { apiKey: "k", fetchFn, timeoutMs: 20, retries: 0 }), /timeout/);
});
console.log(`runtime tests: ${n}/${n} PASS`);
