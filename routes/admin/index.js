const express = require('express');
const router = express.Router();
const { authenticate, requireAdmin } = require('../../middlewares/auth.middleware');

router.use('/auth', require('./auth.routes'));
router.use('/rooms', authenticate, requireAdmin, require('./room.routes'));
router.use('/instruments', authenticate, requireAdmin, require('./instrument.routes'));
router.use('/bookings', authenticate, requireAdmin, require('./booking.routes'));
router.use('/settings', authenticate, requireAdmin, require('./setting.routes'));
router.use('/users', authenticate, requireAdmin, require('./user.routes'));
router.use('/dashboard', authenticate, requireAdmin, require('./dashboard.routes'));
router.use('/contacts', authenticate, requireAdmin, require('./contact.routes'));
router.use('/closures', authenticate, requireAdmin, require('./closure.routes'));

module.exports = router;
