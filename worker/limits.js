/**
 * Limits shared by enforcement (worker/mcp.js) and the words people read
 * (worker/oauth-ui.js consent page), so the two can never drift.
 */

// Chart units a free account may spend per calendar month on the personal
// MCP connector. Counting from day one (the usage data shapes future
// pricing); the ceiling is deliberately high while we grow.
export const FREE_UNITS_PER_MONTH = 1000;

/** "1,000" — how the consent page writes it. */
export const FREE_UNITS_LABEL = FREE_UNITS_PER_MONTH.toLocaleString('en-US');
