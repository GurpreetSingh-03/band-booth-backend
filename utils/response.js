const { HTTP_STATUS } = require('../config/constants');

const sendSuccess = (
  res,
  { statusCode = HTTP_STATUS.OK, message = 'Success', data = null, meta = null } = {}
) =>
  res.status(statusCode).json({
    success: true,
    message,
    data,
    meta,
    errors: null,
  });

const sendPaginated = (
  res,
  { statusCode = HTTP_STATUS.OK, message = 'Success', items = [], pagination } = {}
) =>
  sendSuccess(res, {
    statusCode,
    message,
    data: items,
    meta: { pagination },
  });

const sendError = (
  res,
  {
    statusCode = HTTP_STATUS.INTERNAL_SERVER_ERROR,
    message = 'Internal server error',
    errors = null,
  } = {}
) =>
  res.status(statusCode).json({
    success: false,
    message,
    data: null,
    meta: null,
    errors,
  });

module.exports = {
  sendSuccess,
  sendPaginated,
  sendError,
};
