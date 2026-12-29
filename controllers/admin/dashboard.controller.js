const Dashboard = require('../../models/dashboard.model');
const { BookingConflictError } = require('../../models/booking.model');
const { HTTP_STATUS } = require('../../config/constants');
const { sendSuccess, sendError } = require('../../utils/response');

const handleDashboardError = (res, error, fallbackMessage) => {
  if (error instanceof BookingConflictError) {
    return sendError(res, {
      statusCode: error.statusCode,
      message: error.message,
    });
  }
  console.error(fallbackMessage, error);
  return sendError(res, {
    statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
    message: fallbackMessage,
  });
};

const getOverview = async (req, res) => {
  try {
    const overview = await Dashboard.getOverview();
    return sendSuccess(res, {
      message: 'Dashboard overview fetched successfully',
      data: overview,
    });
  } catch (error) {
    return handleDashboardError(res, error, 'Failed to fetch dashboard overview');
  }
};

const getAnalytics = async (req, res) => {
  try {
    const {
      from_date,
      to_date,
      room_id,
      user_id,
      instrument_id,
      day_of_week,
      pricing_mode,
      booking_source,
    } = req.query;

    const analytics = await Dashboard.getAnalytics({
      fromDate: from_date || null,
      toDate: to_date || null,
      roomId: room_id || null,
      userId: user_id || null,
      instrumentId: instrument_id || null,
      dayOfWeek: day_of_week || null,
      pricingMode: pricing_mode || null,
      bookingSource: booking_source || null,
    });

    return sendSuccess(res, {
      message: 'Dashboard analytics fetched successfully',
      data: analytics,
    });
  } catch (error) {
    return handleDashboardError(res, error, 'Failed to fetch dashboard analytics');
  }
};

const getOccupancy = async (req, res) => {
  try {
    const { from_date, to_date, room_id } = req.query;
    const occupancy = await Dashboard.getOccupancy({
      fromDate: from_date || null,
      toDate: to_date || null,
      roomId: room_id || null,
    });

    return sendSuccess(res, {
      message: 'Room occupancy metrics fetched successfully',
      data: occupancy,
    });
  } catch (error) {
    return handleDashboardError(res, error, 'Failed to fetch occupancy metrics');
  }
};

const getCancellationReport = async (req, res) => {
  try {
    const { from_date, to_date, room_id } = req.query;
    const report = await Dashboard.getCancellationReport({
      fromDate: from_date || null,
      toDate: to_date || null,
      roomId: room_id || null,
    });

    return sendSuccess(res, {
      message: 'Cancellation report fetched successfully',
      data: report,
    });
  } catch (error) {
    return handleDashboardError(res, error, 'Failed to fetch cancellation report');
  }
};

module.exports = {
  getOverview,
  getAnalytics,
  getOccupancy,
  getCancellationReport,
};
