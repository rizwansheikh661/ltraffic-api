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
const password = 'SubmissionUploadTest123!';
const adminUsername = `submission_upload_admin_${suffix}`;
const incidentUsername = `submission_upload_incident_${suffix}`;
let adminId;
let incidentUserId;
let incidentId;
let incidentDocumentId;
let vehicleId;
let vehicleDocumentId;
const storedFiles = [];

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

async function acknowledgeAllPendingBulletins(token) {
  const pending = await request(app)
    .get('/api/v1/employee/bulletins/pending')
    .set('Authorization', `Bearer ${token}`);
  expect(pending.status).toBe(200);
  await Promise.all(pending.body.data.map((bulletin) => request(app)
    .post(`/api/v1/employee/bulletins/${bulletin.id}/acknowledge`)
    .set('Authorization', `Bearer ${token}`)));
}

describe('Incident and vehicle-check uploads', () => {
  let adminToken;
  let incidentToken;

  beforeAll(async () => {
    await levelsCache.load();
    adminId = await createUser(adminUsername, 'a:1:{i:0;s:1:"1";}');
    incidentUserId = await createUser(incidentUsername, 'a:1:{i:0;s:1:"3";}');
    adminToken = await login(adminUsername);
    incidentToken = await login(incidentUsername);
  });

  afterAll(async () => {
    if (incidentDocumentId) await db.pool.query('DELETE FROM upload_hs WHERE id = :id', { id: incidentDocumentId });
    if (vehicleDocumentId) await db.pool.query('DELETE FROM upload_vehicle WHERE id = :id', { id: vehicleDocumentId });
    if (incidentId) await db.pool.query('DELETE FROM healthsafety WHERE id = :id', { id: incidentId });
    if (vehicleId) await db.pool.query('DELETE FROM vehicle WHERE id = :id', { id: vehicleId });
    await db.pool.query('DELETE FROM lt_refresh_tokens WHERE user_id IN (:adminId, :incidentUserId)', { adminId, incidentUserId });
    await db.pool.query('DELETE FROM lt_user_credentials WHERE user_id IN (:adminId, :incidentUserId)', { adminId, incidentUserId });
    await db.pool.query('DELETE FROM login_timestamps WHERE user_id IN (:adminId, :incidentUserId)', { adminId, incidentUserId });
    await db.pool.query('DELETE FROM login_users WHERE user_id IN (:adminId, :incidentUserId)', { adminId, incidentUserId });
    await Promise.all(storedFiles.map((stored) => fs.rm(stored, { force: true })));
    await db.shutdown();
  });

  test('incident submission accepts a PHP-supported DOCX attachment', async () => {
    await acknowledgeAllPendingBulletins(incidentToken);
    const response = await request(app)
      .post('/api/v1/employee/incidents')
      .set('Authorization', `Bearer ${incidentToken}`)
      .field('type', 'Incident')
      .field('location', 'Test site')
      .field('report', 'Test incident with supporting document')
      .attach('image', Buffer.from('fake-docx'), {
        filename: 'incident-evidence.docx',
        contentType: 'application/octet-stream',
      });

    expect(response.status).toBe(201);
    incidentId = response.body.data.id;
    expect(response.body.data.image).toMatch(/admin\/hsupload\/.*_incident-evidence\.docx$/);
    expect(response.body.data.image_urls).toHaveLength(1);
    const stored = path.resolve(process.cwd(), env.UPLOADS_ROOT, response.body.data.image);
    storedFiles.push(stored);
    await expect(fs.access(stored)).resolves.toBeUndefined();
    expect((await request(app).get(new URL(response.body.data.image_urls[0]).pathname)).status).toBe(200);
  });

  test('admin incident create accepts the PHP-compatible multipart form and image upload', async () => {
    const response = await request(app)
      .post('/api/v1/admin/incidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('operativesname', 'Admin upload incident')
      .field('arrival_datetime', '2026-08-21 12:00:00')
      .field('type', 'Customer Complaint')
      .field('location', 'Test site')
      .field('reportedby', 'Admin QA')
      .field('report', 'Admin incident document test')
      .field('involved', 'Test team')
      .field('anyoneinjured', 'Yes')
      .field('whowasinjured', 'No one')
      .field('injuryreport', 'No injury')
      .field('reportit', 'Yes')
      .field('advise', 'Yes')
      .field('laterdate', 'Yes')
      .field('companydetails', 'Test company')
      .field('witness', 'Yes')
      .field('witnessname', 'Test witness')
      .field('witnessaddress', 'Test address')
      .field('witnesscontact', '')
      .field('otherwitness', 'Other witness')
      .field('notes', '')
      .field('status', 'Open')
      .field('confirmed', '1')
      .attach('image', Buffer.from('fake-image'), {
        filename: 'admin-incident.jpg',
        contentType: 'image/jpeg',
      });
    expect(response.status).toBe(201);
    const adminIncidentId = response.body.data.id;
    expect(response.body.data).toEqual(expect.objectContaining({
      type: 'Customer Complaint',
      location: 'Test site',
      involved: 'Test team',
      injury: expect.objectContaining({ anyoneinjured: 'Yes' }),
      witnesses: expect.objectContaining({ witness: 'Yes' }),
    }));
    expect(response.body.data.image).toMatch(/admin\/hsupload\/.*_admin-incident\.jpg$/);
    storedFiles.push(path.resolve(process.cwd(), env.UPLOADS_ROOT, response.body.data.image));

    const upload = await request(app)
      .post(`/api/v1/admin/incidents/${adminIncidentId}/documents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('image', Buffer.from('%PDF-1.4 test'), {
        filename: 'investigation.pdf',
        contentType: 'application/pdf',
      });
    expect(upload.status).toBe(201);
    incidentDocumentId = upload.body.data.id;
    const [rows] = await db.pool.query('SELECT file_name FROM upload_hs WHERE id = :id', { id: incidentDocumentId });
    expect(rows[0].file_name).toMatch(/admin\/hsupload\/.*_investigation\.pdf$/);
    storedFiles.push(path.resolve(process.cwd(), env.UPLOADS_ROOT, rows[0].file_name));

    const deleted = await request(app)
      .delete(`/api/v1/admin/incidents/${adminIncidentId}/documents/${incidentDocumentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });

    const removedIncident = await request(app)
      .delete(`/api/v1/admin/incidents/${adminIncidentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removedIncident.status).toBe(200);
    expect(removedIncident.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });
    await db.pool.query('DELETE FROM healthsafety WHERE id = :id', { id: adminIncidentId });
  });

  test('vehicle-check document upload accepts the PHP image field alias and DOC format', async () => {
    const response = await request(app)
      .post('/api/v1/admin/vehicle-checks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        drivername: 'Admin vehicle upload',
        vehiclereg: `QA-${suffix}`,
        mileage: 100,
      });
    expect(response.status).toBe(201);
    vehicleId = response.body.data.id;

    const upload = await request(app)
      .post(`/api/v1/admin/vehicle-checks/${vehicleId}/documents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('image', Buffer.from('legacy-doc'), {
        filename: 'vehicle-evidence.doc',
        contentType: 'application/octet-stream',
      });
    expect(upload.status).toBe(201);
    vehicleDocumentId = upload.body.data.id;
    const [rows] = await db.pool.query('SELECT file_name FROM upload_vehicle WHERE id = :id', { id: vehicleDocumentId });
    expect(rows[0].file_name).toMatch(/vehicleupload\/.*_vehicle-evidence\.doc$/);
    storedFiles.push(path.resolve(process.cwd(), env.UPLOADS_ROOT, rows[0].file_name));

    const list = await request(app)
      .get(`/api/v1/admin/vehicle-checks/${vehicleId}/documents`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data[0].file_url).toContain('/vehicleupload/');

    const deleted = await request(app)
      .delete(`/api/v1/admin/vehicle-checks/${vehicleId}/documents/${vehicleDocumentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });

    const removedVehicle = await request(app)
      .delete(`/api/v1/admin/vehicle-checks/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removedVehicle.status).toBe(200);
    expect(removedVehicle.body).toEqual({
      success: true,
      data: { message: 'Deleted successfully' },
    });
  });
});
