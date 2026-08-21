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
});
