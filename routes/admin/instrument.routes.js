const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  instrumentIdParamRules,
  adminListInstrumentsRules,
  createInstrumentRules,
  updateInstrumentRules,
  adjustStockRules,
} = require('../../validators/instrument.validator');
const {
  listInstruments,
  getInstrument,
  createInstrument,
  updateInstrument,
  adjustInstrumentStock,
  deleteInstrument,
} = require('../../controllers/admin/instrument.controller');

router.get('/', adminListInstrumentsRules, validateRequest, listInstruments);
router.get('/:id', instrumentIdParamRules, validateRequest, getInstrument);
router.post('/', createInstrumentRules, validateRequest, createInstrument);
router.put('/:id', updateInstrumentRules, validateRequest, updateInstrument);
router.patch('/:id/stock', adjustStockRules, validateRequest, adjustInstrumentStock);
router.delete('/:id', instrumentIdParamRules, validateRequest, deleteInstrument);

module.exports = router;
