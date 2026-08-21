'use strict';

const { z } = require('zod');

const EventParamSchema=z.object({ eventType:z.enum(['TIMESHEET_SUBMITTED','INCIDENT_REPORTED','VEHICLE_CHECK_SUBMITTED']) });
const UpdatePreferenceSchema=z.object({ notify_admin:z.coerce.boolean(), notify_manager:z.coerce.boolean() });
const NotificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unread: z.preprocess((value) => {
    if (value === undefined || typeof value === 'boolean') return value;
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    return value;
  }, z.boolean().optional()),
});
const NotificationIdParamSchema = z.object({ id: z.coerce.number().int().positive() });
const PushTestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional().default('LTraffic push test'),
  body: z.string().trim().min(1).max(500).optional().default('Push notification test from LTraffic API.'),
  data: z.record(z.union([z.string(), z.number(), z.boolean()])).optional().default({}),
});
module.exports={
  EventParamSchema,
  UpdatePreferenceSchema,
  NotificationListQuerySchema,
  NotificationIdParamSchema,
  PushTestSchema,
};
