const crypto = require('crypto');
const {
  ROOM_PRICING_MODES,
  NIGHT_SLOT_START_HOUR,
  MIN_BOOKING_HOUR,
  MAX_BOOKING_END_HOUR,
  DEFAULT_STUDIO_TIMEZONE,
  DEFAULT_OPENING_HOUR,
  DEFAULT_CLOSING_HOUR,
} = require('../config/constants');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^(\d{2}):00(?::00)?$/;

let runtimeStudioConfig = {
  studio_timezone: null,
  opening_hour: DEFAULT_OPENING_HOUR,
  closing_hour: DEFAULT_CLOSING_HOUR,
};

const isValidTimeZone = (tz) => {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
};

const setRuntimeStudioConfig = ({ studio_timezone, opening_hour, closing_hour } = {}) => {
  if (studio_timezone && isValidTimeZone(studio_timezone)) {
    runtimeStudioConfig.studio_timezone = studio_timezone.trim();
  }
  if (Number.isInteger(opening_hour) && opening_hour >= MIN_BOOKING_HOUR && opening_hour < MAX_BOOKING_END_HOUR) {
    runtimeStudioConfig.opening_hour = opening_hour;
  }
  if (Number.isInteger(closing_hour) && closing_hour > MIN_BOOKING_HOUR && closing_hour <= MAX_BOOKING_END_HOUR) {
    runtimeStudioConfig.closing_hour = closing_hour;
  }
};

const getRuntimeStudioHours = () => ({
  opening_hour: runtimeStudioConfig.opening_hour,
  closing_hour: runtimeStudioConfig.closing_hour,
});

const slugify = (text) =>
  String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const getStudioTimeZone = () => {
  const tz = (
    runtimeStudioConfig.studio_timezone ||
    process.env.STUDIO_TIMEZONE ||
    DEFAULT_STUDIO_TIMEZONE
  ).trim();
  if (!isValidTimeZone(tz)) {
    throw new Error(`Invalid STUDIO_TIMEZONE configured: "${tz}"`);
  }
  return tz;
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
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
};

const getStudioTodayDate = (referenceDate = new Date()) => getStudioNowParts(referenceDate).date;

const getStudioCurrentHour = (referenceDate = new Date()) => getStudioNowParts(referenceDate).hour;

const getStudioUtcOffsetSql = (referenceDate = new Date(), timeZone = getStudioTimeZone()) => {
  const tzPart = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'shortOffset',
  })
    .formatToParts(referenceDate)
    .find((p) => p.type === 'timeZoneName')?.value;

  const match = tzPart && tzPart.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
  if (!match) return '+00:00';
  const sign = match[1];
  const hrs = String(Number(match[2])).padStart(2, '0');
  const mins = match[3] ? match[3] : '00';
  return `${sign}${hrs}:${mins}`;
};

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

const parseBookingSlot = ({
  booking_date,
  start_time,
  end_time,
  allowPast = false,
  openingHour = null,
  closingHour = null,
}) => {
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

  if (openingHour !== null && startHour < openingHour) {
    return { error: `Bookings cannot start before opening hour (${formatHourTime(openingHour).slice(0, 5)})` };
  }
  if (closingHour !== null && endHour > closingHour) {
    return { error: `Bookings cannot end after closing hour (${formatHourTime(closingHour).slice(0, 5)})` };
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

const splitSlotDayNightHours = ({ bookingDate, startHour, endHour }) => {
  const [y, m, d] = bookingDate.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const totalHours = Math.max(endHour - startHour, 0);

  if (isWeekend) {
    return { dayHours: 0, nightHours: totalHours };
  }

  let dayHours = 0;
  let nightHours = 0;
  for (let h = startHour; h < endHour; h += 1) {
    if (h < NIGHT_SLOT_START_HOUR) {
      dayHours += 1;
    } else {
      nightHours += 1;
    }
  }
  return { dayHours, nightHours };
};

const generateBookingCode = (bookingDate) => {
  const compactDate = bookingDate.replace(/-/g, '');
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `BB-${compactDate}-${suffix}`;
};

module.exports = {
  slugify,
  isValidTimeZone,
  setRuntimeStudioConfig,
  getRuntimeStudioHours,
  getStudioTimeZone,
  getStudioNowParts,
  getStudioTodayDate,
  getStudioCurrentHour,
  getStudioUtcOffsetSql,
  hasSlotStartedOrPassed,
  isValidCalendarDate,
  parseWholeHour,
  formatHourTime,
  parseBookingSlot,
  calculateRoomPrice,
  splitSlotDayNightHours,
  generateBookingCode,
};
