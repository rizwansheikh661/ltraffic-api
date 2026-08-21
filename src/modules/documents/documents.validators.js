'use strict';

const { z } = require('zod');

const DOC_TYPES = ['policies', 'method-statements', 'processes', 'coshh'];

const TypeParamSchema = z.object({
  type: z.enum(DOC_TYPES),
});

const TypeIdParamSchema = z.object({
  type: z.enum(DOC_TYPES),
  id: z.coerce.number().int().positive(),
});

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  search: z.string().optional(),
});

const DocumentFieldsSchema = z.object({
  reference: z.string().min(1, 'Reference is required').optional(),
  title: z.string().min(1, 'Title is required').optional(),
  version: z.string().min(1, 'Version is required').optional(),
  // Legacy PHP field aliases are accepted while clients migrate to the
  // clearer reference/title/version names.
  pol1: z.string().min(1).optional(),
  pol2: z.string().min(1).optional(),
  pol3: z.string().min(1).optional(),
  ms1: z.string().min(1).optional(),
  ms2: z.string().min(1).optional(),
  ms3: z.string().min(1).optional(),
  pro1: z.string().min(1).optional(),
  pro2: z.string().min(1).optional(),
  pro3: z.string().min(1).optional(),
  cos1: z.string().min(1).optional(),
  cos2: z.string().min(1).optional(),
  cos3: z.string().min(1).optional(),
});

function normaliseDocumentFields(fields) {
  const aliases = [
    ['reference', ['pol1', 'ms1', 'pro1', 'cos1']],
    ['title', ['pol2', 'ms2', 'pro2', 'cos2']],
    ['version', ['pol3', 'ms3', 'pro3', 'cos3']],
  ];
  const result = { ...fields };
  for (const [name, candidates] of aliases) {
    if (result[name] === undefined) {
      const alias = candidates.find((key) => result[key] !== undefined);
      if (alias) result[name] = result[alias];
    }
  }
  for (const key of Object.keys(result)) {
    if (/^(pol|ms|pro|cos)[123]$/.test(key)) delete result[key];
  }
  return result;
}

const CreateSchema = DocumentFieldsSchema
  .transform(normaliseDocumentFields)
  .superRefine((data, ctx) => {
    for (const key of ['reference', 'title', 'version']) {
      if (data[key] === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} is required` });
    }
  });

const PolicyUploadParamSchema = z.object({ id: z.coerce.number().int().positive() });

const UpdateSchema = DocumentFieldsSchema.transform(normaliseDocumentFields);

module.exports = {
  DOC_TYPES,
  TypeParamSchema,
  TypeIdParamSchema,
  ListQuerySchema,
  CreateSchema,
  UpdateSchema,
  PolicyUploadParamSchema,
};
