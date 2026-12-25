# Walkthrough preparation

Practice explaining the code in your own words. The interviewer may ask about any file.

## Follow one order

1. Open `app/page.tsx` and find `send`. It reads newline-delimited events from `/api/chat` and updates the chat and cart.
2. Open `app/api/chat/route.ts`. It authenticates the session, validates the request and streams events.
3. Open `lib/agent.ts`. The controller interprets constraints, calls MCP tools, previews the cart and waits for an explicit yes.
4. Open `lib/tools.ts`. The same schemas and handlers serve the web agent and external clients.
5. Open `lib/commerce.ts`. Cart edits and checkout enforce dietary and allergen restrictions. Checkout consumes a user-bound, expiring confirmation in a transaction.
6. Open `lib/db.ts`. It creates tables and seeds the supplied catalogue. Local SQLite and remote Turso use the same SQL.

## Questions to rehearse

**Why does confirmation live in code?** A model can misunderstand or be manipulated. The server checks the confirmation ID, expiry, user, current cart and profile. It marks the ID used in the same transaction that creates the order.

**When does Genie ask a question?** It asks when the food is ambiguous, no safe result exists, a change needs clarification or a high-value total needs acknowledgement. An order requires a separate explicit confirmation.

**How are prompt injections handled?** Restaurant descriptions remain catalogue data. They are omitted from model input and tool results. The model can only suggest bounded preference values. Commerce checks every action independently.

**How is delivery time calculated?** The code adds preparation time, Haversine distance converted at 20 km/h and a three-minute handoff. The default location is the city centre. Coordinates can be set in the profile.

**How are users isolated?** Session tokens are random and hashed in storage. Cart, order and confirmation queries include the authenticated user ID.

**What broke during evaluation?** The first offline run returned a generic refusal for a bulk request for a dish unavailable in the city. The response now asks for another dish and a spending limit. The second run passed the local checks. This does not establish hidden-test performance.

**Where did AI help?** Codex helped create and review the implementation, tests and documentation. Genie uses a bounded model interpretation step when configured. The commerce rules and confirmation checks remain deterministic.

**What would you improve next?** Add verified address geocoding, broader abuse controls and a larger multi-turn evaluation set. Measure the model-backed path separately from the offline fallback.

## Practice

Run `npm test`, `npm run eval` and `npm run build`. Then run `npm run smoke`. In the UI, ask for a meal, change its quantity, confirm with yes and watch the order status. Use Connect MCP to inspect the remote endpoint with a separate client.
