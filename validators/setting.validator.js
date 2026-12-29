const { body, param } = require('express-validator');
const {
  SETTING_KEYS,
  CORE_SETTING_KEYS,
  SETTING_VALUE_TYPES,
  VALID_SETTING_VALUE_TYPES,
  MIN_FIXED_BOOKING_HOURS,
  MAX_FIXED_BOOKING_HOURS,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
} = require('../config/constants');
const { isValidTimeZone } = require('../utils/booking');

const SETTING_KEY_REGEX = /^[a-z][a-z0-9_]{1,99}$/;

const validateKnownSettingValue = (key, val) => {
  if (key === SETTING_KEYS.IS_USER_PANEL_VISIBLE || key === SETTING_KEYS.IS_FIXED_HOURS) {
    if (typeof val !== 'boolean') {
      throw new Error(`${key} must be a boolean (true or false)`);
    }
  }
  if (key === SETTING_KEYS.FIXED_BOOKING_HOURS) {
    const num = Number(val);
    if (!Number.isInteger(num) || num < MIN_FIXED_BOOKING_HOURS || num > MAX_FIXED_BOOKING_HOURS) {
      throw new Error(
        `${key} must be an integer between ${MIN_FIXED_BOOKING_HOURS} and ${MAX_FIXED_BOOKING_HOURS}`
      );
    }
  }
  if (key === SETTING_KEYS.STUDIO_TIMEZONE) {
    if (!isValidTimeZone(val)) {
      throw new Error(`${key} must be a valid IANA timezone (e.g. Australia/Melbourne)`);
    }
  }
  if (key === SETTING_KEYS.OPENING_HOUR) {
    const num = Number(val);
    if (!Number.isInteger(num) || num < MIN_BOOKING_HOUR || num >= MAX_BOOKING_END_HOUR) {
      throw new Error(`${key} must be an integer between ${MIN_BOOKING_HOUR} and ${MAX_BOOKING_END_HOUR - 1}`);
    }
  }
  if (key === SETTING_KEYS.CLOSING_HOUR) {
    const num = Number(val);
    if (!Number.isInteger(num) || num <= MIN_BOOKING_HOUR || num > MAX_BOOKING_END_HOUR) {
      throw new Error(`${key} must be an integer between ${MIN_BOOKING_HOUR + 1} and ${MAX_BOOKING_END_HOUR}`);
    }
  }
};

const upsertSettingRules = [
  body('setting_key')
    .isString()
    .withMessage('setting_key is required')
    .trim()
    .matches(SETTING_KEY_REGEX)
    .withMessage('setting_key must be lowercase snake_case (letters, numbers, underscores)'),
  body('value')
    .exists({ values: 'null' })
    .withMessage('value is required')
    .custom((val, { req }) => {
      validateKnownSettingValue(req.body.setting_key, val);
      const type = req.body.value_type;
      if (type === SETTING_VALUE_TYPES.BOOLEAN && typeof val !== 'boolean') {
        throw new Error('value must be a boolean for value_type "boolean"');
      }
      if (type === SETTING_VALUE_TYPES.NUMBER && !Number.isFinite(Number(val))) {
        throw new Error('value must be a number for value_type "number"');
      }
      if (type === SETTING_VALUE_TYPES.JSON && typeof val === 'string') {
        try {
          JSON.parse(val);
        } catch {
          throw new Error('value must be valid JSON for value_type "json"');
        }
      }
      return true;
    }),
  body('value_type')
    .optional()
    .isIn(VALID_SETTING_VALUE_TYPES)
    .withMessage('Invalid value_type'),
  body('is_public')
    .optional()
    .isBoolean()
    .withMessage('is_public must be a boolean')
    .custom((val, { req }) => {
      if (CORE_SETTING_KEYS.includes(req.body.setting_key) && val === false) {
        throw new Error(`Core setting "${req.body.setting_key}" cannot be hidden (is_public must be true)`);
      }
      return true;
    }),
  body('description')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: 255 })
    .withMessage('description cannot exceed 255 characters'),
];

const bulkUpdateSettingsRules = [
  body()
    .isObject()
    .withMessage('Request body must be an object of setting key-value pairs')
    .custom((obj) => {
      const entries = Object.entries(obj || {});
      if (entries.length === 0) {
        throw new Error('Provide at least one setting to update');
      }
      for (const [key, val] of entries) {
        if (!SETTING_KEY_REGEX.test(key)) {
          throw new Error(`Invalid setting key "${key}": use lowercase snake_case`);
        }
        if (val === undefined || val === null) {
          throw new Error(`Setting "${key}" cannot be null or undefined`);
        }
        validateKnownSettingValue(key, val);
      }
      if (
        obj[SETTING_KEYS.OPENING_HOUR] !== undefined &&
        obj[SETTING_KEYS.CLOSING_HOUR] !== undefined &&
        Number(obj[SETTING_KEYS.OPENING_HOUR]) >= Number(obj[SETTING_KEYS.CLOSING_HOUR])
      ) {
        throw new Error('opening_hour must be less than closing_hour');
      }
      return true;
    }),
];

const settingKeyParamRules = [
  param('key')
    .isString()
    .trim()
    .matches(SETTING_KEY_REGEX)
    .withMessage('Valid setting key is required'),
];

module.exports = {
  upsertSettingRules,
  bulkUpdateSettingsRules,
  settingKeyParamRules,
};
