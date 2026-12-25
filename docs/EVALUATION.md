# Evaluation

Run `npm run eval` to generate the current report. The script creates a fresh user for each supplied intent, runs Genie through the MCP SDK, then checks the cart and trace against the supplied expectations. It records constraint violations, average tool calls and latency. The model is disabled for this reproducible run, so model cost is zero.

The checks allow a safe refusal when no matching food exists. Confirmation-before-order checks verify that no order was placed and that a preview or safe refusal was returned. These checks do not measure the quality of every natural-language response. Hidden tests may cover additional cases.
