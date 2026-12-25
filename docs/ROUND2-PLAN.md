# Round 2 build plan

## Priorities

1. Implement M1 and M2 with persistent, user-scoped commerce data and dataset seeding.
2. Implement M3 with the official MCP SDK, exact tool names, authentication and confirmation enforcement.
3. Implement M4 and M5 with a shared MCP client, multi-turn edits, explicit confirmation and safety checks.
4. Run M6 on the supplied intents and record actual results.
5. Verify the web workspace, production build, public repository and live endpoints.
6. Prepare the walkthrough and submit the verified links before the deadline.

## Stack

Next.js and TypeScript host the UI and HTTP routes. The official MCP SDK supplies the server and internal client. SQLite runs locally and Turso provides persistent remote storage for Vercel. An optional OpenAI-compatible model interprets food preferences.

## Schedule

The brief-specific page says 27 December at 11:59 PM IST. The general rules page says 26 December at 11:59 PM IST. Use 26 December as the safe submission target and verify the active submission timer. Make meaningful commits as work progresses. Never backdate commits.

## Walkthrough practice

Explain the request path from chat through MCP to commerce, the user isolation model, the confirmation fingerprint and expiry, the high-value check, the injection boundary, the ETA calculation and one real evaluation failure. Demonstrate an edit followed by explicit confirmation.
