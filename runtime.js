// Radar Agent Network browser runtime (MVP profile 0.3 shape).
// Loads the published network JSON, routes a task to a healthy specialist,
// skipping agents whose quota status is "limited". With a visitor BYOK key
// it calls an OpenAI-compatible router (Otari default); without a key it
// still demonstrates routing deterministically.
export async function loadNetwork(url = "radar_agent_network.network.json") {
  const res = await fetch(url);
  if (!res.ok) throw new Error("network fetch failed: " + res.status);
  const net = await res.json();
  validate(net);
  return net;
}
export function validate(net) {
  const names = new Set();
  for (const a of net.tools) {
    if (names.has(a.name)) throw new Error("duplicate agent " + a.name);
    names.add(a.name);
  }
  if (!names.has(net.metadata.front_agent)) throw new Error("front agent missing");
  for (const a of net.tools) for (const t of a.tools || [])
    if (typeof t === "string" && !t.startsWith("http") && !names.has(t))
      throw new Error("unknown tool " + t);
  return true;
}
const RULES = [
  [/code|bug|fix|build|program/i, "coder_agent"],
  [/review|audit|check|verify/i, "reviewer_agent"],
  [/research|find|compare|news/i, "research_agent"],
];
export function route(net, task) {
  const wanted = (RULES.find(([re]) => re.test(task)) || [null, "lead_agent"])[1];
  const byName = Object.fromEntries(net.tools.map(a => [a.name, a]));
  const skipped = [];
  const healthy = a => a && a.x_radar?.status !== "limited";
  // Fallback chain: wanted specialist -> lead -> any healthy agent.
  const chain = [wanted, "lead_agent", ...net.tools.map(a => a.name)];
  let chosen = null;
  for (const name of [...new Set(chain)]) {
    const a = byName[name];
    if (!a) continue;
    if (healthy(a)) { chosen = a; break; }
    skipped.push({ agent: name, reason: a.x_radar?.quota || "limited" });
  }
  if (!chosen) throw new Error("all agents limited; earliest reset wins, retry later");
  return { chosen: chosen.name, wanted, skipped };
}
export async function runTask(net, task, cfg = {}) {
  const r = route(net, task);
  const agent = net.tools.find(a => a.name === r.chosen);
  if (!cfg.apiKey) return { ...r, answer: `[demo routing] "${task}" -> ${r.chosen}. Add your Otari/OpenRouter key to get a live model answer.`, live: false };
  const res = await fetch((cfg.baseUrl || "https://api.otari.ai/api/v1") + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.apiKey },
    body: JSON.stringify({ model: cfg.model || "alibaba/qwen3.8-flash", messages: [
      { role: "system", content: agent.instructions }, { role: "user", content: task }] }),
  });
  if (!res.ok) throw new Error("router HTTP " + res.status);
  const data = await res.json();
  return { ...r, answer: data.choices[0].message.content, live: true };
}
