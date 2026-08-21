'use strict';

const { z } = require('zod');

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
});

const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const USER_LEVELS = [
  'a:1:{i:0;s:1:"1";}',
  'a:1:{i:0;s:1:"2";}',
  'a:1:{i:0;s:1:"3";}',
  'a:1:{i:0;s:1:"4";}',
  'a:1:{i:0;s:1:"5";}',
  'a:1:{i:0;s:1:"6";}',
  'a:1:{i:0;s:1:"7";}',
  'a:1:{i:0;s:1:"8";}',
  'a:1:{i:0;s:1:"9";}',
];

const TEAMS = [
  'Director',
  'Traffic Signals Installation',
  'Traffic Signals Civils',
  'Traffic Signal Maintenance',
  'Utilities Civils',
  'Office Staff',
  'Customer',
];

const optionalText = () => z.string().optional().nullable();
const optionalEmail = () => z.string().email().optional().or(z.literal('')).nullable();
// The legacy PHP form offered a fixed team dropdown, but the database column
// is free text and mobile/admin clients can submit custom team names. Keep the
// known values as documentation/suggestions while accepting those custom
// values too. An empty team still means "no team".
const optionalTeam = () => z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  },
  z.string().max(255).optional().nullable(),
);

const CreateSchema = z.object({
  user_level: z.enum(USER_LEVELS).optional(),
  level_id: z.coerce.number().int().min(1).max(9).optional(),
  restricted: z.coerce.number().int().min(0).max(1).default(0),
  username: z.string().min(1, 'Username is required'),
  name: z.string().min(1, 'Employee name is required'),
  email: optionalEmail(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  teamup: optionalText(),
  vehiclereg: optionalText(),
  ltrafficid: optionalText(),
  team: optionalTeam(),
  name1: optionalText(),
  onboarding: optionalText(),
}).superRefine((data, ctx) => {
  if (!data.user_level && !data.level_id) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['level_id'], message: 'A user level is required' });
  }
});

const UpdateSchema = z.object({
  user_level: z.enum(USER_LEVELS).optional(),
  level_id: z.coerce.number().int().min(1).max(9).optional(),
  restricted: z.coerce.number().int().min(0).max(1).optional(),
  username: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  email: optionalEmail(),
  password: z.string().min(8, 'Password must be at least 8 characters').optional(),
  teamup: optionalText(),
  vehiclereg: optionalText(),
  ltrafficid: optionalText(),
  team: optionalTeam(),
  name1: optionalText(),
  onboarding: optionalText(),
});

module.exports = {
  ListQuerySchema,
  IdParamSchema,
  CreateSchema,
  UpdateSchema,
  USER_LEVELS,
  TEAMS,
};
