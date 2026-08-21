'use strict';

const { z } = require('zod');

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
  searchRef: z.string().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

function legacyActiveFlag(isNew, active, status, defaultValue) {
  if (isNew !== undefined) return isNew;
  if (active !== undefined) return active ? '1' : '0';
  if (status !== undefined) return status === 'Active' ? '1' : '0';
  return defaultValue;
}

const CreateSchema = z.object({
  title: z.string().min(1, 'Title is required').max(500),
  ref: z.string().min(1, 'Reference is required').max(255),
  description: z.string().min(1, 'Description is required'),
  new: z.union([z.literal('0'), z.literal('1')]).optional(),
  active: z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (value === '1' || value === 'true') return true;
    if (value === '0' || value === 'false') return false;
    return value;
  }, z.boolean()).optional(),
}).transform(({ active, new: isNew, ...fields }) => ({
  ...fields,
  new: legacyActiveFlag(isNew, active, undefined, '1'),
}));

const UpdateSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  ref: z.string().min(1).max(255).optional(),
  description: z.string().min(1).optional(),
  new: z.union([z.literal('0'), z.literal('1')]).optional(),
  active: z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (value === '1' || value === 'true') return true;
    if (value === '0' || value === 'false') return false;
    return value;
  }, z.boolean()).optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
}).transform(({ active, status, new: isNew, ...fields }) => {
  const flag = legacyActiveFlag(isNew, active, status, undefined);
  return flag === undefined ? fields : { ...fields, new: flag };
});

const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

module.exports = { ListQuerySchema, CreateSchema, UpdateSchema, IdParamSchema };
