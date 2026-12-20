// Radar Agent Network browser runtime v0.2.
// Loads the published network JSON, scores every specialist against the task
// by capability match, excludes agents whose free quota is exhausted, walks
// the declared fallback chain, and returns a full routing trace with reasons.
// With a visitor BYOK key it calls an OpenAI-compatible router (Otari
// default) with timeout + one retry; without a key it still demonstrates
// routing deterministically. The host pays nothing either way.

export async function loadNetwork(url = "radar_agent_network.network.json", fetchFn = fetch) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error("network fetch failed: " + res.status);
  const net = await res.json();
  validate(net);
  return net;
}

export function validate(net) {
  if (!net?.metadata?.front_agent) throw new Error("metadata.front_agent missing");
  if (!Array.isArray(net.tools) || net.tools.length < 2) throw new Error("network needs >=2 agents");
  const names = new Set();
  for (const a of net.tools) {
    if (!a.name || !a.function?.description || !a.instructions)
      throw new Error("agent missing name/description/instructions: " + (a.name || "?"));
    if (names.has(a.name)) throw new Error("duplicate agent " + a.name);
    names.add(a.name);
  }
  if (!names.has(net.metadata.front_agent)) throw new Error("front agent missing");
  for (const a of net.tools) {
    for (const t of a.tools || [])
      if (typeof t === "string" && !t.startsWith("http") && !names.has(t))
        throw new Error("unknown tool " + t + " on " + a.name);
    const r = a.x_radar;
    if (a.name === net.metadata.front_agent) continue;
    if (!r || !["healthy", "limited"].includes(r.status))
      throw new Error("agent " + a.name + " missing valid x_radar.status");
    if (!Array.isArray(r.capabilities) || !r.capabilities.length)
      throw new Error("agent " + a.name + " missing capabilities");
    for (const f of r.fallback || [])
      if (!names.has(f)) throw new Error("unknown fallback " + f + " on " + a.name);
  }
  return true;
}

// Capability -> task keywords. Scoring is transparent: every point in the
// trace can be explained by a matched keyword or capability name.
const KEYWORDS = {
  planning: ["plan", "roadmap", "steps", "organize", "schedule"],
  coordination: ["coordinate", "assign", "team", "delegate"],
  decision: ["decide", "decision", "final call", "choose", "verdict on"],
  strategy: ["strategy", "launch", "positioning", "growth"],
  coding: ["code", "build", "implement", "program", "function", "app", "script"],
  debugging: ["bug", "fix", "error", "crash", "broken", "debug"],
  testing: ["test", "tests", "coverage", "regression"],
  refactoring: ["refactor", "clean up code", "restructure"],
  review: ["review", "check this", "before it ships", "look over"],
  verification: ["verify", "fact check", "is this true", "evidence"],
  "quality-gate": ["quality", "ship", "release gate", "go/no-go"],
  research: ["research", "find", "investigate", "look into", "sources"],
  comparison: ["compare", "versus", "vs", "which is better", "alternatives"],
  "fact-checking": ["fact", "claim", "true or false"],
  "market-scan": ["market", "competitor", "pricing", "trend"],
  audit: ["audit", "inspect", "holes", "findings"],
  security: ["security", "vulnerability", "exploit", "permission"],
  risk: ["risk", "danger", "what could go wrong"],
  operations: ["deploy", "server", "daemon", "uptime", "restart", "watchdog"],
  deployment: ["deploy", "publish", "hosting", "release to"],
  monitoring: ["monitor", "heartbeat", "alert", "watch"],
  recovery: ["recover", "restore", "down", "outage", "revive"],
  writing: ["write", "draft", "article", "essay"],
  copywriting: ["copy", "headline", "selling", "bio"],
  captions: ["caption", "post text", "hashtag"],
  scripts: ["script for", "voiceover", "narration"],
  data: ["data", "dataset", "numbers", "statistics"],
  spreadsheets: ["spreadsheet", "excel", "csv", "sheet"],
  metrics: ["metrics", "kpi", "conversion", "retention"],
  dashboards: ["dashboard", "chart", "graph", "report view"],
};

export function scoreAgents(net, task) {
  const text = " " + String(task).toLowerCase() + " ";
  const front = net.metadata.front_agent;
  return net.tools
    .filter(a => a.name !== front)
    .map(a => {
      let score = 0; const matched = [];
      for (const cap of a.x_radar.capabilities) {
        if (text.includes(cap.replace(/-/g, " "))) { score += 3; matched.push(cap); continue; }
        for (const kw of KEYWORDS[cap] || [])
          if (text.includes(kw)) { score += 2; matched.push(`${cap}:${kw}`); break; }
      }
      // Headroom bonus: prefer agents with quota to spare, never enough to
      // beat a real capability match.
      const headroom = a.x_radar.status === "healthy"
        ? Math.max(0, (100 - (a.x_radar.quota_used_pct ?? 50)) / 100) : 0;
      return { agent: a.name, score: +(score + headroom).toFixed(2),
               capabilityScore: score, matched,
               status: a.x_radar.status, quota: a.x_radar.quota,
               resetsIn: a.x_radar.resets_in };
    })
    .sort((x, y) => y.score - x.score);
}

export function route(net, task) {
  const byName = Object.fromEntries(net.tools.map(a => [a.name, a]));
  const candidates = scoreAgents(net, task);
  const wanted = candidates[0].agent;
  const trace = [], skipped = [];
  const tryAgent = (name, why) => {
    const a = byName[name];
    if (!a) return null;
    if (a.x_radar?.status === "limited") {
      skipped.push({ agent: name, reason: `${a.x_radar.quota}, resets in ${a.x_radar.resets_in}` });
      trace.push({ step: "skip", agent: name, reason: skipped[skipped.length - 1].reason });
      return null;
    }
    trace.push({ step: "choose", agent: name, reason: why });
    return name;
  };
  // 1) best-scoring healthy specialist, in score order
  let chosen = null;
  for (const c of candidates) {
    if (c.capabilityScore === 0 && chosen) break;
    chosen = tryAgent(c.agent, c.agent === wanted
      ? `best capability match (score ${c.score}: ${c.matched.join(", ") || "headroom"})`
      : `next healthy specialist (score ${c.score})`);
    if (chosen) break;
    if (c.capabilityScore === 0) break; // no signal: use fallback chain below
  }
  // 2) declared fallback chain of the wanted agent
  if (!chosen)
    for (const f of byName[wanted].x_radar.fallback || []) {
      chosen = tryAgent(f, `declared fallback of ${wanted}`);
      if (chosen) break;
    }
  // 3) lead as coordinator of last resort, then any healthy agent
  if (!chosen) chosen = tryAgent("lead_agent", "coordinator of last resort");
  if (!chosen)
    for (const a of net.tools)
      if (a.name !== net.metadata.front_agent && (chosen = tryAgent(a.name, "any healthy agent"))) break;
  if (!chosen) throw new Error("all agents limited; earliest reset wins, retry later");
  return { chosen, wanted, skipped, candidates, trace };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function runTask(net, task, cfg = {}) {
  const r = route(net, task);
  const agent = net.tools.find(a => a.name === r.chosen);
  if (!cfg.apiKey)
    return { ...r, live: false,
      answer: `[demo routing] "${task}" -> ${r.chosen}. Add your Otari/OpenRouter key to get a live model answer from this agent.` };
  const fetchFn = cfg.fetchFn || fetch;
  const timeoutMs = cfg.timeoutMs ?? 30000;
  const attempts = (cfg.retries ?? 1) + 1;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchFn((cfg.baseUrl || "https://api.otari.ai/api/v1") + "/chat/completions", {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.apiKey },
        body: JSON.stringify({ model: cfg.model || "alibaba/qwen3.8-flash", messages: [
          { role: "system", content: agent.instructions }, { role: "user", content: task }] }),
      });
      if (res.status >= 500 && i < attempts - 1) { lastErr = new Error("router HTTP " + res.status); await sleep(cfg.backoffMs ?? 600); continue; }
      if (!res.ok) throw new Error("router HTTP " + res.status);
      const data = await res.json();
      return { ...r, live: true, attempts: i + 1, answer: data.choices[0].message.content };
    } catch (e) {
      lastErr = e.name === "AbortError" ? new Error(`router timeout after ${timeoutMs}ms`) : e;
      if (i < attempts - 1) { await sleep(cfg.backoffMs ?? 600); continue; }
    } finally { clearTimeout(timer); }
  }
  throw lastErr;
}
