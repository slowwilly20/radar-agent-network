# Radar Agent Network

Open agentic website for the Open Agentic Web Challenge (deadline 11 Jan 2027 16:00 UTC).
An agent network that knows its own free-tier limits and routes each task to a
healthy agent, skipping limited providers — born from running a real 16-seat
agent team (BAND) on free quotas (Radar Paket Gratis).

## Run
`python3 -m http.server 8080 --directory .` then open http://127.0.0.1:8080/
Without a key it demonstrates routing; add your own Otari/OpenRouter key
(BYOK, stays in your browser) for live model answers.

## Files
- `agent-manifest.json` — site manifest (networks, runtime, inference, peer policy)
- `radar_agent_network.network.json` — resolved network definition (Neuro SAN data model, JSON form)
- `runtime.js` — browser runtime: validate, route (skip limited), run via OpenAI-compatible router
- `index.html` — interface + model/key settings

License: MIT.

## Test
`node runtime.test.mjs` — routing, limited-skip fallback chain, all-limited error.
