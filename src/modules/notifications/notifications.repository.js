'use strict';

const { pool } = require('../../config/db');
const { LEGACY, NEW } = require('../../constants/tables');

async function preferences(conn = pool) {
  const [rows] = await conn.query(
    `SELECT event_type, notify_admin, notify_manager, updated_at
       FROM ${NEW.NOTIFICATION_PREFERENCES}
      ORDER BY event_type`,
  );
  return rows;
}

async function preference(eventType, conn = pool) {
  const [rows] = await conn.query(
    `SELECT event_type, notify_admin, notify_manager
       FROM ${NEW.NOTIFICATION_PREFERENCES}
      WHERE event_type = :eventType
      LIMIT 1`,
    { eventType },
  );
  return rows[0] || { event_type: eventType, notify_admin: 1, notify_manager: 1 };
}

async function setPreference(eventType, fields, userId, conn = pool) {
  await conn.query(
    `INSERT INTO ${NEW.NOTIFICATION_PREFERENCES}
      (event_type, notify_admin, notify_manager, updated_by)
     VALUES (:eventType, :notifyAdmin, :notifyManager, :userId)
     ON DUPLICATE KEY UPDATE
       notify_admin = VALUES(notify_admin),
       notify_manager = VALUES(notify_manager),
       updated_by = VALUES(updated_by)`,
    {
      eventType,
      notifyAdmin: fields.notify_admin,
      notifyManager: fields.notify_manager,
      userId,
    },
  );
  return preference(eventType, conn);
}

async function recipients(conn = pool) {
  const [rows] = await conn.query(
    `SELECT user_id, user_level
       FROM ${LEGACY.LOGIN_USERS}
      WHERE restricted = 0`,
  );
  return rows;
}

async function createInbox(userId, type, title, body, data, conn = pool) {
  const [result] = await conn.query(
    `INSERT INTO ${NEW.NOTIFICATIONS} (user_id, type, title, body, data_json)
     VALUES (:userId, :type, :title, :body, :data)`,
    { userId, type, title, body, data: JSON.stringify(data) },
  );
  return result.insertId;
}

async function tokens(userId, conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, token
       FROM ${NEW.DEVICE_TOKENS}
      WHERE user_id = :userId AND revoked_at IS NULL`,
    { userId },
  );
  return rows;
}

async function log(notificationId, userId, status, errorMessage = null, conn = pool) {
  await conn.query(
    `INSERT INTO ${NEW.NOTIFICATION_LOGS}
      (notification_id, user_id, status, error_message)
     VALUES (:notificationId, :userId, :status, :errorMessage)`,
    { notificationId, userId, status, errorMessage },
  );
}

async function listForUser({ userId, limit, offset, unread }, conn = pool) {
  const conditions = ['user_id = :userId'];
  const params = { userId, limit, offset };
  if (unread === true) conditions.push('read_at IS NULL');
  if (unread === false) conditions.push('read_at IS NOT NULL');
  const where = conditions.join(' AND ');

  const [rows] = await conn.query(
    `SELECT id, type, title, body, data_json, sent_at, read_at
       FROM ${NEW.NOTIFICATIONS}
      WHERE ${where}
      ORDER BY sent_at DESC, id DESC
      LIMIT :limit OFFSET :offset`,
    params,
  );
  const [countRows] = await conn.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(read_at IS NULL), 0) AS unread_count
       FROM ${NEW.NOTIFICATIONS}
      WHERE user_id = :userId`,
    { userId },
  );
  return {
    rows,
    total: Number(countRows[0]?.total || 0),
    unreadCount: Number(countRows[0]?.unread_count || 0),
  };
}

async function findForUser(id, userId, conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, type, title, body, data_json, sent_at, read_at
       FROM ${NEW.NOTIFICATIONS}
      WHERE id = :id AND user_id = :userId
      LIMIT 1`,
    { id, userId },
  );
  return rows[0] || null;
}

async function markRead(id, userId, conn = pool) {
  await conn.query(
    `UPDATE ${NEW.NOTIFICATIONS}
        SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE id = :id AND user_id = :userId`,
    { id, userId },
  );
  return findForUser(id, userId, conn);
}

async function markAllRead(userId, conn = pool) {
  const [result] = await conn.query(
    `UPDATE ${NEW.NOTIFICATIONS}
        SET read_at = CURRENT_TIMESTAMP
      WHERE user_id = :userId AND read_at IS NULL`,
    { userId },
  );
  return result.affectedRows;
}

module.exports={
  preferences,
  preference,
  setPreference,
  recipients,
  createInbox,
  tokens,
  log,
  listForUser,
  findForUser,
  markRead,
  markAllRead,
};
