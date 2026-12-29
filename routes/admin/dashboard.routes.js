const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const { baseRangeQueryRules, analyticsQueryRules } = require('../../validators/dashboard.validator');
const {
  getOverview,
  getAnalytics,
  getOccupancy,
  getCancellationReport,
} = require('../../controllers/admin/dashboard.controller');

router.get('/overview', getOverview);
router.get('/analytics', analyticsQueryRules, validateRequest, getAnalytics);
router.get('/occupancy', baseRangeQueryRules, validateRequest, getOccupancy);
router.get('/cancellations', baseRangeQueryRules, validateRequest, getCancellationReport);

module.exports = router;
