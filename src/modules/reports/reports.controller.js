'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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

const BLUE = '#091e42';
const GREY = '#707070';

function text(value) { return value == null || value === '' ? '-' : String(value); }

function addBranding(doc) {
  const logo = path.join(env.UPLOADS_ROOT, 'pdf', 'logo.jpeg');
  if (fs.existsSync(logo)) doc.image(logo, 40, 35, { width: 200 });
  doc.y = 105;
}

function section(doc, title) {
  if (doc.y > 720) doc.addPage();
  doc.moveDown(0.5).font('Helvetica-Bold').fontSize(13).fillColor(BLUE).text(title);
  doc.moveTo(40, doc.y + 3).lineTo(555, doc.y + 3).strokeColor('#d9dde5').stroke();
  doc.moveDown(0.35);
}

function field(doc, label, value) {
  if (doc.y > 750) doc.addPage();
  const y = doc.y;
  doc.font('Helvetica').fontSize(10).fillColor(GREY).text(label, 45, y, { width: 245 });
  doc.font('Helvetica').fontSize(10).fillColor(BLUE).text(text(value), 295, y, { width: 255 });
  doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).strokeColor('#edf0f4').stroke();
  doc.moveDown(0.35);
}

function supportingImages(doc, row) {
  const images = String(row.image || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!images.length) return;
  section(doc, 'Supporting Images');
  let x = 45;
  let y = doc.y;
  for (const image of images) {
    const file = path.resolve(env.UPLOADS_ROOT, image.replace(/^[/\\]+/, ''));
    if (!fs.existsSync(file)) continue;
    if (x > 380) { x = 45; y += 125; }
    if (y > 680) { doc.addPage(); y = 55; x = 45; }
    try { doc.image(file, x, y, { fit: [110, 100], align: 'center', valign: 'center' }); } catch (_) { /* ignore unsupported attachment */ }
    x += 125;
  }
  doc.y = Math.max(doc.y, y + 110);
  doc.moveDown();
  doc.font('Helvetica-Oblique').fontSize(9).fillColor(GREY).text('Private & confidential');
}

function renderVehicleCheck(doc, row) {
  addBranding(doc);
  doc.font('Helvetica-Bold').fontSize(22).fillColor(BLUE).text('Vehicle Check Report');
  section(doc, 'Driver & Vehicle Details');
  field(doc, 'Vehicle Check ID', row.id);
  field(doc, 'Drivers Name', row.drivername);
  field(doc, 'Vehicle Registration', row.vehiclereg);
  field(doc, 'Mileage', row.mileage);
  field(doc, 'Inspection Date', row.arrival_datetime);
  section(doc, 'Planning Your Trip');
  field(doc, 'Route planned?', row.routeplanned);
  field(doc, 'Road conditions check?', row.roadconditions);
  field(doc, 'Dressed for weather?', row.dressedforweather);
  field(doc, 'Emergency equipment available?', row.emergencyequip);
  section(doc, 'Circle Check');
  field(doc, 'Tyre(s) condition good?', row.tires);
  field(doc, 'Lights and signals?', row.lights);
  field(doc, 'Windshield/Windows?', row.windows);
  field(doc, 'Load secured?', row.loads);
  section(doc, 'Under the Hood');
  field(doc, 'Washer fluid?', row.washer);
  field(doc, 'Oil level?', row.oil);
  field(doc, 'Fluid levels?', row.fluid);
  field(doc, 'Belts?', row.belts);
  section(doc, 'Behind the Wheel');
  field(doc, 'Seatbelts On!?', row.seatbelt);
  field(doc, 'Horn/wipers?', row.horn);
  field(doc, 'Mirrors?', row.mirrors);
  field(doc, 'Brakes?', row.brakes);
  section(doc, 'Vehicle Load, Weight & Trailer Checks');
  field(doc, 'Tailer Coupling Secured?', row.trailercoupling);
  field(doc, 'Safety Breakaway Cable Secured?', row.safetyconnection);
  field(doc, 'Load Safe & Secured?', row.loadsecured);
  field(doc, 'Load within Weight Limit of Vehicle and/or Trailer?', row.loadweight);
  section(doc, 'Vehicle Condition Confirmation');
  field(doc, 'Vehicle Condition?', row.vehiclecondition);
  field(doc, 'Vehicle Safe to Drive?', row.safe);
  field(doc, 'Report of any defects/damage', row.report);
  field(doc, 'Notes', row.notes);
  supportingImages(doc, row);
}

function renderIncident(doc, row) {
  addBranding(doc);
  doc.font('Helvetica-Bold').fontSize(20).fillColor(BLUE)
    .text('Accident, Incident, Near Miss and Environmental Reporting');
  section(doc, 'Operative & Location Details');
  field(doc, 'Incident ID', row.id);
  field(doc, 'Operatives Name', row.operativesname);
  field(doc, 'Date/Time of Incident', row.arrival_datetime);
  field(doc, 'Type of Incident', row.type);
  field(doc, 'Location of Incident', row.location);
  field(doc, 'Reported by', row.reportedby);
  section(doc, 'Description');
  field(doc, 'What happened?', row.report);
  section(doc, 'Details of all Parties Involved');
  field(doc, 'Details of all parties involved?', row.involved);
  section(doc, 'Details of Any Injuries');
  field(doc, 'Was anyone injured?', row.anyoneinjured);
  field(doc, 'Name of Injured Party', row.whowasinjured);
  field(doc, 'Injuries (please give details)?', row.injuryreport);
  section(doc, 'Reporting of Incident');
  field(doc, 'Reported to manager?', row.reportit);
  field(doc, 'Company concerned advised?', row.advise);
  field(doc, 'Company notified at later date?', row.laterdate);
  field(doc, 'Company details', row.companydetails);
  field(doc, 'Notes', row.notes);
  supportingImages(doc, row);
}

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
    if (type === 'vcpdf') renderVehicleCheck(doc, rows[0]);
    else if (type === 'h&sformpdf') renderIncident(doc, rows[0]);
    else {
      addBranding(doc);
      doc.fontSize(18).font('Helvetica-Bold').fillColor(BLUE).text(config.title);
      for (const [key, value] of Object.entries(rows[0])) field(doc, key, value);
    }
    doc.end();
    return undefined;
  } catch (err) {
    return next(err);
  }
}

module.exports = { streamReport };
