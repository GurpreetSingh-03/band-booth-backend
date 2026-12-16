const express = require('express');
const router = express.Router();

const userRoutes = require('./user');
const adminRoutes = require('./admin');
const { getPublicSettings } = require('../controllers/user/setting.controller');

router.get('/settings', getPublicSettings);
router.use('/user', userRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
