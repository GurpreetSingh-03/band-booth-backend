const crypto = require('crypto');
const {
  ROOM_PRICING_MODES,
  NIGHT_SLOT_START_HOUR,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
  DEFAULT_STUDIO_TIMEZONE,
} = require('../config/constants');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^(\d{2}):00(?::00)?$/;

const slugify = (text) =>
  String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const getStudioTimeZone = () => {
  const tz = (process.env.STUDIO_TIMEZONE || DEFAULT_STUDIO_TIMEZONE).trim();
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    throw new Error(`Invalid STUDIO_TIMEZONE configured: "${tz}"`);
  }
};

const getStudioNowParts = (referenceDate = new Date(), timeZone = getStudioTimeZone()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(referenceDate).map(({ type, value }) => [type, value])
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
};

const getStudioTodayDate = (referenceDate = new Date()) => getStudioNowParts(referenceDate).date;

const getStudioCurrentHour = (referenceDate = new Date()) => getStudioNowParts(referenceDate).hour;

const hasSlotStartedOrPassed = (bookingDate, startHour, referenceDate = new Date()) => {
  const now = getStudioNowParts(referenceDate);
  if (bookingDate < now.date) return true;
  if (bookingDate === now.date && startHour <= now.hour) return true;
  return false;
};

const isValidCalendarDate = (dateStr) => {
  if (!DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

const parseWholeHour = (timeStr) => {
  if (typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(TIME_REGEX);
  if (!match) return null;
  const hour = Number(match[1]);
  if (!Number.isInteger(hour) || hour < MIN_BOOKING_HOUR || hour > MAX_BOOKING_END_HOUR) return null;
  return hour;
};

const formatHourTime = (hour) => `${String(hour).padStart(2, '0')}:00:00`;

const parseBookingSlot = ({ booking_date, start_time, end_time, allowPast = false }) => {
  const dateStr = typeof booking_date === 'string' ? booking_date.trim() : '';
  if (!isValidCalendarDate(dateStr)) {
    return { error: 'Valid booking_date (YYYY-MM-DD) is required' };
  }

  const startHour = parseWholeHour(start_time);
  const endHour = parseWholeHour(end_time);

  if (startHour === null || startHour >= MAX_BOOKING_END_HOUR) {
    return { error: 'Valid whole-hour start_time (e.g. 10:00) is required' };
  }
  if (endHour === null || endHour <= MIN_BOOKING_HOUR || endHour > MAX_BOOKING_END_HOUR) {
    return { error: 'Valid whole-hour end_time (e.g. 12:00) is required' };
  }
  if (endHour <= startHour) {
    return { error: 'end_time must be at least 1 hour after start_time' };
  }

  if (!allowPast) {
    const now = getStudioNowParts();
    if (dateStr < now.date) {
      return { error: 'Cannot book a date in the past' };
    }
    if (dateStr === now.date && startHour <= now.hour) {
      return { error: 'Cannot book a time slot that has already started or passed' };
    }
  }

  return {
    bookingDate: dateStr,
    startTime: formatHourTime(startHour),
    endTime: formatHourTime(endHour),
    startHour,
    endHour,
    durationHours: endHour - startHour,
  };
};

const calculateRoomPrice = ({ room, bookingDate, startHour, endHour, durationHours }) => {
  if (room.pricing_mode === ROOM_PRICING_MODES.HOURLY && room.hourly_rate !== null) {
    return Number((Number(room.hourly_rate) * durationHours).toFixed(2));
  }

  const [y, m, d] = bookingDate.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isNightSlot = startHour >= NIGHT_SLOT_START_HOUR || endHour > NIGHT_SLOT_START_HOUR;

  const price = isWeekend || isNightSlot ? room.night_weekend_price : room.day_price;
  return Number(Number(price).toFixed(2));
};

const generateBookingCode = (bookingDate) => {
  const compactDate = bookingDate.replace(/-/g, '');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BB-${compactDate}-${suffix}`;
};

module.exports = {
  slugify,
  getStudioTimeZone,
  getStudioNowParts,
  getStudioTodayDate,
  getStudioCurrentHour,
  hasSlotStartedOrPassed,
  isValidCalendarDate,
  parseWholeHour,
  formatHourTime,
  parseBookingSlot,
  calculateRoomPrice,
  generateBookingCode,
};
