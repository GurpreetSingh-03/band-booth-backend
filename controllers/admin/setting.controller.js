const Setting = require('../../models/setting.model');
const { CORE_SETTING_KEYS, SETTING_KEYS, HTTP_STATUS } = require('../../config/constants');
const { sendSuccess, sendError } = require('../../utils/response');

const getSettings = async (req, res) => {
  try {
    const [items, map] = await Promise.all([Setting.findAll(), Setting.getSettingsMap()]);
    return sendSuccess(res, {
      message: 'Settings fetched successfully',
      data: { map, items },
    });
  } catch (error) {
    console.error('admin getSettings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch settings',
    });
  }
};

const validateHoursPair = (openingHour, closingHour) => {
  if (Number(openingHour) >= Number(closingHour)) {
    return 'opening_hour must be less than closing_hour';
  }
  return null;
};

const upsertSetting = async (req, res) => {
  try {
    const { setting_key, value, value_type, is_public, description } = req.body;

    if (setting_key === SETTING_KEYS.OPENING_HOUR || setting_key === SETTING_KEYS.CLOSING_HOUR) {
      const currentMap = await Setting.getSettingsMap();
      const nextOpen =
        setting_key === SETTING_KEYS.OPENING_HOUR ? Number(value) : Number(currentMap.opening_hour);
      const nextClose =
        setting_key === SETTING_KEYS.CLOSING_HOUR ? Number(value) : Number(currentMap.closing_hour);
      const hourErr = validateHoursPair(nextOpen, nextClose);
      if (hourErr) {
        return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: hourErr });
      }
    }

    const saved = await Setting.upsertSetting({
      setting_key,
      value,
      value_type,
      is_public,
      description,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.OK,
      message: 'Setting saved successfully',
      data: saved,
    });
  } catch (error) {
    console.error('admin upsertSetting error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to save setting',
    });
  }
};

const updateSettings = async (req, res) => {
  try {
    const currentMap = await Setting.getSettingsMap();
    const knownKeys = new Set([...CORE_SETTING_KEYS, ...Object.keys(currentMap)]);
    const unknownKeys = Object.keys(req.body).filter((k) => !knownKeys.has(k));

    if (unknownKeys.length > 0) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: `Unknown setting key "${unknownKeys[0]}". Use POST /api/admin/settings to create a new custom setting.`,
      });
    }

    const nextOpen =
      req.body.opening_hour !== undefined
        ? Number(req.body.opening_hour)
        : Number(currentMap.opening_hour);
    const nextClose =
      req.body.closing_hour !== undefined
        ? Number(req.body.closing_hour)
        : Number(currentMap.closing_hour);
    const hourErr = validateHoursPair(nextOpen, nextClose);
    if (hourErr) {
      return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: hourErr });
    }

    const entries = Object.entries(req.body).map(([setting_key, value]) => ({
      setting_key,
      value,
    }));

    const items = await Setting.upsertMany(entries);
    const map = await Setting.getSettingsMap();

    return sendSuccess(res, {
      message: 'Settings updated successfully',
      data: { map, items },
    });
  } catch (error) {
    console.error('admin updateSettings error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update settings',
    });
  }
};

const deleteSetting = async (req, res) => {
  try {
    const key = req.params.key;
    if (CORE_SETTING_KEYS.includes(key)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: `Core setting "${key}" cannot be deleted`,
      });
    }

    const existing = await Setting.findByKey(key);
    if (!existing) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Setting not found' });
    }

    await Setting.deleteByKey(key);
    return sendSuccess(res, { message: 'Setting deleted successfully' });
  } catch (error) {
    console.error('admin deleteSetting error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to delete setting',
    });
  }
};

module.exports = {
  getSettings,
  upsertSetting,
  updateSettings,
  deleteSetting,
};
