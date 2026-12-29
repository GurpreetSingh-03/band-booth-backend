const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  userIdParamRules,
  flagUserRules,
  listCustomersQueryRules,
} = require('../../validators/user.validator');
const {
  listUsers,
  getUserDetail,
  flagUser,
  deleteUser,
} = require('../../controllers/admin/user.controller');

router.get('/', listCustomersQueryRules, validateRequest, listUsers);
router.get('/:id', userIdParamRules, validateRequest, getUserDetail);
router.patch('/:id/flag', flagUserRules, validateRequest, flagUser);
router.delete('/:id', userIdParamRules, validateRequest, deleteUser);

module.exports = router;
