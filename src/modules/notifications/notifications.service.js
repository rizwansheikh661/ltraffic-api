'use strict';

const ApiError = require('../../common/apiError');
const logger = require('../../config/logger');
const firebase = require('../../config/firebase');
const { LEVELS } = require('../../constants/roles');
const { resolveLevels } = require('../auth/auth.dto');
const repo = require('./notifications.repository');

const EVENTS = ['TIMESHEET_SUBMITTED', 'INCIDENT_REPORTED', 'VEHICLE_CHECK_SUBMITTED'];
const BULLETIN_EVENT = 'BULLETIN_PUBLISHED';

function parseData(value) {
  if (value === null || value === undefined || value === '') return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch (_error) {
    return {};
  }
}

function formatNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body || null,
    data: parseData(row.data_json),
    sent_at: row.sent_at,
    read_at: row.read_at || null,
    is_read: Boolean(row.read_at),
  };
}

function audience(rows, preference) {
  return rows.filter((row) => {
    const levels = resolveLevels(row.user_level);
    const isAdmin = levels.includes(LEVELS.ADMIN);
    const isManager = !isAdmin && [LEVELS.ADMIN1, LEVELS.ADMIN2, LEVELS.ESSEX_SUPERVISOR]
      .some((level) => levels.includes(level));
    return (preference.notify_admin && isAdmin) || (preference.notify_manager && isManager);
  });
}

function stringData(data) {
  return Object.fromEntries(Object.entries(data || {}).map(([key, value]) => [key, String(value)]));
}

function deliveryStatus(result) {
  if (result.disabled) return { status: 'skipped', message: 'FCM disabled' };
  if (result.failureCount) return { status: 'failed', message: null };
  return { status: 'sent', message: null };
}

async function deliverToUser(user, eventType, title, body, data) {
  const notificationId = await repo.createInbox(user.user_id, eventType, title, body, data);
  const tokens = await repo.tokens(user.user_id);
  if (!tokens.length) {
    await repo.log(notificationId, user.user_id, 'skipped', 'No active device token');
    return;
  }

  try {
    const result = await firebase.sendToTokens(tokens.map((token) => token.token), {
      notification: { title, body },
      data: stringData(data),
    });
    const delivery = deliveryStatus(result);
    await repo.log(notificationId, user.user_id, delivery.status, delivery.message);
  } catch (error) {
    await repo.log(notificationId, user.user_id, 'failed', error.message);
  }
}

async function listPreferences() {
  return repo.preferences();
}

async function list(userId, { limit, offset, unread }) {
  const result = await repo.listForUser({ userId, limit, offset, unread });
  return {
    data: result.rows.map(formatNotification),
    total: result.total,
    unreadCount: result.unreadCount,
  };
}

async function markRead(id, userId) {
  const row = await repo.findForUser(id, userId);
  if (!row) throw ApiError.notFound('Notification not found');
  return formatNotification(await repo.markRead(id, userId));
}

async function markAllRead(userId) {
  const updated = await repo.markAllRead(userId);
  return { updated };
}

async function updatePreference(eventType, fields, userId) {
  if (!EVENTS.includes(eventType)) throw ApiError.notFound('Notification event not found');
  return repo.setPreference(eventType, fields, userId);
}

async function notifySubmission({ eventType, title, body, data }) {
  try {
    const preference = await repo.preference(eventType);
    const users = audience(await repo.recipients(), preference);
    await Promise.all(users.map((user) => deliverToUser(user, eventType, title, body, data)));
  } catch (error) {
    logger.warn('[notifications] submission alert failed', { eventType, error: error.message });
  }
}

async function notifyBulletinPublished(bulletin) {
  const title = bulletin.title || 'New LTraffic bulletin';
  const body = bulletin.description || 'A new bulletin is available. Please open Bulletins to read it.';
  const data = {
    bulletinId: bulletin.id,
    ref: bulletin.ref || '',
    action: 'open_bulletin',
  };

  try {
    const users = await repo.recipients();
    await Promise.all(users.map((user) => deliverToUser(user, BULLETIN_EVENT, title, body, data)));
  } catch (error) {
    logger.warn('[notifications] bulletin alert failed', { error: error.message });
  }
}

async function sendPushTest(userId, { title, body, data = {} }) {
  const tokens = await repo.tokens(userId);
  if (!tokens.length) throw ApiError.notFound('No active device token is registered for this admin');

  const payload = {
    notification: { title, body },
    data: stringData({ ...data, action: 'test_push' }),
  };

  let result;
  try {
    result = await firebase.sendToTokens(tokens.map((token) => token.token), payload);
  } catch (error) {
    logger.warn('[notifications] push test failed', { userId, error: error.message });
    throw ApiError.internal('Push notification could not be sent');
  }

  const successCount = Number(result?.successCount || 0);
  const failureCount = Number(result?.failureCount || 0);
  let status = 'sent';
  if (result?.disabled) status = 'disabled';
  else if (failureCount) status = 'failed';
  logger.info('[notifications] push test completed', {
    userId,
    status,
    tokenCount: tokens.length,
    successCount,
    failureCount,
  });
  return {
    status,
    fcmEnabled: firebase.isEnabled(),
    tokenCount: tokens.length,
    successCount,
    failureCount,
  };
}

module.exports = {
  EVENTS,
  BULLETIN_EVENT,
  formatNotification,
  list,
  markRead,
  markAllRead,
  listPreferences,
  updatePreference,
  notifySubmission,
  notifyBulletinPublished,
  sendPushTest,
};
