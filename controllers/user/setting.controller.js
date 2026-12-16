const Setting = require('../../models/setting.model');
const { HTTP_STATUS } = require('../../config/constants');
const { getStudioTimeZone } = require('../../utils/booking');
const { sendSuccess, sendError } = require('../../utils/response');

const getPublicSettings = async (req, res) => {
  try {
    const settings = await Setting.getSettingsMap({ publicOnly: true });
    return sendSuccess(res, {
      message: 'Settings fetched successfully',
      data: {
        ...settings,
        studio_timezone: getStudioTimeZone(),
      },
    });
  } catch (error) {
    console.error('getPublicSettings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch settings',
    });
  }
};

module.exports = {
  getPublicSettings,
};
