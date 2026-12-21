const express = require('express');
const router = express.Router();
const { UPLOAD_DIRS } = require('../../config/constants');
const { uploadSingleImage } = require('../../middlewares/upload.middleware');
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
router.post('/', uploadSingleImage(UPLOAD_DIRS.INSTRUMENTS), createInstrumentRules, validateRequest, createInstrument);
router.put('/:id', uploadSingleImage(UPLOAD_DIRS.INSTRUMENTS), updateInstrumentRules, validateRequest, updateInstrument);
router.patch('/:id/stock', adjustStockRules, validateRequest, adjustInstrumentStock);
router.delete('/:id', instrumentIdParamRules, validateRequest, deleteInstrument);

module.exports = router;
