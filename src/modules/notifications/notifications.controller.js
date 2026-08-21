'use strict';

const asyncHandler = require('../../common/asyncHandler');
const { ok } = require('../../common/response');
const service = require('./notifications.service');

const list = asyncHandler(async (_req, res) => ok(res, await service.listPreferences()));
const update = asyncHandler(async (req, res) => ok(res, await service.updatePreference(req.params.eventType, req.body, req.user.id)));
const testPush = asyncHandler(async (req, res) => ok(res, await service.sendPushTest(req.user.id, req.body)));

module.exports = { list, update, testPush };
