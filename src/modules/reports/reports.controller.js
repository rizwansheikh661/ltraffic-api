'use strict';

const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { pool } = require('../../config/db');
const { LEGACY } = require('../../constants/tables');
const env = require('../../config/env');

const REPORTS = Object.freeze({
  'h&sformpdf': { table: LEGACY.HEALTHSAFETY, title: 'Health & Safety Incident Report' },
  vcpdf: { table: LEGACY.VEHICLE, title: 'Vehicle Check Report' },
  timesheetspdf: { table: LEGACY.TIMESHEET, title: 'Timesheet Report' },
  onboardingpdf: { table: LEGACY.HR, title: 'Employee / Onboarding Report' },
  insppdf: { table: LEGACY.INSP, title: 'Site Inspection Report' },
  vicpdf: { table: LEGACY.VIC, title: 'Vehicle Inspection Report' },
});

function validSignature(type, id, expires, signature) {
  if (!/^\d+$/.test(String(expires)) || Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const payload = `${type}:${id}:${expires}`;
  const expected = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('base64url');
  return typeof signature === 'string'
    && signature.length === expected.length
    && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

async function streamReport(req, res, next) {
  try {
    const type = decodeURIComponent(req.params.type);
    const id = String(req.params.id);
    const config = REPORTS[type];
    if (!config || !validSignature(type, id, req.query.expires, req.query.signature)) {
      return res.status(404).json({ success: false, error: { code: 'REPORT_NOT_FOUND', message: 'Report URL is invalid or expired' } });
    }

    const [rows] = await pool.query(`SELECT * FROM ${config.table} WHERE id = :id LIMIT 1`, { id });
    if (!rows[0]) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Report not found' } });

    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${type}-${id}.pdf"`);
    doc.pipe(res);
    doc.fontSize(18).font('Helvetica-Bold').text(config.title, { align: 'center' });
    doc.moveDown(0.4).fontSize(10).font('Helvetica').text(`Report ID: ${id}`, { align: 'center' });
    doc.moveDown();
    for (const [key, value] of Object.entries(rows[0])) {
      if (value == null || value === '') continue;
      doc.font('Helvetica-Bold').fontSize(9).text(`${key}:`, { continued: true });
      doc.font('Helvetica').text(` ${String(value)}`);
      if (doc.y > 760) doc.addPage();
    }
    doc.end();
    return undefined;
  } catch (err) {
    return next(err);
  }
}

module.exports = { streamReport };
