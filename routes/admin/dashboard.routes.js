const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const { analyticsQueryRules } = require('../../validators/dashboard.validator');
const { getOverview, getAnalytics } = require('../../controllers/admin/dashboard.controller');

router.get('/overview', getOverview);
router.get('/analytics', analyticsQueryRules, validateRequest, getAnalytics);

module.exports = router;
