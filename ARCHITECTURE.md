# Architecture

```mermaid
flowchart LR
  U[Web workspace] --> C[Chat route]
  C --> A[Genie interpreter and controller]
  A --> I[In-memory MCP client]
  X[External AI assistant] -->|Bearer token| H[Streamable HTTP /mcp]
  I --> M[Shared MCP tool server]
  H --> M
  M --> S[Commerce services]
  R[REST routes] --> S
  S --> D[(SQLite / Turso)]
  S --> T[Order status clock]
```

## Boundaries

The MCP server and web agent register the same tool definitions in `lib/tools.ts`. External clients use the authenticated HTTP transport. Genie uses the SDK's linked in-memory transport, so tool validation and business logic are shared. The agent interprets a request, selects safe candidates, edits the cart, previews it and waits for an explicit yes. A model can interpret preferences, but it cannot place an order on its own.

Restaurant descriptions are stored as catalogue data and omitted from tool results and model input. Search returns structured fields. The commerce layer rechecks diet, allergens, city and availability when adding and checking out. Unknown allergen lists fail closed. A request-specific restriction is also checked by Genie before preview and confirmation. Dietary restrictions can become stricter during a conversation.

## Data model

| Table | Key fields |
| --- | --- |
| users | ID, email, password hash, city, address, coordinates, diet, allergens, budget |
| sessions | SHA-256 token hash, user ID, expiry |
| restaurants | Dataset ID, JSON record |
| dishes | Dataset ID, restaurant ID, JSON record |
| cart_items | User ID and dish ID composite key, quantity |
| confirmations | Hashed random ID, user ID, cart/profile fingerprint, expiry, used flag |
| orders | Order ID, user ID, item snapshot, total, address, creation time, cancellation flag |

Passwords are hashed with bcrypt. Sessions and confirmation IDs use cryptographically random values. The database stores their hashes. Cookies are HTTP-only and SameSite Lax. The public evaluation endpoint creates a new user for each token. It cannot access an existing account.

## Checkout and simulation

Preview validates the current cart and creates a five-minute confirmation bound to the user, items, prices and profile. Placement runs in a write transaction, revalidates the cart and consumes the confirmation. Replays, expired IDs and changed carts fail. A cart contains items from one restaurant. High-value previews require a separate acknowledgement.

Order state is derived from elapsed time since placement. Every 15 seconds it advances through PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation is allowed through PREPARING. This approach works across serverless instances without a background worker. An authenticated SSE endpoint pushes changes into chat. The order view polls every five seconds.

ETA combines dish preparation time, Haversine distance at 20 km/h and a three-minute handoff. Coordinates default to the city centre. A user may supply delivery coordinates in Profile. These are estimates for the challenge simulation.

## Trade-offs

SQLite locally and Turso in production share SQL and transaction behavior. The catalogue seeds idempotently on first use. The current search scans the small 3,000-dish dataset in memory, which keeps filtering easy to inspect. A larger catalogue should use indexed SQL filters and pagination.

The model extracts a bounded set of preferences. Vercel uses OIDC with AI Gateway. Other environments can use an OpenAI-compatible API key. A deterministic fallback keeps the flow available when no key is configured or the provider times out. Model calls are capped at 200 per day globally and 30 per user per hour using database counters. The interpreter asks for clarification when it cannot identify a request. The offline evaluation measures the fallback. A production service should add account verification, broader abuse controls, audit retention controls and a dedicated geocoding service.
