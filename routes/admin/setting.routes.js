const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  upsertSettingRules,
  bulkUpdateSettingsRules,
  settingKeyParamRules,
} = require('../../validators/setting.validator');
const {
  getSettings,
  upsertSetting,
  updateSettings,
  deleteSetting,
} = require('../../controllers/admin/setting.controller');

router.get('/', getSettings);
router.post('/', upsertSettingRules, validateRequest, upsertSetting);
router.put('/', bulkUpdateSettingsRules, validateRequest, updateSettings);
router.delete('/:key', settingKeyParamRules, validateRequest, deleteSetting);

module.exports = router;
