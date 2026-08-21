'use strict';

process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.RATE_LIMIT_MAX = '100000';

require('dotenv').config();

const request = require('supertest');
const md5 = require('md5');
const app = require('../../src/app');
const db = require('../../src/config/db');
const firebase = require('../../src/config/firebase');
const levelsCache = require('../../src/modules/auth/levels.cache');

const suffix = `${Date.now()}`;
const password = 'PushTestAdmin123!';
const adminUsername = `push_test_admin_${suffix}`;
const employeeUsername = `push_test_employee_${suffix}`;
const adminTokenValue = `push-test-device-token-${suffix}`;
let adminId;
let employeeId;
let sendSpy;

async function createUser(username, level) {
  const [result] = await db.pool.query(
    `INSERT INTO login_users (user_level, restricted, username, name, email, password)
     VALUES (:level, 0, :username, :name, :email, :password)`,
    {
      level,
      username,
      name: username,
      email: `${username}@ltraffic.test`,
      password: md5(password),
    },
  );
  return result.insertId;
}

async function login(username) {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password });
  expect(response.status).toBe(200);
  return response.body.data.accessToken;
}

describe('Admin push notification test endpoint', () => {
  let adminAccessToken;
  let employeeAccessToken;

  beforeAll(async () => {
    await levelsCache.load();
    adminId = await createUser(adminUsername, 'a:1:{i:0;s:1:"1";}');
    employeeId = await createUser(employeeUsername, 'a:1:{i:0;s:1:"3";}');
    adminAccessToken = await login(adminUsername);
    employeeAccessToken = await login(employeeUsername);
    expect(firebase.isEnabled()).toBe(true);
    sendSpy = jest.spyOn(firebase, 'sendToTokens').mockResolvedValue({ successCount: 1, failureCount: 0 });
  });

  afterAll(async () => {
    if (sendSpy) sendSpy.mockRestore();
    await db.pool.query('DELETE FROM lt_notification_logs WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.pool.query('DELETE FROM lt_notifications WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.pool.query('DELETE FROM lt_device_tokens WHERE token = :token', { token: adminTokenValue });
    await db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.pool.query('DELETE FROM lt_user_credentials WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.pool.query('DELETE FROM login_timestamps WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.pool.query('DELETE FROM login_users WHERE user_id IN (:adminId, :employeeId)', { adminId, employeeId });
    await db.shutdown();
  });

  test('requires an Admin token and an active device registration', async () => {
    const employeeResponse = await request(app)
      .post('/api/v1/admin/notifications/test-push')
      .set('Authorization', `Bearer ${employeeAccessToken}`)
      .send({});
    expect(employeeResponse.status).toBe(403);

    const noDeviceResponse = await request(app)
      .post('/api/v1/admin/notifications/test-push')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({});
    expect(noDeviceResponse.status).toBe(404);
  });

  test('sends a test push to the authenticated Admin device token', async () => {
    await db.pool.query(
      `INSERT INTO lt_device_tokens (user_id, token, platform, app_version)
       VALUES (:userId, :token, 'android', 'test')`,
      { userId: adminId, token: adminTokenValue },
    );

    const response = await request(app)
      .post('/api/v1/admin/notifications/test-push')
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({ title: 'Mobile push check', body: 'It works', data: { source: 'qa', attempt: 1 } });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      status: 'sent',
      fcmEnabled: true,
      tokenCount: 1,
      successCount: 1,
      failureCount: 0,
    });
    expect(sendSpy).toHaveBeenCalledWith([adminTokenValue], {
      notification: { title: 'Mobile push check', body: 'It works' },
      data: { source: 'qa', attempt: '1', action: 'test_push' },
    });
  });

  test('lists per-user notifications and supports read, unread, and mark-all-read', async () => {
    const [adminNotification] = await db.pool.query(
      `INSERT INTO lt_notifications (user_id, type, title, body, data_json)
       VALUES (:userId, 'BULLETIN_PUBLISHED', 'Admin bulletin', 'Please read this', :data)`,
      { userId: adminId, data: JSON.stringify({ bulletinId: 321, action: 'open_bulletin' }) },
    );
    await db.pool.query(
      `INSERT INTO lt_notifications (user_id, type, title, body)
       VALUES (:userId, 'INCIDENT_REPORTED', 'Employee incident', 'New incident')`,
      { userId: employeeId },
    );

    const list = await request(app)
      .get('/api/v1/notifications?page=1&limit=10')
      .set('Authorization', `Bearer ${adminAccessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.meta).toEqual(expect.objectContaining({ page: 1, limit: 10, total: 1, unread_count: 1 }));
    expect(list.body.data).toEqual([
      expect.objectContaining({
        id: adminNotification.insertId,
        type: 'BULLETIN_PUBLISHED',
        is_read: false,
        read_at: null,
        data: { bulletinId: 321, action: 'open_bulletin' },
      }),
    ]);

    const foreignRead = await request(app)
      .patch(`/api/v1/notifications/${adminNotification.insertId}/read`)
      .set('Authorization', `Bearer ${employeeAccessToken}`);
    expect(foreignRead.status).toBe(404);

    const read = await request(app)
      .patch(`/api/v1/notifications/${adminNotification.insertId}/read`)
      .set('Authorization', `Bearer ${adminAccessToken}`);
    expect(read.status).toBe(200);
    expect(read.body.data).toEqual(expect.objectContaining({ id: adminNotification.insertId, is_read: true }));
    expect(read.body.data.read_at).toBeTruthy();

    const unreadOnly = await request(app)
      .get('/api/v1/notifications?unread=true')
      .set('Authorization', `Bearer ${adminAccessToken}`);
    expect(unreadOnly.status).toBe(200);
    expect(unreadOnly.body.data).toEqual([]);
    expect(unreadOnly.body.meta.unread_count).toBe(0);

    await db.pool.query(
      `INSERT INTO lt_notifications (user_id, type, title, body)
       VALUES (:userId, 'TIMESHEET_SUBMITTED', 'New timesheet', 'A timesheet needs review')`,
      { userId: adminId },
    );
    const readAll = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${adminAccessToken}`);
    expect(readAll.status).toBe(200);
    expect(readAll.body.data).toEqual({ updated: 1 });
  });
});
