const Dashboard = require('../../models/dashboard.model');
const { HTTP_STATUS } = require('../../config/constants');
const { sendSuccess, sendError } = require('../../utils/response');

const getOverview = async (req, res) => {
  try {
    const overview = await Dashboard.getOverview();
    return sendSuccess(res, {
      message: 'Dashboard overview fetched successfully',
      data: overview,
    });
  } catch (error) {
    console.error('admin dashboard getOverview error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch dashboard overview',
    });
  }
};

const getAnalytics = async (req, res) => {
  try {
    const { from_date, to_date, room_id } = req.query;
    const analytics = await Dashboard.getAnalytics({
      fromDate: from_date || null,
      toDate: to_date || null,
      roomId: room_id || null,
    });
    return sendSuccess(res, {
      message: 'Dashboard analytics fetched successfully',
      data: analytics,
    });
  } catch (error) {
    console.error('admin dashboard getAnalytics error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch dashboard analytics',
    });
  }
};

module.exports = {
  getOverview,
  getAnalytics,
};
