const express = require('express');
const router = express.Router();

const userRoutes = require('./user');
const adminRoutes = require('./admin');
const { ROLES } = require('../config/constants');
const { authenticate, requireRole } = require('../middlewares/auth.middleware');
const validateRequest = require('../middlewares/validate.middleware');
const { submitContactRules } = require('../validators/contact.validator');
const { getPublicSettings } = require('../controllers/user/setting.controller');
const { getMyProfile } = require('../controllers/profile.controller');
const { submitContact } = require('../controllers/contact.controller');

router.get('/settings', getPublicSettings);
router.get('/profile', authenticate, requireRole(ROLES.USER, ROLES.ADMIN), getMyProfile);
router.post('/contact', submitContactRules, validateRequest, submitContact);
router.use('/user', userRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
