const Closure = require('../../models/closure.model');
const { BookingConflictError } = require('../../models/booking.model');
const { HTTP_STATUS } = require('../../config/constants');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const listClosures = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const { room_id, scope, from_date, to_date, upcoming } = req.query;

    const result = await Closure.findClosures({
      roomId: room_id ?? null,
      scope: scope || null,
      fromDate: from_date || null,
      toDate: to_date || null,
      upcoming: upcoming === 'true',
      page,
      limit,
      offset,
    });

    return sendPaginated(res, {
      message: 'Closures fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('admin listClosures error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch closures',
    });
  }
};

const createClosure = async (req, res) => {
  try {
    const { room_id = null, start_date, end_date, start_time = null, end_time = null, reason } = req.body;

    const closure = await Closure.createClosureAtomic({
      roomId: room_id ?? null,
      startDate: start_date,
      endDate: end_date,
      startTime: start_time ?? null,
      endTime: end_time ?? null,
      reason,
      createdBy: req.user.id,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Closure created successfully',
      data: closure,
    });
  } catch (error) {
    if (error instanceof BookingConflictError) {
      return sendError(res, {
        statusCode: error.statusCode,
        message: error.message,
      });
    }
    console.error('admin createClosure error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create closure',
    });
  }
};

const deleteClosure = async (req, res) => {
  try {
    const existing = await Closure.findClosureById(req.params.id);
    if (!existing) {
      return sendError(res, {
        statusCode: HTTP_STATUS.NOT_FOUND,
        message: 'Closure not found',
      });
    }

    await Closure.deleteClosure(req.params.id);
    return sendSuccess(res, {
      message: 'Closure deleted successfully',
    });
  } catch (error) {
    console.error('admin deleteClosure error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to delete closure',
    });
  }
};

module.exports = {
  listClosures,
  createClosure,
  deleteClosure,
};
