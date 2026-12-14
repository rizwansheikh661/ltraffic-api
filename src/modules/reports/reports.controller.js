'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const puppeteer = require('puppeteer');
const { pool } = require('../../config/db');
const { LEGACY } = require('../../constants/tables');
const env = require('../../config/env');
const logger = require('../../config/logger');

const REPORTS = Object.freeze({
  'h&sformpdf': { table: LEGACY.HEALTHSAFETY, title: 'Health & Safety Incident Report' },
  vcpdf: { table: LEGACY.VEHICLE, title: 'Vehicle Check Report' },
  timesheetspdf: { table: LEGACY.TIMESHEET, title: 'Timesheet Report' },
  onboardingpdf: { table: LEGACY.HR, title: 'Employee / Onboarding Report' },
  insppdf: { table: LEGACY.INSP, title: 'Site Inspection Report' },
  vicpdf: { table: LEGACY.VIC, title: 'Vehicle Inspection Report' },
  vrpdf: { table: LEGACY.VR, title: 'Vehicle Register Report' },
  echeckpdf: { table: LEGACY.EQUIPMENT_CHECK, title: 'Equipment Check Report' },
  ctpdf: { table: LEGACY.CLEGGTESTING, title: 'Clegg Test Report' },
});

const BLUE = '#091e42';
const GREY = '#707070';

function text(value) { return value == null ? '' : String(value); }

function timesheetDayName(value, index) {
  const raw = text(value).trim();
  const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  if (/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(raw)) {
    return raw.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i)[1];
  }
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date);
  }
  return weekdayNames[index] || `Day ${index + 1}`;
}

function escapeHtml(value) {
  return text(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function imageData(file) {
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${fs.readFileSync(file).toString('base64')}`;
}

function htmlField(label, val) { return `<div class="field"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(val)}</span></div>`; }
function htmlSection(title, fields) { return `<section><h2>${escapeHtml(title)}</h2>${fields.map(([l, v]) => htmlField(l, v)).join('')}</section>`; }

function htmlImages(row) {
  const list = String(row.image || '').split(',').map((x) => x.trim()).filter(Boolean)
    .map((x) => imageData(path.resolve(env.UPLOADS_ROOT, x.replace(/^[/\\]+/, '')))).filter(Boolean);
  return list.length ? `<section class="supporting"><h2>Supporting Images</h2><div class="images">${list.map((src) => `<img src="${src}">`).join('')}</div></section>` : '';
}

function htmlReport(type, row) {
  const logo = imageData(path.join(env.UPLOADS_ROOT, 'pdf', 'logo.jpeg'));
  let fieldMap = type === 'vcpdf' ? [
    htmlSection('Driver & Vehicle Details', [['Vehicle Check ID', row.id], ['Drivers Name', row.drivername], ['Vehicle Registration', row.vehiclereg], ['Mileage', row.mileage], ['Inspection Date', row.arrival_datetime]]),
    htmlSection('Planning Your Trip', [['Route planned?', row.routeplanned], ['Road conditions check?', row.roadconditions], ['Dressed for weather?', row.dressedforweather], ['Emergency equipment available?', row.emergencyequip]]),
    htmlSection('Circle Check', [['Tyre(s) condition good?', row.tires], ['Lights and signals?', row.lights], ['Windshield/Windows?', row.windows], ['Load secured?', row.loads]]),
    htmlSection('Under the Hood', [['Washer fluid?', row.washer], ['Oil level?', row.oil], ['Fluids?', row.fluid], ['Belts?', row.belts]]),
    htmlSection('Behind the Wheel', [['Seatbelts On!?', row.seatbelt], ['Horn/wipers?', row.horn], ['Mirrors?', row.mirrors], ['Brakes?', row.brakes]]),
    htmlSection('Vehicle Load, Weight & Trailer Checks', [['Tailer Coupling Secured?', row.trailercoupling], ['Safety Breakaway Cable Secured?', row.safetyconnection], ['Load Safe & Secured?', row.loadsecured], ['Load within Weight Limit of Vehicle and/or Trailer?', row.loadweight]]),
    htmlSection('Vehicle Condition Confirmation', [['Vehicle Condition?', row.vehiclecondition], ['Vehicle Safe to Drive?', row.safe], ['Report of any defects/damage', row.report], ['Notes', row.notes]]),
  ].join('') + htmlImages(row) : type === 'h&sformpdf' ? [
    htmlSection('Operative & Location Details', [['Incident ID', row.id], ['Operatives Name', row.operativesname], ['Date/Time of Incident', row.arrival_datetime], ['Type of Incident', row.type], ['Location of Incident', row.location], ['Reported by', row.reportedby]]),
    htmlSection('Description: Please explain fully and clearly what happened', [['What happened (please give details)?', row.report]]),
    htmlSection('Details of all Parties Involved', [['Details of all parties involved?', row.involved]]),
    htmlSection('Details of Any Injuries', [['Was anyone injured?', row.anyoneinjured], ['Name of Injured Party', row.whowasinjured], ['Injuries (please give details)?', row.injuryreport]]),
    htmlSection('Reporting of Incident', [['Did you report it to your manager?', row.reportit], ['Did you advise any company concerned?', row.advise], ['Was the company notified at a later date?', row.laterdate], ['Company details', row.companydetails]]),
    htmlSection('Witness Details', [['Was there a witness?', row.witness], ['Witness Name', row.witnessname], ['Witness Address', row.witnessaddress], ['Witness Contact Number', row.witnesscontact], ['Other Witnesses Details', row.otherwitness]]),
  ].join('') + htmlImages(row) : Object.entries(row).map(([key, val]) => htmlField(key, val)).join('');
  if (type === 'timesheetspdf') {
    const days = Array.from({ length: 7 }, (_, i) => i + 1).map((day) => htmlSection(timesheetDayName(row[`date${day}`], day - 1), [
      ['Date', row[`date${day}`]], ['Hours', row[`hours${day}`]], ['Location', row[`location${day}`]], ['Activity', row[`activity${day}`]], ['Contract', row[`contract${day}`]],
    ])).join('');
    fieldMap = htmlSection('Timesheet Details', [['Employee Name', row.name], ['LTraffic ID', row.ltrafficid], ['Week', row.week]])
      + days + htmlSection('Timesheet Summary', [['Comments', row.comments], ['Status', row.status]]);
  } else if (type === 'onboardingpdf') {
    fieldMap = htmlSection('Personnel Details', [
      ['Employee ID', row.employeeid], ['First Name', row.firstname], ['Middle Name', row.middlename], ['Surname', row.surname], ['Date of Birth', row.dob], ['Address', row.address], ['Signed Date', row.arrival_datetime], ['Nationality', row.nationality], ['Telephone', row.telephone], ['Email', row.email], ['CIS', row.cis], ['NI Number', row.ninumber], ['Start Date', row.startdate],
      ['Emergency Contact Name', row.contactname1], ['Emergency Contact Telephone', row.contacttelephone1], ['Relationship', row.relation1], ['Second Contact Name', row.contactname2], ['Second Contact Telephone', row.contacttelephone2], ['Second Relationship', row.relation2],
    ]) + htmlSection('Confirmation', [['Date Signed', row.date_signed], ['Notes', row.notes]]);
  } else if (type === 'vrpdf') {
    fieldMap = htmlSection('Vehicle Register Details', Object.entries(row).map(([key, val]) => [key, val]));
  }
  fieldMap = `<style>@page{margin-top:9mm!important;margin-left:9mm!important;margin-right:9mm!important}body{font-size:15px!important}header{margin-bottom:18px!important}header img{width:260px!important;height:56px!important}h1{color:#707070!important;font-size:26px!important;line-height:1.18!important;max-width:560px!important;font-weight:700!important;margin-bottom:24px!important}h2{color:#707070!important;font-size:18px!important;line-height:1.2!important;font-weight:700!important;border-bottom:0!important;margin:20px 0 9px!important}.label,.value{color:#707070!important;font-size:15px!important;font-weight:400!important}.field{border-bottom:0!important;min-height:38px!important;padding:8px 4px!important;line-height:1.45!important}.field .value{color:#707070!important}.supporting{page-break-before:auto!important}</style>${fieldMap}`;
  const title = type === 'vcpdf' ? 'Vehicle Check Report'
    : type === 'timesheetspdf' ? 'Employee Timesheet'
      : type === 'onboardingpdf' ? 'LTraffic Limited Personnel Onboarding'
        : type === 'vrpdf' ? 'Vehicle Register Report'
        : type === 'echeckpdf' ? 'Equipment Check Report'
          : type === 'ctpdf' ? 'Clegg Test Report'
        : 'Accident, Incident, Near Miss and Environmental Reporting';
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:18mm 16mm 16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#091e42;font-size:14px;margin:0}header{height:90px;margin-bottom:24px}header img{width:200px}h1{font-size:26px;line-height:1.2;margin:0 0 28px}h2{font-size:17px;margin:30px 0 12px;border-bottom:1px solid #d9dde5;padding-bottom:8px;page-break-after:avoid}section{page-break-inside:avoid;margin-bottom:12px}.field{display:grid;grid-template-columns:48% 52%;min-height:35px;border-bottom:1px solid #edf0f4;padding:8px 4px;line-height:1.5}.label{color:#707070}.value{color:#091e42;white-space:pre-wrap;overflow-wrap:anywhere}.images{display:flex;flex-wrap:wrap;gap:12px}.images img{width:145px;height:130px;object-fit:contain;border:1px solid #d9dde5;padding:3px}.supporting{page-break-before:always}footer{color:#707070;font-style:italic;margin-top:28px}</style></head><body><header>${logo ? `<img src="${logo}">` : ''}</header><h1>${title}</h1>${fieldMap}<footer>Private &amp; confidential</footer></body></html>`;
}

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

    const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || puppeteer.executablePath();
    logger.info('[reports] launching browser', { type, id, executablePath, exists: fs.existsSync(executablePath) });
    const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage();
      await page.setContent(htmlReport(type, rows[0]), { waitUntil: 'networkidle0' });
      const filename = type === 'h&sformpdf' ? `incident${id}.pdf` : `${type}-${id}.pdf`;
      await page.evaluate((name) => { document.title = name; }, filename);
      const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      // Puppeteer v24 returns a Uint8Array. Express serializes a Uint8Array
      // with res.send(), which corrupts it into JSON ({"0":37,...}). Always
      // send a real Node Buffer as a raw binary response.
      return res.end(Buffer.from(pdf));
    } finally {
      await browser.close();
    }
  } catch (err) {
    logger.error('[reports] PDF generation failed', { type: req.params.type, id: req.params.id, error: err.message, stack: err.stack });
    return next(err);
  }
}

module.exports = { streamReport };
