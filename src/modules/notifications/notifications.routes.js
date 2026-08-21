'use strict';

const { Router } = require('express');
const { authenticate } = require('../../middlewares/auth.middleware');
const { validate } = require('../../middlewares/validate.middleware');
const controller = require('./notifications.controller');
const {
  NotificationListQuerySchema,
  NotificationIdParamSchema,
} = require('./notifications.validators');

const router = Router();

/**
 * @openapi
 * /notifications:
 *   get:
 *     tags: [Notifications]
 *     summary: List the authenticated user's notification inbox
 *     description: |
 *       Returns only notifications belonging to the authenticated user,
 *       newest first. Every item includes `is_read` and `read_at`. The
 *       pagination metadata also includes the user's total unread count.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: unread
 *         description: Return only unread (`true`) or only read (`false`) notifications.
 *         schema: { type: boolean }
 *     responses:
 *       200:
 *         description: Notification inbox with read state.
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - id: 12
 *                   type: BULLETIN_PUBLISHED
 *                   title: New bulletin
 *                   body: Please review the latest bulletin.
 *                   data: { bulletinId: 32, action: open_bulletin }
 *                   sent_at: '2026-08-22T10:00:00.000Z'
 *                   read_at: null
 *                   is_read: false
 *               meta: { page: 1, limit: 20, total: 1, unread_count: 1 }
 *       401:
 *         $ref: '#/components/responses/Unauthorized401'
 */
router.get(
  '/',
  authenticate,
  validate({ query: NotificationListQuerySchema }),
  controller.listInbox,
);

/**
 * @openapi
 * /notifications/read-all:
 *   patch:
 *     tags: [Notifications]
 *     summary: Mark all notifications as read
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Number of notifications marked as read.
 *         content:
 *           application/json:
 *             example: { success: true, data: { updated: 3 } }
 *       401:
 *         $ref: '#/components/responses/Unauthorized401'
 */
router.patch('/read-all', authenticate, controller.markAllRead);

/**
 * @openapi
 * /notifications/{id}/read:
 *   patch:
 *     tags: [Notifications]
 *     summary: Mark one owned notification as read
 *     description: Idempotent. A notification owned by another user is not exposed.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer, minimum: 1 }
 *     responses:
 *       200:
 *         description: Updated notification with read state.
 *       401:
 *         $ref: '#/components/responses/Unauthorized401'
 *       404:
 *         $ref: '#/components/responses/NotFound404'
 */
router.patch(
  '/:id/read',
  authenticate,
  validate({ params: NotificationIdParamSchema }),
  controller.markRead,
);

module.exports = router;
