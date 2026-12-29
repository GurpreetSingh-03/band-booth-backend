const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const { listContactsQueryRules } = require('../../validators/contact.validator');
const { listContacts } = require('../../controllers/admin/contact.controller');

router.get('/', listContactsQueryRules, validateRequest, listContacts);

module.exports = router;
