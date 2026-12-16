const Instrument = require('../../models/instrument.model');
const { HTTP_STATUS } = require('../../config/constants');
const { parseBookingSlot } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const listInstruments = async (req, res) => {
  try {
    const category = req.query?.category || null;
    const { page, limit, offset } = parsePagination(req.query);
    const result = await Instrument.findAll({
      includeInactive: false,
      category,
      page,
      limit,
      offset,
    });
    return sendPaginated(res, {
      message: 'Instruments fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('user listInstruments error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch instruments',
    });
  }
};

const getAvailableInstrumentsForSlot = async (req, res) => {
  try {
    const { date, start_time, end_time, category } = req.query;
    const { page, limit, offset } = parsePagination(req.query);

    const slot = parseBookingSlot({
      booking_date: date,
      start_time,
      end_time,
      allowPast: true,
    });

    const result = await Instrument.findAvailabilityForSlot({
      bookingDate: slot.bookingDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      includeInactive: false,
      category: category || null,
      page,
      limit,
      offset,
    });

    return sendSuccess(res, {
      message: 'Available instruments fetched successfully',
      data: result.items,
      meta: {
        pagination: result.pagination,
        slot: {
          date: slot.bookingDate,
          start_time: slot.startTime,
          end_time: slot.endTime,
          duration_hours: slot.durationHours,
        },
      },
    });
  } catch (error) {
    console.error('user getAvailableInstrumentsForSlot error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch available instruments',
    });
  }
};

module.exports = {
  listInstruments,
  getAvailableInstrumentsForSlot,
};
