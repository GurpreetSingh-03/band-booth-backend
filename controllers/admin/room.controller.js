const Room = require('../../models/room.model');
const {
  ROOM_PRICING_MODES,
  ROOM_STATUSES,
  DEFAULT_ROOM_DAY_PRICE,
  DEFAULT_ROOM_NIGHT_WEEKEND_PRICE,
  UPLOAD_DIRS,
  HTTP_STATUS,
} = require('../../config/constants');
const { slugify } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');
const { cleanupFilePath, deleteStoredImage } = require('../../middlewares/upload.middleware');

const listRooms = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const status = req.query?.status || null;
    const result = await Room.findAll({ includeInactive: true, status, page, limit, offset });
    return sendPaginated(res, {
      message: 'Rooms fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('admin listRooms error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch rooms',
    });
  }
};

const getRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Room not found' });
    }
    return sendSuccess(res, { message: 'Room fetched successfully', data: room });
  } catch (error) {
    console.error('admin getRoom error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch room',
    });
  }
};

const createRoom = async (req, res) => {
  try {
    const {
      name,
      dimensions = null,
      capacity = null,
      description = null,
      included_equipment = null,
      image_url = null,
      day_price = DEFAULT_ROOM_DAY_PRICE,
      night_weekend_price = DEFAULT_ROOM_NIGHT_WEEKEND_PRICE,
      hourly_rate = null,
      pricing_mode = ROOM_PRICING_MODES.FLAT_SESSION,
      status = ROOM_STATUSES.ACTIVE,
    } = req.body;

    if (await Room.findByNameOrSlug(name, slugify(name))) {
      cleanupFilePath(req.file?.path);
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Room with this name already exists',
      });
    }

    const resolvedImageUrl = req.file
      ? `/${UPLOAD_DIRS.ROOT}/${UPLOAD_DIRS.ROOMS}/${req.file.filename}`
      : image_url;

    const room = await Room.createRoom({
      name,
      dimensions,
      capacity,
      description,
      included_equipment,
      image_url: resolvedImageUrl,
      day_price: Number(day_price.toFixed(2)),
      night_weekend_price: Number(night_weekend_price.toFixed(2)),
      hourly_rate: hourly_rate !== null ? Number(hourly_rate.toFixed(2)) : null,
      pricing_mode,
      status,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Room created successfully',
      data: room,
    });
  } catch (error) {
    cleanupFilePath(req.file?.path);
    console.error('admin createRoom error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create room',
    });
  }
};

const updateRoom = async (req, res) => {
  try {
    const id = req.params.id;
    const room = await Room.findById(id);
    if (!room) {
      cleanupFilePath(req.file?.path);
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Room not found' });
    }

    if (req.body.name !== undefined) {
      const duplicate = await Room.findByNameOrSlug(req.body.name, slugify(req.body.name), id);
      if (duplicate) {
        cleanupFilePath(req.file?.path);
        return sendError(res, {
          statusCode: HTTP_STATUS.CONFLICT,
          message: 'Another room with this name already exists',
        });
      }
    }

    if (
      req.body.status !== undefined &&
      req.body.status !== ROOM_STATUSES.ACTIVE &&
      room.status === ROOM_STATUSES.ACTIVE
    ) {
      const upcomingCount = await Room.countUpcomingActiveBookings(id);
      if (upcomingCount > 0) {
        cleanupFilePath(req.file?.path);
        return sendError(res, {
          statusCode: HTTP_STATUS.CONFLICT,
          message: `Cannot change room status to "${req.body.status}" while ${upcomingCount} upcoming active booking(s) exist. Cancel or reschedule them first.`,
        });
      }
    }

    const updates = {};
    const fields = [
      'name',
      'dimensions',
      'capacity',
      'description',
      'included_equipment',
      'image_url',
      'day_price',
      'night_weekend_price',
      'hourly_rate',
      'pricing_mode',
      'status',
    ];
    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (req.file) {
      updates.image_url = `/${UPLOAD_DIRS.ROOT}/${UPLOAD_DIRS.ROOMS}/${req.file.filename}`;
    }

    const updated = await Room.updateRoom(id, updates);

    if (updates.image_url !== undefined && room.image_url && room.image_url !== updates.image_url) {
      deleteStoredImage(room.image_url);
    }

    return sendSuccess(res, { message: 'Room updated successfully', data: updated });
  } catch (error) {
    cleanupFilePath(req.file?.path);
    console.error('admin updateRoom error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update room',
    });
  }
};

const deleteRoom = async (req, res) => {
  try {
    const id = req.params.id;
    const room = await Room.findById(id);
    if (!room) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Room not found' });
    }

    if (await Room.hasBookings(id)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Cannot delete room with existing bookings. Set status to inactive instead.',
      });
    }

    await Room.deleteRoom(id);
    deleteStoredImage(room.image_url);
    return sendSuccess(res, { message: 'Room deleted successfully' });
  } catch (error) {
    console.error('admin deleteRoom error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to delete room',
    });
  }
};

module.exports = {
  listRooms,
  getRoom,
  createRoom,
  updateRoom,
  deleteRoom,
};
