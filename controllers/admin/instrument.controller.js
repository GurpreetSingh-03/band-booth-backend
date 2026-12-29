const Instrument = require('../../models/instrument.model');
const {
  INSTRUMENT_STATUSES,
  DEFAULT_INSTRUMENT_CATEGORY,
  DEFAULT_INSTRUMENT_PRICE,
  UPLOAD_DIRS,
  HTTP_STATUS,
} = require('../../config/constants');
const { parseBookingSlot } = require('../../utils/booking');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');
const { cleanupFilePath, deleteStoredImage } = require('../../middlewares/upload.middleware');

const listInstruments = async (req, res) => {
  try {
    const { date, start_time, end_time, category } = req.query;
    const { page, limit, offset } = parsePagination(req.query);

    if (date && start_time && end_time) {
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
        includeInactive: true,
        category: category || null,
        page,
        limit,
        offset,
      });

      return sendSuccess(res, {
        message: 'Instrument slot availability fetched successfully',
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
    }

    const result = await Instrument.findAll({
      includeInactive: true,
      category: category || null,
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
    console.error('admin listInstruments error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch instruments',
    });
  }
};

const getInstrument = async (req, res) => {
  try {
    const item = await Instrument.findById(req.params.id);
    if (!item) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Instrument not found' });
    }
    return sendSuccess(res, { message: 'Instrument fetched successfully', data: item });
  } catch (error) {
    console.error('admin getInstrument error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch instrument',
    });
  }
};

const createInstrument = async (req, res) => {
  try {
    const {
      name,
      category = DEFAULT_INSTRUMENT_CATEGORY,
      description = null,
      image_url = null,
      total_quantity = 0,
      maintenance_quantity = 0,
      price = DEFAULT_INSTRUMENT_PRICE,
      status = INSTRUMENT_STATUSES.ACTIVE,
    } = req.body;

    if (await Instrument.findByName(name)) {
      cleanupFilePath(req.file?.path);
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Instrument with this name already exists',
      });
    }

    const resolvedImageUrl = req.file
      ? `/${UPLOAD_DIRS.ROOT}/${UPLOAD_DIRS.INSTRUMENTS}/${req.file.filename}`
      : image_url;

    const instrument = await Instrument.createInstrument({
      name,
      category,
      description,
      image_url: resolvedImageUrl,
      total_quantity,
      maintenance_quantity,
      price: Number(price.toFixed(2)),
      status,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Instrument added to inventory',
      data: instrument,
    });
  } catch (error) {
    cleanupFilePath(req.file?.path);
    console.error('admin createInstrument error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to create instrument',
    });
  }
};

const checkInstrumentFutureConflicts = async ({ id, nextUsable, nextStatus }) => {
  const { maxBookedQty, peakDate } = await Instrument.getMaxFutureBookedSlot(id);
  if (nextStatus === INSTRUMENT_STATUSES.INACTIVE && maxBookedQty > 0) {
    return `Cannot deactivate instrument while ${maxBookedQty} unit(s) are booked for future sessions (e.g. on ${peakDate})`;
  }
  if (nextUsable < maxBookedQty) {
    return `Cannot reduce usable stock to ${nextUsable}: ${maxBookedQty} unit(s) are already booked for future sessions (e.g. on ${peakDate})`;
  }
  return null;
};

const updateInstrument = async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await Instrument.findById(id);
    if (!existing) {
      cleanupFilePath(req.file?.path);
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Instrument not found' });
    }

    if (req.body.name !== undefined && (await Instrument.findByName(req.body.name, id))) {
      cleanupFilePath(req.file?.path);
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Another instrument with this name already exists',
      });
    }

    const nextTotal =
      req.body.total_quantity !== undefined ? req.body.total_quantity : existing.total_quantity;
    const nextMaint =
      req.body.maintenance_quantity !== undefined
        ? req.body.maintenance_quantity
        : existing.maintenance_quantity;

    if (nextMaint > nextTotal) {
      cleanupFilePath(req.file?.path);
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'maintenance_quantity must be between 0 and total_quantity',
      });
    }

    const nextStatus = req.body.status !== undefined ? req.body.status : existing.status;
    const conflictMsg = await checkInstrumentFutureConflicts({
      id,
      nextUsable: nextTotal - nextMaint,
      nextStatus,
    });
    if (conflictMsg) {
      cleanupFilePath(req.file?.path);
      return sendError(res, { statusCode: HTTP_STATUS.CONFLICT, message: conflictMsg });
    }

    const updates = {};
    for (const field of ['name', 'category', 'description', 'image_url', 'total_quantity', 'maintenance_quantity', 'status']) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }
    if (req.body.price !== undefined) {
      updates.price = Number(req.body.price.toFixed(2));
    }
    if (req.file) {
      updates.image_url = `/${UPLOAD_DIRS.ROOT}/${UPLOAD_DIRS.INSTRUMENTS}/${req.file.filename}`;
    }

    const updated = await Instrument.updateInstrument(id, updates);

    if (updates.image_url !== undefined && existing.image_url && existing.image_url !== updates.image_url) {
      deleteStoredImage(existing.image_url);
    }

    return sendSuccess(res, { message: 'Instrument updated successfully', data: updated });
  } catch (error) {
    cleanupFilePath(req.file?.path);
    console.error('admin updateInstrument error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update instrument',
    });
  }
};

const adjustInstrumentStock = async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await Instrument.findById(id);
    if (!existing) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Instrument not found' });
    }

    let nextTotal = existing.total_quantity;
    if (req.body.add_quantity !== undefined) {
      nextTotal = existing.total_quantity + req.body.add_quantity;
    } else if (req.body.total_quantity !== undefined) {
      nextTotal = req.body.total_quantity;
    }

    const nextMaint =
      req.body.maintenance_quantity !== undefined
        ? req.body.maintenance_quantity
        : existing.maintenance_quantity;

    if (nextTotal < 0) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'Resulting total_quantity cannot be negative',
      });
    }
    if (nextMaint > nextTotal) {
      return sendError(res, {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        message: 'maintenance_quantity must be between 0 and total_quantity',
      });
    }

    const conflictMsg = await checkInstrumentFutureConflicts({
      id,
      nextUsable: nextTotal - nextMaint,
      nextStatus: existing.status,
    });
    if (conflictMsg) {
      return sendError(res, { statusCode: HTTP_STATUS.CONFLICT, message: conflictMsg });
    }

    const updated = await Instrument.updateInstrument(id, {
      total_quantity: nextTotal,
      maintenance_quantity: nextMaint,
    });

    return sendSuccess(res, { message: 'Instrument stock updated successfully', data: updated });
  } catch (error) {
    console.error('admin adjustInstrumentStock error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to adjust instrument stock',
    });
  }
};

const deleteInstrument = async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await Instrument.findById(id);
    if (!existing) {
      return sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'Instrument not found' });
    }

    if (await Instrument.hasBookings(id)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Cannot delete instrument referenced in bookings. Set status to inactive instead.',
      });
    }

    await Instrument.deleteInstrument(id);
    deleteStoredImage(existing.image_url);
    return sendSuccess(res, { message: 'Instrument deleted successfully' });
  } catch (error) {
    console.error('admin deleteInstrument error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to delete instrument',
    });
  }
};

module.exports = {
  listInstruments,
  getInstrument,
  createInstrument,
  updateInstrument,
  adjustInstrumentStock,
  deleteInstrument,
};
