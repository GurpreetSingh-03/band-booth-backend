const express = require('express');
const router = express.Router();
const { authenticate, requireUser } = require('../../middlewares/auth.middleware');

router.use('/auth', require('./auth.routes'));
router.use('/rooms', authenticate, requireUser, require('./room.routes'));
router.use('/instruments', authenticate, requireUser, require('./instrument.routes'));
router.use('/bookings', authenticate, requireUser, require('./booking.routes'));
router.use('/settings', authenticate, requireUser, require('./setting.routes'));

module.exports = router;
