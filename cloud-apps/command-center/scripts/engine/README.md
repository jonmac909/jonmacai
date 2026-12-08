# engine scripts (card t_51596096fe1444e6)

Runtime copies live in `D:\AgentTeam\tools` on GPU1 and are what the team runs:
`engine_apps.py`, `test_engine_apps.py`, `engine_apps_d1\wrangler.jsonc`.
These files are byte-identical to them; `test/engine-scripts.test.mjs` fails if they differ
(set ENGINE_TOOLS_DIR to point it elsewhere; it skips where the runtime folder does not exist).
Edit both copies together.
