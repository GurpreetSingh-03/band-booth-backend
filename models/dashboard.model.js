const { pool } = require('../config/db');
const {
  ROLES,
  USER_STATUSES,
  ROOM_STATUSES,
  INSTRUMENT_STATUSES,
  BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  REVENUE_BOOKING_STATUSES,
  BOOKING_CANCELLATION_ACTORS,
  NIGHT_SLOT_START_HOUR,
  MAX_ANALYTICS_RANGE_DAYS,
  HTTP_STATUS,
} = require('../config/constants');
const {
  getStudioTimeZone,
  getStudioNowParts,
  getStudioUtcOffsetSql,
  splitSlotDayNightHours,
} = require('../utils/booking');
const Booking = require('./booking.model');
const Setting = require('./setting.model');

const { BookingConflictError } = Booking;

const OCCUPANCY_BOOKING_STATUSES = [
  BOOKING_STATUSES.PENDING,
  BOOKING_STATUSES.CONFIRMED,
  BOOKING_STATUSES.COMPLETED,
];

const WEEKDAY_ORDER = [
  { dow: 2, key: 'mon', label: 'Monday' },
  { dow: 3, key: 'tue', label: 'Tuesday' },
  { dow: 4, key: 'wed', label: 'Wednesday' },
  { dow: 5, key: 'thu', label: 'Thursday' },
  { dow: 6, key: 'fri', label: 'Friday' },
  { dow: 7, key: 'sat', label: 'Saturday' },
  { dow: 1, key: 'sun', label: 'Sunday' },
];

const DAY_OF_WEEK_SQL_MAP = {
  '0': 1,
  sun: 1,
  sunday: 1,
  '1': 2,
  mon: 2,
  monday: 2,
  '2': 3,
  tue: 3,
  tuesday: 3,
  '3': 4,
  wed: 4,
  wednesday: 4,
  '4': 5,
  thu: 5,
  thursday: 5,
  '5': 6,
  fri: 6,
  friday: 6,
  '6': 7,
  sat: 7,
  saturday: 7,
};

const shiftDate = (dateStr, offsetDays) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

const listDatesBetween = (fromDate, toDate) => {
  const dates = [];
  let cursor = fromDate;
  while (cursor <= toDate) {
    dates.push(cursor);
    cursor = shiftDate(cursor, 1);
  }
  return dates;
};

const resolveDateRange = ({ fromDate = null, toDate = null, defaultDays = 30 } = {}) => {
  const studioToday = getStudioNowParts().date;
  const resolvedTo = toDate || studioToday;
  const resolvedFrom = fromDate || shiftDate(resolvedTo, -(defaultDays - 1));

  if (resolvedFrom > resolvedTo) {
    throw new BookingConflictError(
      'from_date must be less than or equal to to_date',
      HTTP_STATUS.BAD_REQUEST
    );
  }

  const diffDays = Math.round((Date.parse(resolvedTo) - Date.parse(resolvedFrom)) / 86_400_000) + 1;
  if (diffDays > MAX_ANALYTICS_RANGE_DAYS) {
    throw new BookingConflictError(
      `Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days`,
      HTTP_STATUS.BAD_REQUEST
    );
  }

  return { resolvedFrom, resolvedTo, diffDays };
};

const ensureRoomExistsIfProvided = async (roomId) => {
  if (roomId === null || roomId === undefined) return null;
  const [rows] = await pool.query('SELECT id, name, status FROM rooms WHERE id = ? LIMIT 1', [roomId]);
  if (!rows[0]) {
    throw new BookingConflictError('Room not found', HTTP_STATUS.NOT_FOUND);
  }
  return rows[0];
};

const getOverview = async () => {
  await Booking.autoCompletePastBookings();

  const studioTimeZone = getStudioTimeZone();
  const now = getStudioNowParts();
  const studioToday = now.date;
  const currentTime = now.time;
  const monthStart = `${studioToday.slice(0, 7)}-01`;
  const tzOffsetSql = getStudioUtcOffsetSql();

  const [
    [bookingStats],
    [todayBookings],
    [userStats],
    [roomStats],
    [instrumentStats],
    [recentBookings],
    [recentActivity],
  ] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) AS total_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS pending_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS confirmed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS completed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS cancelled_bookings,
         SUM(CASE WHEN booking_date = ? AND status IN (?) THEN 1 ELSE 0 END) AS today_active_bookings,
         SUM(
           CASE
             WHEN status IN (?) AND (booking_date > ? OR (booking_date = ? AND end_time > ?))
             THEN 1 ELSE 0
           END
         ) AS upcoming_bookings,
         SUM(CASE WHEN DATE(CONVERT_TZ(created_at, '+00:00', ?)) = ? THEN 1 ELSE 0 END) AS bookings_created_today,
         COALESCE(SUM(CASE WHEN status IN (?) THEN duration_hours ELSE 0 END), 0) AS total_hours_booked,
         COALESCE(SUM(CASE WHEN status = ? THEN total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(CASE WHEN status IN (?) THEN total_price ELSE 0 END), 0) AS upcoming_booked_value,
         COALESCE(SUM(CASE WHEN status IN (?) THEN total_price ELSE 0 END), 0) AS booked_value_total,
         COALESCE(SUM(paid_amount), 0) AS total_paid,
         COALESCE(SUM(refunded_amount), 0) AS refunded_total,
         COALESCE(SUM(paid_amount - refunded_amount), 0) AS collected_revenue,
         COALESCE(SUM(CASE WHEN booking_date = ? AND status IN (?) THEN total_price ELSE 0 END), 0) AS today_booked_value,
         COALESCE(SUM(CASE WHEN booking_date = ? THEN (paid_amount - refunded_amount) ELSE 0 END), 0) AS today_collected_revenue,
         COALESCE(SUM(CASE WHEN booking_date >= ? AND booking_date <= ? AND status = ? THEN total_price ELSE 0 END), 0) AS month_earned_value,
         COALESCE(SUM(CASE WHEN booking_date >= ? AND booking_date <= ? AND status IN (?) THEN total_price ELSE 0 END), 0) AS month_booked_value,
         COALESCE(SUM(CASE WHEN booking_date >= ? AND booking_date <= ? THEN (paid_amount - refunded_amount) ELSE 0 END), 0) AS month_collected_revenue
       FROM bookings`,
      [
        BOOKING_STATUSES.PENDING,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CANCELLED,
        studioToday,
        ACTIVE_BOOKING_STATUSES,
        ACTIVE_BOOKING_STATUSES,
        studioToday,
        studioToday,
        currentTime,
        tzOffsetSql,
        studioToday,
        REVENUE_BOOKING_STATUSES,
        BOOKING_STATUSES.COMPLETED,
        ACTIVE_BOOKING_STATUSES,
        REVENUE_BOOKING_STATUSES,
        studioToday,
        REVENUE_BOOKING_STATUSES,
        studioToday,
        monthStart,
        studioToday,
        BOOKING_STATUSES.COMPLETED,
        monthStart,
        studioToday,
        REVENUE_BOOKING_STATUSES,
        monthStart,
        studioToday,
      ]
    ),
    pool.query(
      `SELECT
         b.id, b.booking_code, b.booking_source, b.room_id,
         COALESCE(r.name, b.room_name_snapshot) AS room_name,
         b.user_id,
         COALESCE(u.email, b.customer_email, b.user_email_snapshot) AS user_email,
         b.customer_name,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time, b.end_time, b.duration_hours,
         b.total_price, b.payment_status, b.paid_amount, b.refunded_amount,
         b.status, b.notes
       FROM bookings b
       LEFT JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users u ON u.id = b.user_id
       WHERE b.booking_date = ? AND b.status IN (?)
       ORDER BY b.start_time ASC, b.room_id ASC`,
      [studioToday, ACTIVE_BOOKING_STATUSES]
    ),
    pool.query(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS active_users,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS suspended_users,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS archived_users,
         SUM(CASE WHEN is_verified = 1 THEN 1 ELSE 0 END) AS verified_users
       FROM users
       WHERE role = ?`,
      [
        USER_STATUSES.ACTIVE,
        USER_STATUSES.SUSPENDED,
        USER_STATUSES.ARCHIVED,
        ROLES.USER,
      ]
    ),
    pool.query(
      `SELECT
         COUNT(*) AS total_rooms,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS active_rooms,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS maintenance_rooms,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS inactive_rooms
       FROM rooms`,
      [ROOM_STATUSES.ACTIVE, ROOM_STATUSES.MAINTENANCE, ROOM_STATUSES.INACTIVE]
    ),
    pool.query(
      `SELECT
         COUNT(*) AS total_types,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS active_types,
         COALESCE(SUM(total_quantity), 0) AS total_units,
         COALESCE(SUM(maintenance_quantity), 0) AS maintenance_units,
         COALESCE(SUM(GREATEST(total_quantity - maintenance_quantity, 0)), 0) AS usable_units,
         SUM(CASE WHEN status = ? AND (total_quantity - maintenance_quantity) <= 0 THEN 1 ELSE 0 END) AS out_of_stock_types
       FROM instruments`,
      [INSTRUMENT_STATUSES.ACTIVE, INSTRUMENT_STATUSES.ACTIVE]
    ),
    pool.query(
      `SELECT
         b.id, b.booking_code, b.booking_source, b.room_id,
         COALESCE(r.name, b.room_name_snapshot) AS room_name,
         b.user_id,
         COALESCE(u.email, b.customer_email, b.user_email_snapshot) AS user_email,
         b.customer_name,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time, b.end_time, b.duration_hours,
         b.total_price, b.payment_status, b.paid_amount, b.refunded_amount,
         b.status, b.created_at
       FROM bookings b
       LEFT JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users u ON u.id = b.user_id
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT 5`
    ),
    pool.query(
      `SELECT
         l.id,
         l.booking_id,
         b.booking_code,
         COALESCE(r.name, b.room_name_snapshot) AS room_name,
         l.from_status,
         l.to_status,
         l.changed_by_user_id,
         actor.email AS changed_by_email,
         l.changed_by_role,
         l.reason,
         l.metadata,
         l.created_at
       FROM booking_status_logs l
       JOIN bookings b ON b.id = l.booking_id
       LEFT JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users actor ON actor.id = l.changed_by_user_id
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT 10`
    ),
  ]);

  const b = bookingStats[0];
  const u = userStats[0];
  const r = roomStats[0];
  const i = instrumentStats[0];

  const totalBookings = Number(b.total_bookings || 0);
  const cancelledBookings = Number(b.cancelled_bookings || 0);
  const cancellationRate =
    totalBookings > 0 ? Number(((cancelledBookings / totalBookings) * 100).toFixed(2)) : 0;

  const activeNow = [];
  const upcomingToday = [];
  for (const row of todayBookings) {
    const formatted = {
      ...row,
      total_price: Number(row.total_price),
      paid_amount: Number(row.paid_amount || 0),
      refunded_amount: Number(row.refunded_amount || 0),
    };
    if (row.start_time <= currentTime && row.end_time > currentTime) {
      activeNow.push(formatted);
    } else if (row.start_time > currentTime) {
      upcomingToday.push(formatted);
    }
  }

  return {
    studio_clock: {
      timezone: studioTimeZone,
      date: studioToday,
      current_hour: now.hour,
      current_time: currentTime,
    },
    bookings: {
      total: totalBookings,
      pending: Number(b.pending_bookings || 0),
      confirmed: Number(b.confirmed_bookings || 0),
      completed: Number(b.completed_bookings || 0),
      cancelled: cancelledBookings,
      today_active: Number(b.today_active_bookings || 0),
      upcoming: Number(b.upcoming_bookings || 0),
      created_today: Number(b.bookings_created_today || 0),
      total_hours_booked: Number(b.total_hours_booked || 0),
      cancellation_rate_percent: cancellationRate,
    },
    revenue: {
      total: Number(Number(b.booked_value_total || 0).toFixed(2)),
      earned_value: Number(Number(b.earned_value || 0).toFixed(2)),
      upcoming_booked_value: Number(Number(b.upcoming_booked_value || 0).toFixed(2)),
      booked_value_total: Number(Number(b.booked_value_total || 0).toFixed(2)),
      collected_revenue: Number(Number(b.collected_revenue || 0).toFixed(2)),
      total_paid: Number(Number(b.total_paid || 0).toFixed(2)),
      refunded_total: Number(Number(b.refunded_total || 0).toFixed(2)),
      today: Number(Number(b.today_booked_value || 0).toFixed(2)),
      today_booked_value: Number(Number(b.today_booked_value || 0).toFixed(2)),
      today_collected_revenue: Number(Number(b.today_collected_revenue || 0).toFixed(2)),
      this_month: Number(Number(b.month_booked_value || 0).toFixed(2)),
      month_earned_value: Number(Number(b.month_earned_value || 0).toFixed(2)),
      month_booked_value: Number(Number(b.month_booked_value || 0).toFixed(2)),
      month_collected_revenue: Number(Number(b.month_collected_revenue || 0).toFixed(2)),
    },
    users: {
      total: Number(u.total_users || 0),
      active: Number(u.active_users || 0),
      suspended: Number(u.suspended_users || 0),
      archived: Number(u.archived_users || 0),
      verified: Number(u.verified_users || 0),
    },
    rooms: {
      total: Number(r.total_rooms || 0),
      active: Number(r.active_rooms || 0),
      maintenance: Number(r.maintenance_rooms || 0),
      inactive: Number(r.inactive_rooms || 0),
    },
    instruments: {
      total_types: Number(i.total_types || 0),
      active_types: Number(i.active_types || 0),
      total_units: Number(i.total_units || 0),
      maintenance_units: Number(i.maintenance_units || 0),
      usable_units: Number(i.usable_units || 0),
      out_of_stock_types: Number(i.out_of_stock_types || 0),
    },
    live_today: {
      active_now: activeNow,
      upcoming_today: upcomingToday,
    },
    recent_bookings: recentBookings.map((row) => ({
      ...row,
      total_price: Number(row.total_price),
      paid_amount: Number(row.paid_amount || 0),
      refunded_amount: Number(row.refunded_amount || 0),
    })),
    recent_activity: recentActivity.map((log) => ({
      id: log.id,
      booking_id: log.booking_id,
      booking_code: log.booking_code,
      room_name: log.room_name,
      from_status: log.from_status,
      to_status: log.to_status,
      changed_by_user_id: log.changed_by_user_id,
      changed_by_email: log.changed_by_email || null,
      changed_by_role: log.changed_by_role,
      reason: log.reason,
      metadata:
        typeof log.metadata === 'string' ? JSON.parse(log.metadata) : log.metadata || null,
      created_at: log.created_at,
    })),
  };
};

const buildAnalyticsBookingConditions = ({
  resolvedFrom,
  resolvedTo,
  roomId = null,
  userId = null,
  instrumentId = null,
  dayOfWeek = null,
  pricingMode = null,
  bookingSource = null,
}) => {
  const conditions = ['b.booking_date >= ?', 'b.booking_date <= ?'];
  const params = [resolvedFrom, resolvedTo];

  if (roomId !== null && roomId !== undefined) {
    conditions.push('b.room_id = ?');
    params.push(roomId);
  }
  if (userId !== null && userId !== undefined) {
    conditions.push('b.user_id = ?');
    params.push(userId);
  }
  if (bookingSource) {
    conditions.push('b.booking_source = ?');
    params.push(bookingSource);
  }
  if (dayOfWeek !== null && dayOfWeek !== undefined && dayOfWeek !== '') {
    const sqlDow = DAY_OF_WEEK_SQL_MAP[String(dayOfWeek).toLowerCase()];
    if (sqlDow) {
      conditions.push('DAYOFWEEK(b.booking_date) = ?');
      params.push(sqlDow);
    }
  }
  if (pricingMode) {
    conditions.push('EXISTS (SELECT 1 FROM rooms rf WHERE rf.id = b.room_id AND rf.pricing_mode = ?)');
    params.push(pricingMode);
  }
  if (instrumentId !== null && instrumentId !== undefined) {
    conditions.push(
      'EXISTS (SELECT 1 FROM booking_instruments bi_f WHERE bi_f.booking_id = b.id AND bi_f.instrument_id = ?)'
    );
    params.push(instrumentId);
  }

  return { whereSql: conditions.join(' AND '), params };
};

const getAnalytics = async ({
  fromDate = null,
  toDate = null,
  roomId = null,
  userId = null,
  instrumentId = null,
  dayOfWeek = null,
  pricingMode = null,
  bookingSource = null,
} = {}) => {
  await Booking.autoCompletePastBookings();
  await ensureRoomExistsIfProvided(roomId);
  const { resolvedFrom, resolvedTo } = resolveDateRange({ fromDate, toDate, defaultDays: 30 });

  const { whereSql, params } = buildAnalyticsBookingConditions({
    resolvedFrom,
    resolvedTo,
    roomId,
    userId,
    instrumentId,
    dayOfWeek,
    pricingMode,
    bookingSource,
  });

  const extraBookingConditions = [];
  const extraBookingParams = [];
  if (userId !== null && userId !== undefined) {
    extraBookingConditions.push('AND b.user_id = ?');
    extraBookingParams.push(userId);
  }
  if (bookingSource) {
    extraBookingConditions.push('AND b.booking_source = ?');
    extraBookingParams.push(bookingSource);
  }
  if (dayOfWeek !== null && dayOfWeek !== undefined && dayOfWeek !== '') {
    const sqlDow = DAY_OF_WEEK_SQL_MAP[String(dayOfWeek).toLowerCase()];
    if (sqlDow) {
      extraBookingConditions.push('AND DAYOFWEEK(b.booking_date) = ?');
      extraBookingParams.push(sqlDow);
    }
  }
  if (instrumentId !== null && instrumentId !== undefined) {
    extraBookingConditions.push(
      'AND EXISTS (SELECT 1 FROM booking_instruments bi_f WHERE bi_f.booking_id = b.id AND bi_f.instrument_id = ?)'
    );
    extraBookingParams.push(instrumentId);
  }
  const extraSql = extraBookingConditions.join(' ');

  const roomFilterParts = [];
  const roomFilterParams = [];
  if (roomId !== null && roomId !== undefined) {
    roomFilterParts.push('r.id = ?');
    roomFilterParams.push(roomId);
  }
  if (pricingMode) {
    roomFilterParts.push('r.pricing_mode = ?');
    roomFilterParams.push(pricingMode);
  }
  const roomWhereSql = roomFilterParts.length > 0 ? `WHERE ${roomFilterParts.join(' AND ')}` : '';

  const [
    [dailyRows],
    [roomRows],
    [slotRows],
    [instrumentRows],
    [customerRows],
    [summaryRows],
  ] = await Promise.all([
    pool.query(
      `SELECT
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS date,
         SUM(CASE WHEN b.status IN (?) THEN 1 ELSE 0 END) AS bookings_count,
         SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS completed_count,
         SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS confirmed_count,
         SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS cancelled_count,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.duration_hours ELSE 0 END), 0) AS hours_booked,
         COALESCE(SUM(CASE WHEN b.status = ? THEN b.total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS upcoming_booked_value,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS revenue,
         COALESCE(SUM(b.paid_amount - b.refunded_amount), 0) AS collected_revenue
       FROM bookings b
       WHERE ${whereSql}
       GROUP BY DATE_FORMAT(b.booking_date, '%Y-%m-%d')
       ORDER BY date ASC`,
      [
        REVENUE_BOOKING_STATUSES,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.CANCELLED,
        REVENUE_BOOKING_STATUSES,
        BOOKING_STATUSES.COMPLETED,
        ACTIVE_BOOKING_STATUSES,
        REVENUE_BOOKING_STATUSES,
        ...params,
      ]
    ),
    pool.query(
      `SELECT
         r.id AS room_id,
         r.name AS room_name,
         r.pricing_mode,
         r.status,
         COUNT(b.id) AS bookings_count,
         COALESCE(SUM(b.duration_hours), 0) AS hours_booked,
         COALESCE(SUM(CASE WHEN b.status = ? THEN b.total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(b.total_price), 0) AS revenue,
         COALESCE(SUM(b.paid_amount - b.refunded_amount), 0) AS collected_revenue
       FROM rooms r
       LEFT JOIN bookings b ON b.room_id = r.id
         AND b.booking_date >= ?
         AND b.booking_date <= ?
         AND b.status IN (?)
         ${extraSql}
       ${roomWhereSql}
       GROUP BY r.id, r.name, r.pricing_mode, r.status
       ORDER BY revenue DESC, bookings_count DESC, r.id ASC`,
      [
        BOOKING_STATUSES.COMPLETED,
        resolvedFrom,
        resolvedTo,
        REVENUE_BOOKING_STATUSES,
        ...extraBookingParams,
        ...roomFilterParams,
      ]
    ),
    pool.query(
      `SELECT
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time,
         b.end_time,
         b.duration_hours,
         b.total_price
       FROM bookings b
       WHERE ${whereSql} AND b.status IN (?)`,
      [...params, REVENUE_BOOKING_STATUSES]
    ),
    pool.query(
      `SELECT
         i.id AS instrument_id,
         i.name,
         i.category,
         i.total_quantity,
         i.maintenance_quantity,
         COALESCE(booked.bookings_count, 0) AS bookings_count,
         COALESCE(booked.total_units_booked, 0) AS total_units_booked
       FROM instruments i
       LEFT JOIN (
         SELECT
           bi.instrument_id,
           COUNT(DISTINCT b.id) AS bookings_count,
           SUM(bi.quantity) AS total_units_booked
         FROM booking_instruments bi
         INNER JOIN bookings b ON b.id = bi.booking_id
         WHERE ${whereSql}
           AND b.status IN (?)
         GROUP BY bi.instrument_id
       ) booked ON booked.instrument_id = i.id
       ${instrumentId !== null && instrumentId !== undefined ? 'WHERE i.id = ?' : ''}
       ORDER BY total_units_booked DESC, bookings_count DESC, i.name ASC`,
      instrumentId !== null && instrumentId !== undefined
        ? [...params, REVENUE_BOOKING_STATUSES, instrumentId]
        : [...params, REVENUE_BOOKING_STATUSES]
    ),
    pool.query(
      `SELECT
         u.id AS user_id,
         u.email,
         u.status,
         COUNT(b.id) AS bookings_count,
         COALESCE(SUM(b.duration_hours), 0) AS total_hours,
         COALESCE(SUM(CASE WHEN b.status = ? THEN b.total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(b.total_price), 0) AS total_spent,
         COALESCE(SUM(b.paid_amount - b.refunded_amount), 0) AS collected_revenue
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       WHERE ${whereSql}
         AND b.user_id IS NOT NULL
         AND u.role = ?
         AND b.status IN (?)
       GROUP BY u.id, u.email, u.status
       ORDER BY total_spent DESC, bookings_count DESC
       LIMIT 10`,
      [BOOKING_STATUSES.COMPLETED, ...params, ROLES.USER, REVENUE_BOOKING_STATUSES]
    ),
    pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN b.status = ? THEN b.total_price ELSE 0 END), 0) AS earned_value,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS upcoming_booked_value,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS booked_value_total,
         COALESCE(SUM(b.paid_amount - b.refunded_amount), 0) AS collected_revenue,
         COALESCE(SUM(b.refunded_amount), 0) AS refunded_total
       FROM bookings b
       WHERE ${whereSql}`,
      [
        BOOKING_STATUSES.COMPLETED,
        ACTIVE_BOOKING_STATUSES,
        REVENUE_BOOKING_STATUSES,
        ...params,
      ]
    ),
  ]);

  const dailyMap = new Map(dailyRows.map((row) => [row.date, row]));
  const dailyTrend = listDatesBetween(resolvedFrom, resolvedTo).map((dateStr) => {
    const row = dailyMap.get(dateStr);
    return {
      date: dateStr,
      bookings_count: Number(row?.bookings_count || 0),
      completed_count: Number(row?.completed_count || 0),
      confirmed_count: Number(row?.confirmed_count || 0),
      cancelled_count: Number(row?.cancelled_count || 0),
      hours_booked: Number(row?.hours_booked || 0),
      earned_value: Number(Number(row?.earned_value || 0).toFixed(2)),
      upcoming_booked_value: Number(Number(row?.upcoming_booked_value || 0).toFixed(2)),
      revenue: Number(Number(row?.revenue || 0).toFixed(2)),
      collected_revenue: Number(Number(row?.collected_revenue || 0).toFixed(2)),
    };
  });

  const totalBookingsRange = roomRows.reduce((s, r) => s + Number(r.bookings_count || 0), 0);
  const totalRevenueRange = roomRows.reduce((s, r) => s + Number(r.revenue || 0), 0);
  const roomPerformance = roomRows.map((r) => {
    const count = Number(r.bookings_count || 0);
    const rev = Number(Number(r.revenue || 0).toFixed(2));
    return {
      room_id: r.room_id,
      room_name: r.room_name,
      pricing_mode: r.pricing_mode,
      status: r.status,
      bookings_count: count,
      hours_booked: Number(r.hours_booked || 0),
      earned_value: Number(Number(r.earned_value || 0).toFixed(2)),
      revenue: rev,
      collected_revenue: Number(Number(r.collected_revenue || 0).toFixed(2)),
      bookings_share_percent:
        totalBookingsRange > 0 ? Number(((count / totalBookingsRange) * 100).toFixed(1)) : 0,
      revenue_share_percent:
        totalRevenueRange > 0 ? Number(((rev / totalRevenueRange) * 100).toFixed(1)) : 0,
    };
  });

  // True hour-by-hour Day vs Night/Weekend split + Peak Hours (both bookings_count and booked_hours)
  const dayStats = { bookings_count: 0, hours_booked: 0, revenue: 0 };
  const nightStats = { bookings_count: 0, hours_booked: 0, revenue: 0 };
  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    bookings_count: 0,
    booked_hours: 0,
  }));

  for (const row of slotRows) {
    const startH = Number(String(row.start_time).slice(0, 2));
    const endH = Number(String(row.end_time).slice(0, 2));
    const totalHours = Math.max(Number(row.duration_hours || endH - startH), 0);
    const totalPrice = Number(row.total_price || 0);

    const { dayHours, nightHours } = splitSlotDayNightHours({
      bookingDate: row.booking_date,
      startHour: startH,
      endHour: endH,
    });

    if (dayHours > 0) {
      dayStats.bookings_count += 1;
      dayStats.hours_booked += dayHours;
      if (totalHours > 0) {
        dayStats.revenue += totalPrice * (dayHours / totalHours);
      }
    }
    if (nightHours > 0) {
      nightStats.bookings_count += 1;
      nightStats.hours_booked += nightHours;
      if (totalHours > 0) {
        nightStats.revenue += totalPrice * (nightHours / totalHours);
      }
    }

    for (let h = startH; h < endH && h < 24; h += 1) {
      hourBuckets[h].bookings_count += 1;
      hourBuckets[h].booked_hours += 1;
    }
  }

  const totalHoursSplit = dayStats.hours_booked + nightStats.hours_booked;
  const summary = summaryRows[0] || {};

  return {
    range: {
      from_date: resolvedFrom,
      to_date: resolvedTo,
      room_id: roomId,
      user_id: userId,
      instrument_id: instrumentId,
      day_of_week: dayOfWeek,
      pricing_mode: pricingMode,
      booking_source: bookingSource,
    },
    totals: {
      bookings_count: totalBookingsRange,
      hours_booked: roomPerformance.reduce((s, r) => s + r.hours_booked, 0),
      revenue: Number(totalRevenueRange.toFixed(2)),
      earned_value: Number(Number(summary.earned_value || 0).toFixed(2)),
      upcoming_booked_value: Number(Number(summary.upcoming_booked_value || 0).toFixed(2)),
      booked_value_total: Number(Number(summary.booked_value_total || 0).toFixed(2)),
      collected_revenue: Number(Number(summary.collected_revenue || 0).toFixed(2)),
      refunded_total: Number(Number(summary.refunded_total || 0).toFixed(2)),
    },
    daily_trend: dailyTrend,
    room_performance: roomPerformance,
    day_vs_night_split: [
      {
        key: 'day',
        label: `Weekday Day (until ${String(NIGHT_SLOT_START_HOUR).padStart(2, '0')}:00)`,
        bookings_count: dayStats.bookings_count,
        hours_booked: dayStats.hours_booked,
        revenue: Number(dayStats.revenue.toFixed(2)),
        share_percent:
          totalHoursSplit > 0
            ? Number(((dayStats.hours_booked / totalHoursSplit) * 100).toFixed(1))
            : 0,
      },
      {
        key: 'night_weekend',
        label: `Night (from ${String(NIGHT_SLOT_START_HOUR).padStart(2, '0')}:00) & Weekend`,
        bookings_count: nightStats.bookings_count,
        hours_booked: nightStats.hours_booked,
        revenue: Number(nightStats.revenue.toFixed(2)),
        share_percent:
          totalHoursSplit > 0
            ? Number(((nightStats.hours_booked / totalHoursSplit) * 100).toFixed(1))
            : 0,
      },
    ],
    peak_hours: hourBuckets,
    top_instruments: instrumentRows.map((inst) => ({
      instrument_id: inst.instrument_id,
      name: inst.name,
      category: inst.category,
      total_quantity: Number(inst.total_quantity || 0),
      maintenance_quantity: Number(inst.maintenance_quantity || 0),
      bookings_count: Number(inst.bookings_count || 0),
      total_units_booked: Number(inst.total_units_booked || 0),
    })),
    top_customers: customerRows.map((c) => ({
      user_id: c.user_id,
      email: c.email,
      status: c.status,
      bookings_count: Number(c.bookings_count || 0),
      total_hours: Number(c.total_hours || 0),
      earned_value: Number(Number(c.earned_value || 0).toFixed(2)),
      total_spent: Number(Number(c.total_spent || 0).toFixed(2)),
      collected_revenue: Number(Number(c.collected_revenue || 0).toFixed(2)),
    })),
  };
};

const getOccupancy = async ({ fromDate = null, toDate = null, roomId = null } = {}) => {
  await Booking.autoCompletePastBookings();
  await ensureRoomExistsIfProvided(roomId);
  const { resolvedFrom, resolvedTo, diffDays } = resolveDateRange({
    fromDate,
    toDate,
    defaultDays: 30,
  });

  const settings = await Setting.getSettingsMap();
  const openingHour = Number(settings.opening_hour);
  const closingHour = Number(settings.closing_hour);
  const dailyOpenHours = Math.max(closingHour - openingHour, 1);

  const [rooms] = await pool.query(
    `SELECT id, name, status
     FROM rooms
     ${roomId !== null ? 'WHERE id = ?' : ''}
     ORDER BY id ASC`,
    roomId !== null ? [roomId] : []
  );

  const [bookingRows] = await pool.query(
    `SELECT
       b.id,
       b.room_id,
       DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
       DAYOFWEEK(b.booking_date) AS dow,
       b.start_time,
       b.end_time,
       b.duration_hours
     FROM bookings b
     WHERE b.booking_date >= ?
       AND b.booking_date <= ?
       AND b.status IN (?)
       ${roomId !== null ? 'AND b.room_id = ?' : ''}`,
    roomId !== null
      ? [resolvedFrom, resolvedTo, OCCUPANCY_BOOKING_STATUSES, roomId]
      : [resolvedFrom, resolvedTo, OCCUPANCY_BOOKING_STATUSES]
  );

  const roomCount = rooms.length;
  const totalCapacityHours = roomCount * diffDays * dailyOpenHours;
  const perRoomMap = new Map(
    rooms.map((r) => [
      r.id,
      {
        room_id: r.id,
        room_name: r.name,
        status: r.status,
        capacity_hours: diffDays * dailyOpenHours,
        booked_hours: 0,
        in_window_hours: 0,
        bookings_count: 0,
      },
    ])
  );

  const hourlyBuckets = new Map();
  for (let h = openingHour; h < closingHour; h += 1) {
    hourlyBuckets.set(h, {
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      capacity_slots: roomCount * diffDays,
      booked_slots: 0,
    });
  }

  const weekdayDayCounts = new Map(WEEKDAY_ORDER.map((w) => [w.dow, 0]));
  for (const dateStr of listDatesBetween(resolvedFrom, resolvedTo)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const sqlDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 1;
    weekdayDayCounts.set(sqlDow, (weekdayDayCounts.get(sqlDow) || 0) + 1);
  }

  const weekdayStats = new Map(
    WEEKDAY_ORDER.map((w) => {
      const daysCount = weekdayDayCounts.get(w.dow) || 0;
      return [
        w.dow,
        {
          weekday: w.key,
          label: w.label,
          days_count: daysCount,
          capacity_hours: daysCount * roomCount * dailyOpenHours,
          booked_hours: 0,
          in_window_hours: 0,
          bookings_count: 0,
        },
      ];
    })
  );

  let totalBookedHours = 0;
  let totalInWindowHours = 0;

  for (const row of bookingRows) {
    const startH = Number(String(row.start_time).slice(0, 2));
    const endH = Number(String(row.end_time).slice(0, 2));
    const rawHours = Math.max(Number(row.duration_hours || endH - startH), 0);

    const clampedStart = Math.max(startH, openingHour);
    const clampedEnd = Math.min(endH, closingHour);
    const inWindowHours = Math.max(clampedEnd - clampedStart, 0);

    totalBookedHours += rawHours;
    totalInWindowHours += inWindowHours;

    const roomEntry = perRoomMap.get(row.room_id);
    if (roomEntry) {
      roomEntry.booked_hours += rawHours;
      roomEntry.in_window_hours += inWindowHours;
      roomEntry.bookings_count += 1;
    }

    const wdEntry = weekdayStats.get(row.dow);
    if (wdEntry) {
      wdEntry.booked_hours += rawHours;
      wdEntry.in_window_hours += inWindowHours;
      wdEntry.bookings_count += 1;
    }

    for (let h = clampedStart; h < clampedEnd; h += 1) {
      const hb = hourlyBuckets.get(h);
      if (hb) hb.booked_slots += 1;
    }
  }

  const overallOccupancyPercent =
    totalCapacityHours > 0
      ? Number(Math.min((totalInWindowHours / totalCapacityHours) * 100, 100).toFixed(2))
      : 0;

  return {
    range: {
      from_date: resolvedFrom,
      to_date: resolvedTo,
      days_count: diffDays,
      room_id: roomId,
    },
    settings_window: {
      opening_hour: openingHour,
      closing_hour: closingHour,
      daily_open_hours: dailyOpenHours,
    },
    summary: {
      rooms_count: roomCount,
      total_bookings: bookingRows.length,
      total_capacity_hours: totalCapacityHours,
      total_booked_hours: totalBookedHours,
      in_window_booked_hours: totalInWindowHours,
      overall_occupancy_percent: overallOccupancyPercent,
    },
    per_room_occupancy: Array.from(perRoomMap.values()).map((item) => ({
      room_id: item.room_id,
      room_name: item.room_name,
      status: item.status,
      capacity_hours: item.capacity_hours,
      booked_hours: item.booked_hours,
      in_window_hours: item.in_window_hours,
      bookings_count: item.bookings_count,
      occupancy_percent:
        item.capacity_hours > 0
          ? Number(Math.min((item.in_window_hours / item.capacity_hours) * 100, 100).toFixed(2))
          : 0,
    })),
    hourly_occupancy: Array.from(hourlyBuckets.values()).map((hb) => ({
      ...hb,
      occupancy_percent:
        hb.capacity_slots > 0
          ? Number(Math.min((hb.booked_slots / hb.capacity_slots) * 100, 100).toFixed(2))
          : 0,
    })),
    weekday_occupancy: Array.from(weekdayStats.values()).map((wd) => ({
      weekday: wd.weekday,
      label: wd.label,
      days_count: wd.days_count,
      capacity_hours: wd.capacity_hours,
      booked_hours: wd.booked_hours,
      in_window_hours: wd.in_window_hours,
      bookings_count: wd.bookings_count,
      occupancy_percent:
        wd.capacity_hours > 0
          ? Number(Math.min((wd.in_window_hours / wd.capacity_hours) * 100, 100).toFixed(2))
          : 0,
    })),
  };
};

const getCancellationReport = async ({ fromDate = null, toDate = null, roomId = null } = {}) => {
  await Booking.autoCompletePastBookings();
  await ensureRoomExistsIfProvided(roomId);
  const { resolvedFrom, resolvedTo, diffDays } = resolveDateRange({
    fromDate,
    toDate,
    defaultDays: 30,
  });

  const baseConditions = ['b.booking_date >= ?', 'b.booking_date <= ?'];
  const baseParams = [resolvedFrom, resolvedTo];
  if (roomId !== null) {
    baseConditions.push('b.room_id = ?');
    baseParams.push(roomId);
  }
  const baseWhere = baseConditions.join(' AND ');

  const [[totalCountRows], [cancelledRows]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total_bookings FROM bookings b WHERE ${baseWhere}`, baseParams),
    pool.query(
      `SELECT
         b.id,
         b.booking_code,
         b.room_id,
         COALESCE(r.name, b.room_name_snapshot) AS room_name,
         b.user_id,
         COALESCE(u.email, b.customer_email, b.user_email_snapshot) AS customer_email,
         b.customer_name,
         b.booking_source,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time,
         b.end_time,
         b.duration_hours,
         b.total_price,
         b.refunded_amount,
         b.cancelled_by,
         b.cancellation_reason,
         b.cancelled_at
       FROM bookings b
       LEFT JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users u ON u.id = b.user_id
       WHERE ${baseWhere} AND b.status = ?
       ORDER BY b.cancelled_at DESC, b.id DESC`,
      [...baseParams, BOOKING_STATUSES.CANCELLED]
    ),
  ]);

  const totalBookingsInRange = Number(totalCountRows[0]?.total_bookings || 0);
  const totalCancelled = cancelledRows.length;

  let cancelledValueLost = 0;
  let cancelledHoursLost = 0;
  let refundedTotal = 0;

  const byActor = {
    user: 0,
    admin: 0,
    unknown: 0,
  };

  const noticeWindow = {
    under_24h: 0,
    between_24h_48h: 0,
    over_48h: 0,
    unknown: 0,
  };

  const roomMap = new Map();
  const reasonMap = new Map();

  for (const row of cancelledRows) {
    const price = Number(row.total_price || 0);
    const hrs = Number(row.duration_hours || 0);
    const refunded = Number(row.refunded_amount || 0);

    cancelledValueLost += price;
    cancelledHoursLost += hrs;
    refundedTotal += refunded;

    if (row.cancelled_by === BOOKING_CANCELLATION_ACTORS.USER) {
      byActor.user += 1;
    } else if (row.cancelled_by === BOOKING_CANCELLATION_ACTORS.ADMIN) {
      byActor.admin += 1;
    } else {
      byActor.unknown += 1;
    }

    if (row.cancelled_at && row.booking_date && row.start_time) {
      const offsetSql = getStudioUtcOffsetSql(new Date(`${row.booking_date}T12:00:00Z`));
      const slotStartMs = Date.parse(`${row.booking_date}T${row.start_time}${offsetSql}`);
      const cancelledAtMs = new Date(row.cancelled_at).getTime();
      if (Number.isFinite(slotStartMs) && Number.isFinite(cancelledAtMs)) {
        const noticeHours = (slotStartMs - cancelledAtMs) / 3_600_000;
        if (noticeHours < 24) {
          noticeWindow.under_24h += 1;
        } else if (noticeHours <= 48) {
          noticeWindow.between_24h_48h += 1;
        } else {
          noticeWindow.over_48h += 1;
        }
      } else {
        noticeWindow.unknown += 1;
      }
    } else {
      noticeWindow.unknown += 1;
    }

    const rKey = row.room_id;
    if (!roomMap.has(rKey)) {
      roomMap.set(rKey, {
        room_id: row.room_id,
        room_name: row.room_name,
        cancelled_count: 0,
        cancelled_value_lost: 0,
        cancelled_hours_lost: 0,
      });
    }
    const rEntry = roomMap.get(rKey);
    rEntry.cancelled_count += 1;
    rEntry.cancelled_value_lost += price;
    rEntry.cancelled_hours_lost += hrs;

    const reasonText =
      row.cancellation_reason && String(row.cancellation_reason).trim()
        ? String(row.cancellation_reason).trim()
        : 'No reason provided';
    reasonMap.set(reasonText, (reasonMap.get(reasonText) || 0) + 1);
  }

  const byRoom = Array.from(roomMap.values())
    .map((entry) => ({
      ...entry,
      cancelled_value_lost: Number(entry.cancelled_value_lost.toFixed(2)),
    }))
    .sort((a, b) => b.cancelled_count - a.cancelled_count || b.cancelled_value_lost - a.cancelled_value_lost);

  const topReasons = Array.from(reasonMap.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
    .slice(0, 10);

  return {
    range: {
      from_date: resolvedFrom,
      to_date: resolvedTo,
      days_count: diffDays,
      room_id: roomId,
    },
    summary: {
      total_bookings_in_range: totalBookingsInRange,
      total_cancelled: totalCancelled,
      cancellation_rate_percent:
        totalBookingsInRange > 0
          ? Number(((totalCancelled / totalBookingsInRange) * 100).toFixed(2))
          : 0,
      cancelled_value_lost: Number(cancelledValueLost.toFixed(2)),
      cancelled_hours_lost: cancelledHoursLost,
      refunded_total: Number(refundedTotal.toFixed(2)),
    },
    by_actor: byActor,
    notice_window: noticeWindow,
    by_room: byRoom,
    top_reasons: topReasons,
    recent_cancellations: cancelledRows.slice(0, 10).map((row) => ({
      id: row.id,
      booking_code: row.booking_code,
      room_id: row.room_id,
      room_name: row.room_name,
      user_id: row.user_id,
      customer_email: row.customer_email || null,
      customer_name: row.customer_name || null,
      booking_source: row.booking_source,
      booking_date: row.booking_date,
      start_time: row.start_time,
      end_time: row.end_time,
      duration_hours: Number(row.duration_hours || 0),
      total_price: Number(Number(row.total_price || 0).toFixed(2)),
      refunded_amount: Number(Number(row.refunded_amount || 0).toFixed(2)),
      cancelled_by: row.cancelled_by,
      cancellation_reason: row.cancellation_reason,
      cancelled_at: row.cancelled_at,
    })),
  };
};

module.exports = {
  getOverview,
  getAnalytics,
  getOccupancy,
  getCancellationReport,
};
