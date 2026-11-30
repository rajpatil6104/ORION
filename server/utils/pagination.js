/**
 * Shared list pagination (NEXUS).
 *
 * Query params: ?limit= (default 100, max 100) & ?skip= (default 0).
 * The list endpoints keep returning `data` as an array (so existing
 * frontend code is untouched) and add a top-level `pagination` object
 * with the totals, so callers can page through large lists.
 */
function parsePagination(req) {
  const rawLimit = Number.parseInt(req.query.limit, 10);
  const rawSkip = Number.parseInt(req.query.skip, 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 100;
  const skip = Number.isFinite(rawSkip) ? Math.max(rawSkip, 0) : 0;
  return { limit, skip };
}

function paginationMeta(total, { limit, skip }) {
  return { total, limit, skip, returned: Math.max(0, Math.min(limit, total - skip)) };
}

module.exports = { parsePagination, paginationMeta };
