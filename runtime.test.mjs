import assert from "node:assert";
import { readFileSync } from "node:fs";
import { validate, route } from "./runtime.js";
const net = JSON.parse(readFileSync(new URL("./radar_agent_network.network.json", import.meta.url)));
assert.equal(validate(net), true);
let r = route(net, "Review this plan");
assert.equal(r.wanted, "reviewer_agent");
assert.notEqual(r.chosen, "reviewer_agent"); // limited -> skipped
assert.ok(r.skipped.some(s => s.agent === "reviewer_agent"));
r = route(net, "Fix this bug in code");
assert.equal(r.chosen, "coder_agent");
r = route(net, "Research and compare providers");
assert.equal(r.chosen, "research_agent");
const allLimited = structuredClone(net);
for (const a of allLimited.tools) a.x_radar = { status: "limited", quota: "test" };
assert.throws(() => route(allLimited, "anything"), /all agents limited/);
console.log("runtime tests: 6/6 PASS");
