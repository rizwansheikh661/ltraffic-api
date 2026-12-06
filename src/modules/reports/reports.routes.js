'use strict';

const { Router } = require('express');
const { streamReport } = require('./reports.controller');

const router = Router();
router.get('/:type/:id.pdf', streamReport);

module.exports = router;
