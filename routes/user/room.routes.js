const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  roomIdParamRules,
  listRoomsQueryRules,
  roomAvailabilityRules,
} = require('../../validators/room.validator');
const {
  listRooms,
  getRoom,
  getRoomAvailability,
} = require('../../controllers/user/room.controller');

router.get('/', listRoomsQueryRules, validateRequest, listRooms);
router.get('/:id', roomIdParamRules, validateRequest, getRoom);
router.get('/:id/availability', roomAvailabilityRules, validateRequest, getRoomAvailability);

module.exports = router;
