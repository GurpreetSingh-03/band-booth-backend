const { pool } = require('../config/db');
const {
  SETTING_VALUE_TYPES,
  DEFAULT_SETTINGS,
  CORE_SETTING_KEYS,
} = require('../config/constants');
const { setRuntimeStudioConfig } = require('../utils/booking');

const parseSettingValue = (rawValue, valueType) => {
  if (valueType === SETTING_VALUE_TYPES.BOOLEAN) {
    return rawValue === true || rawValue === 'true' || rawValue === '1' || rawValue === 1;
  }
  if (valueType === SETTING_VALUE_TYPES.NUMBER) {
    return Number(rawValue);
  }
  if (valueType === SETTING_VALUE_TYPES.JSON) {
    try {
      return typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue;
    } catch {
      return rawValue;
    }
  }
  return rawValue !== null && rawValue !== undefined ? String(rawValue) : '';
};

const inferValueType = (val) => {
  if (typeof val === 'boolean') return SETTING_VALUE_TYPES.BOOLEAN;
  if (typeof val === 'number') return SETTING_VALUE_TYPES.NUMBER;
  if (typeof val === 'object' && val !== null) return SETTING_VALUE_TYPES.JSON;
  return SETTING_VALUE_TYPES.STRING;
};

const serializeSettingValue = (val, valueType) => {
  if (valueType === SETTING_VALUE_TYPES.BOOLEAN) {
    return val === true || val === 'true' || val === 1 || val === '1' ? 'true' : 'false';
  }
  if (valueType === SETTING_VALUE_TYPES.NUMBER) {
    return String(Number(val));
  }
  if (valueType === SETTING_VALUE_TYPES.JSON) {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val !== null && val !== undefined ? String(val) : '';
};

const formatRow = (row) => ({
  id: row.id,
  setting_key: row.setting_key,
  value: parseSettingValue(row.setting_value, row.value_type),
  value_type: row.value_type,
  is_public: Boolean(row.is_public),
  description: row.description,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

const syncRuntimeCacheFromMap = (map) => {
  setRuntimeStudioConfig({
    studio_timezone: map.studio_timezone,
    opening_hour: Number(map.opening_hour),
    closing_hour: Number(map.closing_hour),
  });
};

const findAll = async ({ publicOnly = false } = {}) => {
  const where = publicOnly ? 'WHERE is_public = TRUE OR setting_key IN (?)' : '';
  const params = publicOnly ? [CORE_SETTING_KEYS] : [];
  const [rows] = await pool.query(
    `SELECT id, setting_key, setting_value, value_type, is_public, description, created_at, updated_at
     FROM settings
     ${where}
     ORDER BY id ASC`,
    params
  );
  return rows.map(formatRow);
};

const findByKey = async (settingKey) => {
  const [rows] = await pool.query(
    `SELECT id, setting_key, setting_value, value_type, is_public, description, created_at, updated_at
     FROM settings
     WHERE setting_key = ?
     LIMIT 1`,
    [settingKey]
  );
  return rows[0] ? formatRow(rows[0]) : null;
};

const getSettingsMap = async ({ publicOnly = false } = {}) => {
  const rows = await findAll({ publicOnly });
  const map = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    map[row.setting_key] = row.value;
  }
  syncRuntimeCacheFromMap(map);
  return map;
};

const upsertSetting = async ({
  setting_key,
  value,
  value_type,
  is_public,
  description,
}) => {
  const existing = await findByKey(setting_key);
  const resolvedType = value_type || existing?.value_type || inferValueType(value);
  const serialized = serializeSettingValue(value, resolvedType);
  const isCore = CORE_SETTING_KEYS.includes(setting_key);
  const resolvedPublic = isCore
    ? true
    : is_public !== undefined
      ? Boolean(is_public)
      : existing
        ? existing.is_public
        : true;
  const resolvedDesc = description !== undefined ? description : existing?.description || null;

  await pool.query(
    `INSERT INTO settings (setting_key, setting_value, value_type, is_public, description)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       setting_value = VALUES(setting_value),
       value_type = VALUES(value_type),
       is_public = VALUES(is_public),
       description = VALUES(description)`,
    [setting_key, serialized, resolvedType, resolvedPublic ? 1 : 0, resolvedDesc]
  );

  await getSettingsMap();
  return findByKey(setting_key);
};

const upsertMany = async (entries) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (const item of entries) {
      const [existingRows] = await connection.query(
        'SELECT value_type, is_public, description FROM settings WHERE setting_key = ? LIMIT 1 FOR UPDATE',
        [item.setting_key]
      );
      const existing = existingRows[0];
      const resolvedType = item.value_type || existing?.value_type || inferValueType(item.value);
      const serialized = serializeSettingValue(item.value, resolvedType);
      const isCore = CORE_SETTING_KEYS.includes(item.setting_key);
      const resolvedPublic = isCore
        ? true
        : item.is_public !== undefined
          ? Boolean(item.is_public)
          : existing
            ? Boolean(existing.is_public)
            : true;
      const resolvedDesc =
        item.description !== undefined ? item.description : existing?.description || null;

      await connection.query(
        `INSERT INTO settings (setting_key, setting_value, value_type, is_public, description)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           setting_value = VALUES(setting_value),
           value_type = VALUES(value_type),
           is_public = VALUES(is_public),
           description = VALUES(description)`,
        [item.setting_key, serialized, resolvedType, resolvedPublic ? 1 : 0, resolvedDesc]
      );
    }

    await connection.commit();
    await getSettingsMap();
    return findAll();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const deleteByKey = async (settingKey) => {
  const [result] = await pool.query('DELETE FROM settings WHERE setting_key = ?', [settingKey]);
  return result.affectedRows > 0;
};

module.exports = {
  findAll,
  findByKey,
  getSettingsMap,
  upsertSetting,
  upsertMany,
  deleteByKey,
};
