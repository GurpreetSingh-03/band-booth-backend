const { body, param } = require('express-validator');
const { VALID_USER_STATUSES } = require('../config/constants');

const userIdParamRules = [
  param('id')
    .isInt({ min: 1 })
    .withMessage('Valid user id is required')
    .toInt(),
];

const flagUserRules = [
  ...userIdParamRules,
  body('status')
    .optional()
    .isIn(VALID_USER_STATUSES)
    .withMessage(`status must be one of: ${VALID_USER_STATUSES.join(', ')}`),
];

module.exports = {
  userIdParamRules,
  flagUserRules,
};
