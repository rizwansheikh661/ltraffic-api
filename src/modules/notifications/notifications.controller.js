'use strict';

const asyncHandler = require('../../common/asyncHandler');
const { ok } = require('../../common/response');
const pagination = require('../../common/pagination');
const service = require('./notifications.service');

const listInbox = asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination.parse(req.query);
  const result = await service.list(req.user.id, {
    limit,
    offset,
    unread: req.query.unread,
  });
  return ok(res, result.data, {
    ...pagination.meta({ page, limit }, result.total),
    unread_count: result.unreadCount,
  });
});

const markRead = asyncHandler(async (req, res) => {
  const data = await service.markRead(req.params.id, req.user.id);
  return ok(res, data);
});
const markAllRead = asyncHandler(async (req, res) => {
  const data = await service.markAllRead(req.user.id);
  return ok(res, data);
});
const list = asyncHandler(async (_req, res) => ok(res, await service.listPreferences()));
const update = asyncHandler(async (req, res) => {
  const data = await service.updatePreference(req.params.eventType, req.body, req.user.id);
  return ok(res, data);
});
const testPush = asyncHandler(async (req, res) => ok(res, await service.sendPushTest(req.user.id, req.body)));

module.exports = { listInbox, markRead, markAllRead, list, update, testPush };
