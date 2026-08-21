'use strict';

const { z } = require('zod');

const RegisterSchema = z.object({
  token: z.string().trim().min(10).max(512).optional(),
  fcm_token: z.string().trim().min(10).max(512).optional(),
  fcmToken: z.string().trim().min(10).max(512).optional(),
  platform: z.enum(['ios', 'android']),
  appVersion: z.string().trim().max(32).optional(),
}).transform((v) => ({
  token: v.token || v.fcm_token || v.fcmToken || '',
  platform: v.platform,
  appVersion: v.appVersion,
})).refine((v) => v.token.length > 0, {
  message: 'token or fcm_token is required',
  path: ['token'],
});

const UnregisterSchema = z.object({
  token: z.string().trim().min(10).max(512),
});

module.exports = { RegisterSchema, UnregisterSchema };
