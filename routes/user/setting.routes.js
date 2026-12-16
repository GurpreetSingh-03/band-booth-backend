const express = require('express');
const router = express.Router();
const { getPublicSettings } = require('../../controllers/user/setting.controller');

router.get('/', getPublicSettings);

module.exports = router;
