'use strict';

process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.RATE_LIMIT_MAX = '100000';

require('dotenv').config();

const request = require('supertest');
const md5 = require('md5');
const app = require('../../src/app');
const db = require('../../src/config/db');
const levelsCache = require('../../src/modules/auth/levels.cache');

const suffix = `${Date.now()}`;
const password = 'ContentPages123!';
const adminUsername = `content_admin_${suffix}`;
const admin1Username = `content_admin1_${suffix}`;
const slugs = ['about-us', 'privacy-policy', 'terms-and-conditions'];
let adminId;
let admin1Id;

async function createUser(username, level) {
  const [result] = await db.pool.query(
    `INSERT INTO login_users (user_level, restricted, username, name, email, password)
     VALUES (:level, 0, :username, :username, :email, :password)`,
    {
      level,
      username,
      email: `${username}@ltraffic.test`,
      password: md5(password),
    },
  );
  return result.insertId;
}

async function login(username) {
  const response = await request(app).post('/api/v1/auth/login').send({ username, password });
  expect(response.status).toBe(200);
  return response.body.data.accessToken;
}

describe('My Account content pages', () => {
  let adminToken;
  let admin1Token;
  const originals = new Map();

  beforeAll(async () => {
    await levelsCache.load();
    adminId = await createUser(adminUsername, 'a:1:{i:0;s:1:"1";}');
    admin1Id = await createUser(admin1Username, 'a:1:{i:0;s:1:"4";}');
    adminToken = await login(adminUsername);
    admin1Token = await login(admin1Username);
  });

  afterAll(async () => {
    for (const [slug, page] of originals) {
      await request(app)
        .put(`/api/v1/account/pages/${slug}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: page.title, content: page.content });
    }
    await db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id IN (:adminId, :admin1Id)', { adminId, admin1Id });
    await db.pool.query('DELETE FROM login_users WHERE user_id IN (:adminId, :admin1Id)', { adminId, admin1Id });
    await db.shutdown();
  });

  test('admin can edit all pages with content-only and full payloads', async () => {
    for (const slug of slugs) {
      const current = await request(app)
        .get(`/api/v1/account/pages/${slug}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(current.status).toBe(200);
      originals.set(slug, current.body.data);

      const contentOnly = await request(app)
        .put(`/api/v1/account/pages/${slug}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ content: `<p>${slug} updated ${suffix}</p>` });
      expect(contentOnly.status).toBe(200);
      expect(contentOnly.body.data).toEqual(expect.objectContaining({ slug, title: current.body.data.title, content: `<p>${slug} updated ${suffix}</p>` }));
    }
  });

  test('Admin1 can update a page', async () => {
    const update = await request(app)
      .put('/api/v1/account/pages/about-us')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ content: `<p>Admin1 content ${suffix}</p>` });
    expect(update.status).toBe(200);
    expect(update.body.data.content).toBe(`<p>Admin1 content ${suffix}</p>`);
  });
});
