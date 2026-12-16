const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  roomIdParamRules,
  listRoomsQueryRules,
  createRoomRules,
  updateRoomRules,
} = require('../../validators/room.validator');
const {
  listRooms,
  getRoom,
  createRoom,
  updateRoom,
  deleteRoom,
} = require('../../controllers/admin/room.controller');

router.get('/', listRoomsQueryRules, validateRequest, listRooms);
router.get('/:id', roomIdParamRules, validateRequest, getRoom);
router.post('/', createRoomRules, validateRequest, createRoom);
router.put('/:id', updateRoomRules, validateRequest, updateRoom);
router.delete('/:id', roomIdParamRules, validateRequest, deleteRoom);

module.exports = router;
