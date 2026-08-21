'use strict';

function ok(res, data = null, meta = undefined) {
  const body = { success: true, data };
  if (meta) body.meta = meta;
  return res.json(body);
}

function created(res, data = null) {
  return res.status(201).json({ success: true, data });
}

/**
 * Delete endpoints use the standard JSON success envelope so mobile clients
 * can reliably show a confirmation message. The legacy name is retained at
 * call sites to avoid changing every controller import at once.
 */
function noContent(res, message = 'Deleted successfully') {
  return res.status(200).json({
    success: true,
    data: { message },
  });
}

function fail(res, status, code, message, details = null, requestId = undefined) {
  return res.status(status).json({
    success: false,
    error: { code, message, details, requestId },
  });
}

module.exports = { ok, created, noContent, fail };
