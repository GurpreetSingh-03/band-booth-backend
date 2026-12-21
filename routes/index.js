const express = require('express');
const router = express.Router();

const userRoutes = require('./user');
const adminRoutes = require('./admin');
const { ROLES } = require('../config/constants');
const { authenticate, requireRole } = require('../middlewares/auth.middleware');
const { getPublicSettings } = require('../controllers/user/setting.controller');
const { getMyProfile } = require('../controllers/profile.controller');

router.get('/settings', getPublicSettings);
router.get('/profile', authenticate, requireRole(ROLES.USER, ROLES.ADMIN), getMyProfile);
router.use('/user', userRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
