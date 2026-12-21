const express = require('express');
const router = express.Router();
const { authenticate, requireUser } = require('../../middlewares/auth.middleware');

router.use('/auth', require('./auth.routes'));
router.use('/rooms', require('./room.routes'));
router.use('/instruments', require('./instrument.routes'));
router.use('/settings', require('./setting.routes'));
router.use('/bookings', authenticate, requireUser, require('./booking.routes'));

module.exports = router;
