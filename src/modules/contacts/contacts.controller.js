'use strict';

const asyncHandler = require('../../common/asyncHandler');
const { ok, created, noContent } = require('../../common/response');
const pagination = require('../../common/pagination');
const service = require('./contacts.service');
const { relativePath } = require('../../middlewares/upload.middleware');

const CONTACT_IMAGE_UPLOAD = 'admin/employeephoto';

const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = pagination.parse(req.query);
  const { firstname, surname, search } = req.query;
  const { data, total } = await service.getAll({ firstname, surname, search, limit, offset });
  return ok(res, data, pagination.meta({ page, limit }, total));
});

const getById = asyncHandler(async (req, res) => {
  const data = await service.getById(req.params.id);
  return ok(res, data);
});

const create = asyncHandler(async (req, res) => {
  const fields = { ...req.body };
  const image = req.files?.image?.[0]
    || req.files?.photo?.[0]
    || req.files?.photoimage?.[0]
    || req.files?.file?.[0];
  if (image) {
    fields.photo_url = relativePath(CONTACT_IMAGE_UPLOAD, image.filename).replace(/^admin\//, '');
  }
  const data = await service.create(fields);
  return created(res, data);
});

const update = asyncHandler(async (req, res) => {
  const fields = { ...req.body };
  const image = req.files?.image?.[0]
    || req.files?.photo?.[0]
    || req.files?.photoimage?.[0]
    || req.files?.file?.[0];
  if (image) {
    fields.photo_url = relativePath(CONTACT_IMAGE_UPLOAD, image.filename).replace(/^admin\//, '');
  }
  const data = await service.update(req.params.id, fields);
  return ok(res, data);
});

const remove = asyncHandler(async (req, res) => {
  await service.remove(req.params.id);
  return noContent(res);
});

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
};
