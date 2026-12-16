const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const { loginRules } = require('../../validators/auth.validator');
const { login } = require('../../controllers/admin/auth.controller');

router.post('/login', loginRules, validateRequest, login);

module.exports = router;
