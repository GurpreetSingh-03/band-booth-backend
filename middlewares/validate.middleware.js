const { validationResult } = require('express-validator');
const { HTTP_STATUS } = require('../config/constants');
const { sendError } = require('../utils/response');

const validateRequest = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) {
    return next();
  }

  const formattedErrors = result.array({ onlyFirstError: true }).map((err) => ({
    field: err.path || err.param || 'unknown',
    message: err.msg,
  }));

  return sendError(res, {
    statusCode: HTTP_STATUS.BAD_REQUEST,
    message: formattedErrors[0]?.message || 'Validation failed',
    errors: formattedErrors,
  });
};

module.exports = validateRequest;
