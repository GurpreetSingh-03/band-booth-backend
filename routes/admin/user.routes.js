const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const { userIdParamRules, flagUserRules } = require('../../validators/user.validator');
const { flagUser, deleteUser } = require('../../controllers/admin/user.controller');

router.patch('/:id/flag', flagUserRules, validateRequest, flagUser);
router.delete('/:id', userIdParamRules, validateRequest, deleteUser);

module.exports = router;
