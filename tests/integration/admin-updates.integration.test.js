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
const adminUsername = `admin_updates_${suffix}`;
const adminEmail = `${adminUsername}@ltraffic.test`;
const adminPassword = 'AdminUpdates123!';
const userUsername = `managed_user_${suffix}`;
const userEmail = `${userUsername}@ltraffic.test`;
const bulletinRef = `UPD-${suffix}`;
const policyReference = `UPD-POL-${suffix}`;
let adminId;
let managedUserId;
let bulletinId;
let policyId;
let methodStatementId;
let incidentId;

async function createLegacyUser(username, level, email, password = adminPassword) {
  const [result] = await db.pool.query(
    `INSERT INTO login_users (user_level, restricted, username, name, email, password)
     VALUES (:level, 0, :username, :name, :email, :password)`,
    {
      level,
      username,
      name: username,
      email,
      password: md5(password),
    },
  );
  return result.insertId;
}

async function login(email, password) {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.data.accessToken;
}

describe('Admin edit/update flows', () => {
  let adminToken;

  beforeAll(async () => {
    await levelsCache.load();
    adminId = await createLegacyUser(adminUsername, 'a:1:{i:0;s:1:"1";}', adminEmail);
    adminToken = await login(adminEmail, adminPassword);
  });

  afterAll(async () => {
    await db.pool.query(
      `DELETE FROM lt_notification_logs
       WHERE notification_id IN (
         SELECT id FROM lt_notifications
         WHERE type = 'BULLETIN_PUBLISHED'
           AND JSON_UNQUOTE(JSON_EXTRACT(data_json, '$.bulletinId')) = :id
       )`,
      { id: String(bulletinId || 0) },
    );
    await db.pool.query(
      `DELETE FROM lt_notifications
       WHERE type = 'BULLETIN_PUBLISHED'
         AND JSON_UNQUOTE(JSON_EXTRACT(data_json, '$.bulletinId')) = :id`,
      { id: String(bulletinId || 0) },
    );
    await db.pool.query('DELETE FROM bulletinread WHERE bulletin = :id', { id: bulletinId || 0 });
    await db.pool.query('DELETE FROM bulletinnew WHERE id = :id OR ref = :ref', { id: bulletinId || 0, ref: bulletinRef });
    await db.pool.query('DELETE FROM policies WHERE id = :id', { id: policyId || 0 });
    await db.pool.query('DELETE FROM methodstatements WHERE id = :id', { id: methodStatementId || 0 });
    await db.pool.query('DELETE FROM healthsafety WHERE id = :id', { id: incidentId || 0 });
    await db.pool.query('DELETE FROM lt_user_credentials WHERE user_id IN (:adminId, :managedUserId)', { adminId: adminId || 0, managedUserId: managedUserId || 0 });
    await db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id IN (:adminId, :managedUserId)', { adminId: adminId || 0, managedUserId: managedUserId || 0 });
    await db.pool.query('DELETE FROM login_users WHERE user_id IN (:adminId, :managedUserId)', { adminId: adminId || 0, managedUserId: managedUserId || 0 });
    await db.shutdown();
  });

  test('admin can create and update a user, including password and restriction', async () => {
    const create = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        level_id: 3,
        username: userUsername,
        name: 'Managed User',
        email: userEmail,
        password: 'ManagedUser123!',
      });
    expect(create.status).toBe(201);
    managedUserId = create.body.data.id;

    const update = await request(app)
      .put(`/api/v1/admin/users/${managedUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Managed User Updated', restricted: 1, password: 'ManagedUser456!' });
    expect(update.status).toBe(200);
    expect(update.body.data).toEqual(expect.objectContaining({ name: 'Managed User Updated', restricted: 1 }));

    const nullableProfileUpdate = await request(app)
      .put(`/api/v1/admin/users/${managedUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ teamup: null, vehiclereg: null, ltrafficid: null, team: null, name1: null, onboarding: null, email: null });
    expect(nullableProfileUpdate.status).toBe(200);
    expect(nullableProfileUpdate.body.data).toEqual(expect.objectContaining({ email: null, teamup: null, vehiclereg: null, ltrafficid: null, team: null, name1: null, onboarding: null }));

    const restrictedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: userUsername, password: 'ManagedUser456!' });
    expect(restrictedLogin.status).toBe(403);

    const duplicate = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ level_id: 3, username: `other_${suffix}`, name: 'Other', email: adminEmail, password: 'OtherUser123!' });
    expect(duplicate.status).toBe(409);
  });

  test('admin can update an incident and close it with investigation notes', async () => {
    const create = await request(app)
      .post('/api/v1/admin/incidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        operativesname: 'Managed User',
        arrival_datetime: '2026-08-21 10:00:00',
        type: 'Incident',
        location: 'Update test site',
        reportedby: 'Admin Updates',
        report: 'Initial report',
        notes: '',
      });
    expect(create.status).toBe(201);
    incidentId = create.body.data.id;

    const update = await request(app)
      .put(`/api/v1/admin/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ location: 'Updated site', status: 'Closed', notes: 'Investigation complete.' });
    expect(update.status).toBe(200);
    expect(update.body.data).toEqual(expect.objectContaining({ location: 'Updated site', status: 'Closed', notes: 'Investigation complete.' }));

    const statusUpdate = await request(app)
      .post(`/api/v1/admin/incidents/${incidentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Open' });
    expect(statusUpdate.status).toBe(200);
    expect(statusUpdate.body.data.status).toBe('Open');

    const detail = await request(app)
      .get(`/api/v1/admin/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const roundTrip = await request(app)
      .put(`/api/v1/admin/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...detail.body.data, location: 'Round-trip site' });
    expect(roundTrip.status).toBe(200);
    expect(roundTrip.body.data.location).toBe('Round-trip site');
  });

  test('admin can update a bulletin using JSON or multipart fields', async () => {
    const create = await request(app)
      .post('/api/v1/admin/bulletins')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Update bulletin')
      .field('ref', bulletinRef)
      .field('description', 'Before edit')
      .field('new', '1');
    expect(create.status).toBe(201);
    bulletinId = create.body.data.id;

    const update = await request(app)
      .put(`/api/v1/admin/bulletins/${bulletinId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Updated bulletin', description: 'After edit', active: false });
    expect(update.status).toBe(200);
    expect(update.body.data).toEqual(expect.objectContaining({ title: 'Updated bulletin', description: 'After edit', active: false, status: 'Inactive' }));

    const remove = await request(app)
      .delete(`/api/v1/admin/bulletins/${bulletinId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(remove.status).toBe(200);
    expect(remove.body).toEqual({
      success: true,
      data: { message: 'Bulletin deleted successfully' },
    });
    const deleted = await request(app)
      .get(`/api/v1/admin/bulletins/${bulletinId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(404);
  });

  test('admin can create and update a document with renamed API fields', async () => {
    const create = await request(app)
      .post('/api/v1/admin/documents/policies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reference: policyReference, title: 'Policy before edit', version: '1.0' });
    expect(create.status).toBe(201);
    policyId = create.body.data.id;

    const update = await request(app)
      .put(`/api/v1/admin/documents/policies/${policyId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reference: policyReference, title: 'Policy after edit', version: '2.0' });
    expect(update.status).toBe(200);
    expect(update.body.data).toEqual(expect.objectContaining({ reference: policyReference, title: 'Policy after edit', version: '2.0' }));

    const deleteResponse = await request(app)
      .delete(`/api/v1/admin/documents/policies/${policyId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteResponse.status).toBe(200);
    expect(deleteResponse.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });
    policyId = null;

    const legacyCreate = await request(app)
      .post('/api/v1/admin/documents/method-statements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ms1: `UPD-MS-${suffix}`, ms2: 'Legacy title', ms3: '1.0' });
    expect(legacyCreate.status).toBe(201);
    methodStatementId = legacyCreate.body.data.id;
    expect(legacyCreate.body.data).toEqual(expect.objectContaining({ reference: `UPD-MS-${suffix}`, title: 'Legacy title', version: '1.0' }));
  });

  test('admin update validation rejects an invalid incident status and missing close notes', async () => {
    const create = await request(app)
      .post('/api/v1/admin/incidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ operativesname: 'Managed User', arrival_datetime: '2026-08-21 11:00:00', type: 'Incident', location: 'Validation site', reportedby: 'Admin Updates', report: 'Validation test', notes: '' });
    expect(create.status).toBe(201);
    const { id } = create.body.data;
    incidentId = id;

    const invalidStatus = await request(app)
      .put(`/api/v1/admin/incidents/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Resolved' });
    expect(invalidStatus.status).toBe(422);

    const missingNotes = await request(app)
      .post(`/api/v1/admin/incidents/${id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'Closed' });
    expect(missingNotes.status).toBe(422);
  });
});
