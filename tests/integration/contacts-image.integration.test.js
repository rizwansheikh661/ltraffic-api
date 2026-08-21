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

const suffix = `${Date.now()}`;
const username = `contact_image_admin_${suffix}`;
const password = 'ContactImage123!';
const employeeId = `CI${suffix}`;
const storedFiles = new Set();
let adminId;
let contactId;
let newerContactId;

async function login() {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password });
  expect(response.status).toBe(200);
  return response.body.data.accessToken;
}

function uploadPath(filename) {
  return path.resolve(process.cwd(), env.UPLOADS_ROOT, 'admin', 'employeephoto', filename);
}

describe('Contact directory image uploads', () => {
  let token;

  beforeAll(async () => {
    await levelsCache.load();
    const [result] = await db.pool.query(
      `INSERT INTO login_users (user_level, restricted, username, name, email, password)
       VALUES ('a:1:{i:0;s:1:"1";}', 0, :username, :username, :email, :password)`,
      { username, email: `${username}@ltraffic.test`, password: md5(password) },
    );
    adminId = result.insertId;
    token = await login();
  });

  afterAll(async () => {
    await db.pool.query('DELETE FROM hr WHERE id IN (:contactId, :newerContactId)', {
      contactId: contactId || 0,
      newerContactId: newerContactId || 0,
    });
    await db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id = :id', { id: adminId });
    await db.pool.query('DELETE FROM login_users WHERE user_id = :id', { id: adminId });
    await Promise.all([...storedFiles].map((file) => fs.rm(uploadPath(file), { force: true })));
    await db.shutdown();
  });

  test('creates, reads, updates, and deletes a contact photo', async () => {
    const create = await request(app)
      .post('/api/v1/admin/contacts')
      .set('Authorization', `Bearer ${token}`)
      .field('employeeid', employeeId)
      .field('firstname', 'Image')
      .field('surname', 'Contact')
      .field('jobtitle', 'Traffic Operative')
      .attach('image', Buffer.from('fake-jpeg'), { filename: 'contact.jpg', contentType: 'image/jpeg' });
    expect(create.status).toBe(201);
    contactId = create.body.data.id;
    const firstPhotoUrl = create.body.data.photo_url;
    expect(create.body.data.photoimage).toBe(firstPhotoUrl);
    const firstFile = decodeURIComponent(new URL(firstPhotoUrl).pathname).split('/').pop();
    storedFiles.add(firstFile);
    expect(firstPhotoUrl).toContain('/admin/employeephoto/');
    await expect(fs.access(uploadPath(firstFile))).resolves.toBeUndefined();
    expect((await request(app).get(new URL(firstPhotoUrl).pathname)).status).toBe(200);

    const update = await request(app)
      .put(`/api/v1/admin/contacts/${contactId}`)
      .set('Authorization', `Bearer ${token}`)
      .field('firstname', 'Updated')
      .attach('photoimage', Buffer.from('updated-jpeg'), { filename: 'updated.jpg', contentType: 'image/jpeg' });
    expect(update.status).toBe(200);
    const secondPhotoUrl = update.body.data.photo_url;
    const secondFile = decodeURIComponent(new URL(secondPhotoUrl).pathname).split('/').pop();
    storedFiles.add(secondFile);
    expect(update.body.data).toEqual(expect.objectContaining({
      firstname: 'Updated',
      photo_url: expect.stringContaining('/admin/employeephoto/'),
      photoimage: expect.stringContaining('/admin/employeephoto/'),
    }));
    await expect(fs.access(uploadPath(secondFile))).resolves.toBeUndefined();
    expect((await request(app).get(new URL(secondPhotoUrl).pathname)).status).toBe(200);

    const newer = await request(app)
      .post('/api/v1/admin/contacts')
      .set('Authorization', `Bearer ${token}`)
      .field('employeeid', `${employeeId}-NEW`)
      .field('firstname', 'Newest')
      .field('surname', 'Contact');
    expect(newer.status).toBe(201);
    newerContactId = newer.body.data.id;

    const list = await request(app)
      .get('/api/v1/admin/contacts?page=1&limit=2')
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.data[0].id).toBe(newerContactId);

    const remove = await request(app)
      .delete(`/api/v1/admin/contacts/${contactId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(remove.status).toBe(200);
    expect(remove.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });
    contactId = null;

    const removeNewer = await request(app)
      .delete(`/api/v1/admin/contacts/${newerContactId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removeNewer.status).toBe(200);
    expect(removeNewer.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });
    newerContactId = null;
  });
});
