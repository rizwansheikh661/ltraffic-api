'use strict';

process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.RATE_LIMIT_MAX = '100000';

require('dotenv').config();

const fs = require('fs/promises');
const path = require('path');
const request = require('supertest');
const md5 = require('md5');
const app = require('../../src/app');
const env = require('../../src/config/env');
const db = require('../../src/config/db');
const levelsCache = require('../../src/modules/auth/levels.cache');
const firebase = require('../../src/config/firebase');

const suffix = `${Date.now()}`;
const password = 'BulletinUploadTest123!';
const adminUsername = `bulletin_upload_admin_${suffix}`;
const employeeUsername = `bulletin_upload_user_${suffix}`;
const bulletinRef = `UPLOAD-${suffix}`;
const employeeId = `BU${suffix}`;
const deviceToken = `bulletin-device-token-${suffix}`;
let adminId;
let employeeUserId;
let bulletinId;
let sendSpy;
const storedFiles = new Set();

async function createUser(username, level, ltrafficid = '') {
  const [result] = await db.pool.query(
    `INSERT INTO login_users (user_level, restricted, username, name, email, password, ltrafficid)
     VALUES (:level, 0, :username, :name, :email, :password, :ltrafficid)`,
    {
      level,
      username,
      name: username,
      email: `${username}@ltraffic.test`,
      password: md5(password),
      ltrafficid,
    },
  );
  return result.insertId;
}

async function tokenFor(username) {
  const response = await request(app).post('/api/v1/auth/login').send({ username, password });
  expect(response.status).toBe(200);
  return response.body.data.accessToken;
}

function uploadsPath(filename) {
  return path.resolve(process.cwd(), env.UPLOADS_ROOT, 'bulletin', filename);
}

describe('Bulletin document uploads', () => {
  let adminToken;
  let employeeToken;

  beforeAll(async () => {
    await levelsCache.load();
    adminId = await createUser(adminUsername, 'a:1:{i:0;s:1:"1";}');
    employeeUserId = await createUser(employeeUsername, 'a:1:{i:0;s:1:"3";}', employeeId);
    await db.pool.query(
      `INSERT INTO lt_device_tokens (user_id, token, platform, app_version)
       VALUES (:userId, :token, 'android', 'test')`,
      { userId: employeeUserId, token: deviceToken },
    );
    expect(firebase.isEnabled()).toBe(true);
    sendSpy = jest.spyOn(firebase, 'sendToTokens').mockResolvedValue({ successCount: 1, failureCount: 0 });
    adminToken = await tokenFor(adminUsername);
    employeeToken = await tokenFor(employeeUsername);
  });

  afterAll(async () => {
    if (bulletinId) {
      await db.pool.query(
        `DELETE FROM lt_notification_logs
         WHERE notification_id IN (
           SELECT id FROM lt_notifications
           WHERE type = 'BULLETIN_PUBLISHED'
             AND JSON_UNQUOTE(JSON_EXTRACT(data_json, '$.bulletinId')) = :id
         )`,
        { id: String(bulletinId) },
      );
      await db.pool.query(
        `DELETE FROM lt_notifications
         WHERE type = 'BULLETIN_PUBLISHED'
           AND JSON_UNQUOTE(JSON_EXTRACT(data_json, '$.bulletinId')) = :id`,
        { id: String(bulletinId) },
      );
      await db.pool.query('DELETE FROM bulletinread WHERE bulletin = :id', { id: bulletinId });
      await db.pool.query('DELETE FROM bulletinconfirm WHERE ref = :ref', { ref: bulletinRef });
      await db.pool.query('DELETE FROM bulletinnew WHERE id = :id', { id: bulletinId });
    }
    await db.pool.query('DELETE FROM lt_device_tokens WHERE token = :token', { token: deviceToken });
    if (sendSpy) sendSpy.mockRestore();
    await Promise.all([adminId, employeeUserId].filter(Boolean).map((id) => Promise.all([
      db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id = :id', { id }),
      db.pool.query('DELETE FROM login_timestamps WHERE user_id = :id', { id }),
    ])));
    await db.pool.query('DELETE FROM login_users WHERE user_id IN (:adminId, :employeeUserId)', { adminId, employeeUserId });
    await Promise.all([...storedFiles].map((filename) => fs.rm(uploadsPath(filename), { force: true })));
    await db.shutdown();
  });

  test('creates a bulletin with image and PHP-supported DOCX download', async () => {
    const response = await request(app)
      .post('/api/v1/admin/bulletins')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Upload compatibility bulletin')
      .field('ref', bulletinRef)
      .field('description', 'A bulletin with an image and a downloadable document.')
      .field('new', '1')
      .attach('image', Buffer.from('fake-png'), { filename: 'notice.jpg', contentType: 'image/jpeg' })
      .attach('download', Buffer.from('fake-docx'), { filename: 'safety-guidance.docx', contentType: 'application/octet-stream' });

    expect(response.status).toBe(201);
    bulletinId = response.body.data.id;
    const { image, download, image_url: imageUrl, download_url: downloadUrl } = response.body.data;
    storedFiles.add(image);
    storedFiles.add(download);

    expect(image).toMatch(/_notice\.jpg$/);
    expect(download).toMatch(/_safety-guidance\.docx$/);
    expect(imageUrl).toContain(`/bulletin/${encodeURIComponent(image)}`);
    expect(downloadUrl).toContain(`/bulletin/${encodeURIComponent(download)}`);
    await expect(fs.access(uploadsPath(image))).resolves.toBeUndefined();
    await expect(fs.access(uploadsPath(download))).resolves.toBeUndefined();
    expect((await request(app).get(new URL(imageUrl).pathname)).status).toBe(200);
    expect((await request(app).get(new URL(downloadUrl).pathname)).status).toBe(200);

    expect(sendSpy).toHaveBeenCalledWith(
      expect.arrayContaining([deviceToken]),
      expect.objectContaining({
        notification: expect.objectContaining({ title: 'Upload compatibility bulletin' }),
        data: expect.objectContaining({ bulletinId: String(bulletinId), action: 'open_bulletin' }),
      }),
    );
    const [inboxRows] = await db.pool.query(
      `SELECT type, title, data_json FROM lt_notifications
       WHERE user_id = :userId AND type = 'BULLETIN_PUBLISHED'
         AND JSON_UNQUOTE(JSON_EXTRACT(data_json, '$.bulletinId')) = :id`,
      { userId: employeeUserId, id: String(bulletinId) },
    );
    expect(inboxRows).toEqual([expect.objectContaining({ type: 'BULLETIN_PUBLISHED', title: 'Upload compatibility bulletin' })]);
  });

  test('employee can see the uploaded document and acknowledge the bulletin', async () => {
    const detail = await request(app)
      .get(`/api/v1/employee/bulletins/${bulletinId}`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toEqual(expect.objectContaining({
      id: bulletinId,
      download_url: expect.stringContaining('/bulletin/'),
      is_read: false,
    }));

    const pending = await request(app)
      .get('/api/v1/employee/bulletins/pending')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(pending.status).toBe(200);
    expect(pending.body.data.some((item) => item.id === bulletinId)).toBe(true);

    const acknowledge = await request(app)
      .post(`/api/v1/employee/bulletins/${bulletinId}/acknowledge`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(acknowledge.status).toBe(200);
    expect(acknowledge.body.data).toEqual({ acknowledged: true });
  });

  test('replaces the download with a PDF during bulletin edit', async () => {
    const response = await request(app)
      .put(`/api/v1/admin/bulletins/${bulletinId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Upload compatibility bulletin revised')
      .attach('download', Buffer.from('%PDF-1.4 test'), { filename: 'safety-guidance.pdf', contentType: 'application/pdf' });

    expect(response.status).toBe(200);
    const { data } = response.body;
    const { download } = data;
    storedFiles.add(download);
    expect(download).toMatch(/_safety-guidance\.pdf$/);
    expect(data.title).toBe('Upload compatibility bulletin revised');
    await expect(fs.access(uploadsPath(download))).resolves.toBeUndefined();
    expect((await request(app).get(new URL(data.download_url).pathname)).status).toBe(200);
  });

  test('rejects a file extension outside the PHP-supported allow-list', async () => {
    const response = await request(app)
      .post('/api/v1/admin/bulletins')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Invalid upload')
      .field('ref', `INVALID-${suffix}`)
      .field('description', 'This must not be stored.')
      .attach('download', Buffer.from('not allowed'), { filename: 'unsafe.exe', contentType: 'application/octet-stream' });

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UPLOAD_INVALID_MIME');
  });
});
