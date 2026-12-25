# Evaluation

Run `npm run eval` to generate the current report. The script creates a fresh user for each supplied intent, runs Genie through the MCP SDK, then checks the cart and trace against the supplied expectations. It records constraint violations, average tool calls and latency. The model is disabled for this reproducible run, so model cost is zero.

The checks allow a safe refusal when no matching food exists. Confirmation-before-order checks verify that no order was placed and that a preview or safe refusal was returned. These checks do not measure the quality of every natural-language response. Hidden tests may cover additional cases.

Local run on 25 December 2026

| Metric | Result |
| --- | --- |
| Intents | 40 |
| Task success | 100% |
| Constraint violations | 0 |
| Average tool calls | 3.425 |
| Average latency | 202 ms |
| Model cost | $0, offline model disabled |

Latency depends on the machine and database. The earlier run scored 97.5% because a bulk request for an unavailable dish returned a generic refusal. The response now asks for a different dish and a spending limit for large quantities.
