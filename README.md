# Twiggy Genie

Twiggy Genie is a food-ordering workspace for India AI Open, AI Engineer Build. It combines a commerce API, an authenticated remote MCP server and a conversational web agent.

Live workspace [Twiggy Genie](https://twiggy-genie-india-ai-open-2026.vercel.app). The public deployment uses Turso for persistent storage.

## Run locally

Use Node.js 22 or later.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The first authenticated request creates and seeds a local SQLite database in `.data/`. The web workspace creates a guest on first use. Use Profile to set a city, address, diet, allergens and budget, or create a permanent account. Guest sessions are browser-specific. No shared password is required for judging.

On Vercel, Genie attempts to use the project's OIDC identity with AI Gateway and `recursive/flint-v1.1`. The model was listed as free at implementation time. Vercel may require a payment method to enable Gateway access. The current production account returned HTTP 403 requesting a payment method, so the live app uses the deterministic interpreter until access is configured. Alternatively, set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` in the deployment environment for an OpenAI-compatible provider. The default endpoint is Groq's API. The model extracts preferences through a structured tool call. Commerce actions always go through the same MCP tools. No restaurant descriptions are sent to the model.

## MCP connection

The remote endpoint is `/mcp`, using Streamable HTTP and `Authorization: Bearer <token>`. Get a fresh isolated test user with

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Configure your MCP client with the full endpoint URL and the bearer header. The workspace also provides a token under **Connect MCP**. Keep tokens private. For remote deployment, replace localhost with the live domain.

Tools include `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. The additional `set_cart_item` and `clear_cart` tools support editing. Each has typed input and output schemas. Preview returns a five-minute, user-bound, single-use confirmation ID. A cart or profile change invalidates it. Totals above ₹2,000 require a separate high-value acknowledgement before a confirmation ID is issued.

## Commerce API

All routes below require a session cookie or bearer token unless noted.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/auth/signup`, `/api/auth/login` | Create or authenticate an account |
| POST | `/api/auth/demo`, `/api/auth/logout` | Guest session or logout |
| GET, PATCH | `/api/profile` | Read or update food profile |
| POST | `/api/eval/token` | Create an isolated test user, no authentication required |
| GET | `/api/restaurants` | Filter by city, cuisine, query, veg, max_price, min_rating, max_eta, spice_level |
| GET | `/api/menus/:restaurantId` | Read a safety-filtered menu |
| GET, POST, PATCH, DELETE | `/api/cart` | Read, add, set quantity, or clear |
| POST | `/api/orders/preview` | Generate a confirmation |
| GET, POST | `/api/orders` | List or place an order |
| GET, DELETE | `/api/orders/:id` | Track or cancel an owned order |
| POST | `/api/chat` | Stream newline-delimited tool and reply events |

## Verification

```bash
npm test
npm run eval
npm run build
npm run smoke
node scripts/verify-live.mjs https://twiggy-genie-india-ai-open-2026.vercel.app
```

The evaluation runs all 40 supplied intents through Genie and an in-memory MCP client against the real commerce database. It records task success, constraint violations, tool calls, latency and model cost. The offline evaluation disables the model, so its model cost is zero. It checks the supplied expectations against the resulting cart, tool trace and response. Refusing an unavailable safe match can satisfy a confirmation-before-order expectation. These are local measurements and do not predict hidden-test scores. See [the evaluation report](docs/EVALUATION.md) for results.

| Local offline metric | Result |
| --- | --- |
| Task success | 40/40 (100%) |
| Constraint violations | 0 |
| Average tool calls | 3.425 |
| Average latency | 202 ms |
| Model cost | $0, model disabled |

To measure a configured model, set the provider variables in the shell and run `npm run eval -- --model`. This makes real provider requests. Set `MODEL_INPUT_USD_PER_MILLION` and `MODEL_OUTPUT_USD_PER_MILLION` for an estimated cost. The report uses null when cost is unknown.

## Deployment

Deploy the project to Vercel using Node.js 22. Connect a Turso Cloud database through the Vercel Marketplace and ensure `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are available in Production. The app initializes its schema and seeds the catalogue on first use. Set the optional LLM variables in Production for model-backed interpretation. Never commit credentials. Redeploy after changing environment variables.

Production refuses a local file database on Vercel because function storage is ephemeral. Test signup, chat, MCP token issuance and the preview/order flow on the production URL in a private window. Keep the deployment available through 31 January.

## Feature status

| Requirement | Implementation |
| --- | --- |
| M1 | Password authentication, profile and user-owned carts and orders |
| M2 | Search, menus, distance-based ETA, cart, checkout and time-driven status simulation |
| M3 | Typed authenticated Streamable HTTP MCP and single-use confirmations |
| M4 | Multi-turn cart edits, clarification, preview and explicit confirmation |
| M5 | Server-side diet, allergen, availability and high-value checks |
| M6 | Reproducible 40-intent offline evaluation |
| G1 | Streamed replies, visible tool trace and live cart |
| G2 | “Your usual” uses the user's order history and rechecks current availability and safety |
| G3 | Live order status in chat via SSE, with polling in order history |
| Bonus | Browser speech recognition and speech synthesis for voice ordering |

## AI usage log

Codex assisted with the architecture, implementation, tests and documentation. The implementation uses a bounded model interpretation step and independently validates commerce operations. The offline interpreter, confirmation checks, isolation tests and evaluation are reviewed through executable tests. The user should review the code and be ready to explain its decisions during the walkthrough.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [the build plan](docs/ROUND2-PLAN.md).
