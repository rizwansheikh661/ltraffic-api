'use strict';

const { Router } = require('express');
const ctrl = require('./notifications.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const { validate } = require('../../middlewares/validate.middleware');
const { LEVELS } = require('../../constants/roles');
const { EventParamSchema, UpdatePreferenceSchema, PushTestSchema } = require('./notifications.validators');

const router = Router();
const admin = authorize(LEVELS.ADMIN);
/** @openapi
 * /admin/notifications/preferences:
 *   get:
 *     tags: [Admin - Notifications]
 *     summary: List submission notification settings
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Notification preferences } }
 */
router.get('/preferences', authenticate, admin, ctrl.list);
/** @openapi
 * /admin/notifications/preferences/{eventType}:
 *   put:
 *     tags: [Admin - Notifications]
 *     summary: Set Admin and Manager submission alerts on or off
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: eventType, required: true, schema: { type: string, enum: [TIMESHEET_SUBMITTED, INCIDENT_REPORTED, VEHICLE_CHECK_SUBMITTED] } }]
 *     requestBody: { required: true, content: { application/json: { schema: { type: object, required: [notify_admin, notify_manager], properties: { notify_admin: { type: boolean }, notify_manager: { type: boolean } } } } } }
 *     responses: { 200: { description: Preference updated } }
 */
router.put(
  '/preferences/:eventType',
  authenticate,
  admin,
  validate({ params: EventParamSchema, body: UpdatePreferenceSchema }),
  ctrl.update,
);

/** @openapi
 * /admin/notifications/test-push:
 *   post:
 *     tags: [Admin - Notifications]
 *     summary: Send a test push to the authenticated Admin's devices
 *     description: |
 *       Register the mobile device first with `POST /devices/register`. This
 *       endpoint sends only to active device tokens owned by the authenticated
 *       Admin, so it cannot be used to target another user's device. It does
 *       not create a bulletin or submission notification inbox item.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string, maxLength: 120, default: 'LTraffic push test' }
 *               body: { type: string, maxLength: 500, default: 'Push notification test from LTraffic API.' }
 *               data:
 *                 type: object
 *                 additionalProperties: { oneOf: [{ type: string }, { type: number }, { type: boolean }] }
 *     responses:
 *       200:
 *         description: Provider result. `status` is sent, failed, or disabled.
 *       404:
 *         description: No active device token is registered for this Admin.
 *       403:
 *         description: Admin level 1 is required.
 */
router.post(
  '/test-push',
  authenticate,
  admin,
  validate({ body: PushTestSchema }),
  ctrl.testPush,
);

module.exports = router;
