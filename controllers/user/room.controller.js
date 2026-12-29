const Room = require('../../models/room.model');
const Setting = require('../../models/setting.model');
const Closure = require('../../models/closure.model');
const { ROOM_STATUSES, HTTP_STATUS } = require('../../config/constants');
const { getStudioTimeZone } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const listRooms = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const result = await Room.findAll({ includeInactive: false, page, limit, offset });
    return sendPaginated(res, {
      message: 'Rooms fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('user listRooms error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch rooms',
    });
  }
};

const getRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room || room.status !== ROOM_STATUSES.ACTIVE) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Room not found' });
    }
    return sendSuccess(res, { message: 'Room fetched successfully', data: room });
  } catch (error) {
    console.error('user getRoom error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch room',
    });
  }
};

const getRoomAvailability = async (req, res) => {
  try {
    const id = req.params.id;
    const date = req.query.date;

    const room = await Room.findById(id);
    if (!room || room.status !== ROOM_STATUSES.ACTIVE) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Room not found' });
    }

    const [bookedSlots, closures, settings] = await Promise.all([
      Room.getBookedSlotsByDate(id, date),
      Closure.getClosuresForRoomDate(id, date),
      Setting.getSettingsMap({ publicOnly: true }),
    ]);

    const mappedBookings = bookedSlots.map((slot) => ({
      start_time: slot.start_time,
      end_time: slot.end_time,
      duration_hours: slot.duration_hours,
      type: 'booking',
    }));

    const mappedClosureSlots = closures.map((c) => {
      const startTime = c.start_time || '00:00:00';
      const endTime = c.end_time || '24:00:00';
      const durationHours =
        Number(String(endTime).slice(0, 2)) - Number(String(startTime).slice(0, 2));
      return {
        start_time: startTime,
        end_time: endTime,
        duration_hours: Math.max(durationHours, 0),
        type: 'closure',
        reason: c.reason,
      };
    });

    return sendSuccess(res, {
      message: 'Room availability fetched successfully',
      data: {
        room: {
          id: room.id,
          name: room.name,
          image_url: room.image_url,
          day_price: Number(room.day_price),
          night_weekend_price: Number(room.night_weekend_price),
          pricing_mode: room.pricing_mode,
        },
        date,
        booking_rules: {
          studio_timezone: getStudioTimeZone(),
          opening_hour: Number(settings.opening_hour),
          closing_hour: Number(settings.closing_hour),
          is_user_panel_visible: settings.is_user_panel_visible,
          is_fixed_hours: settings.is_fixed_hours,
          fixed_booking_hours: settings.fixed_booking_hours,
        },
        booked_slots: [...mappedBookings, ...mappedClosureSlots].sort((a, b) =>
          String(a.start_time).localeCompare(String(b.start_time))
        ),
        closures,
      },
    });
  } catch (error) {
    console.error('user getRoomAvailability error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to check room availability',
    });
  }
};

module.exports = {
  listRooms,
  getRoom,
  getRoomAvailability,
};
