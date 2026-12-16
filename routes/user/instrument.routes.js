const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  userListInstrumentsRules,
  userAvailableInstrumentsRules,
} = require('../../validators/instrument.validator');
const {
  listInstruments,
  getAvailableInstrumentsForSlot,
} = require('../../controllers/user/instrument.controller');

router.get('/', userListInstrumentsRules, validateRequest, listInstruments);
router.get('/available', userAvailableInstrumentsRules, validateRequest, getAvailableInstrumentsForSlot);

module.exports = router;
