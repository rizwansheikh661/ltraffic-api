'use strict';

const { z } = require('zod');

const EventParamSchema=z.object({ eventType:z.enum(['TIMESHEET_SUBMITTED','INCIDENT_REPORTED','VEHICLE_CHECK_SUBMITTED']) });
const UpdatePreferenceSchema=z.object({ notify_admin:z.coerce.boolean(), notify_manager:z.coerce.boolean() });
const PushTestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional().default('LTraffic push test'),
  body: z.string().trim().min(1).max(500).optional().default('Push notification test from LTraffic API.'),
  data: z.record(z.union([z.string(), z.number(), z.boolean()])).optional().default({}),
});
module.exports={EventParamSchema,UpdatePreferenceSchema,PushTestSchema};
