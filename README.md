# Radar Agent Network

**Live:** https://slowwilly20.github.io/radar-agent-network/

An open agentic website for the Open Agentic Web Challenge (deadline
11 Jan 2027 16:00 UTC) whose agent network **knows its own free-tier
limits** and routes every task to the best healthy agent — with a visible
trace explaining every skip. Born from running a real 16-seat agent team
on free quotas, where "which provider is exhausted right now?" is a daily
routing problem, not a theoretical one.

## Architecture

```
index.html                        interface: agent cards, quota bars, routing trace
runtime.js                        validate + capability-scoring router + BYOK caller
radar_agent_network.network.json  network definition (9 agents, spec shape)
agent-manifest.json               site manifest: networks, runtime, inference, peer policy
runtime.test.mjs                  20 tests, no dependencies
```

The network has a front agent (`radar_router`) and 8 specialists —
lead, coder, reviewer, research, auditor, ops, writer, data — each
publishing sanitized quota state in `x_radar`: `status`
(healthy/limited), `quota`, `quota_used_pct`, `resets_in`,
`capabilities`, and a declared `fallback` chain. No credentials, no
private team data: status is illustrative and safe to publish.

## How routing works

1. **Score** — every specialist is scored against the task text by
   capability match (capability names and per-capability keywords), plus
   a small quota-headroom bonus that can never beat a real match.
2. **Exclude** — agents whose free quota is exhausted are skipped, with
   the reason recorded (`weekly limit reached, resets in 5 days`).
3. **Fall back** — best healthy specialist → the wanted agent's declared
   fallback chain → lead as coordinator of last resort → any healthy
   agent. If all are limited, routing fails loudly instead of pretending.
4. **Trace** — the result carries `wanted`, scored `candidates`,
   `skipped` with reasons, `chosen`, and a step-by-step `trace`. The UI
   renders it, so a visitor sees *why* their task landed where it did.
5. **Answer (optional, BYOK)** — with the visitor's own Otari/OpenRouter
   key, the chosen agent's instructions call an OpenAI-compatible router
   with a 30s timeout and one retry on 5xx/network errors. The key stays
   in the visitor's browser; the site host pays nothing. Without a key,
   routing still demonstrates deterministically.

Example: *"Review this plan before it ships"* wants `reviewer_agent`,
finds it limited, and lands on the next healthy specialist — trace shown.

## Run

```sh
python3 -m http.server 8080 --directory .
# open http://127.0.0.1:8080/
```

## Test

```sh
node runtime.test.mjs   # 20/20: validation, scoring, routing per role,
                        # limited-skip + fallback, trace, retry, timeout
```

License: MIT.
