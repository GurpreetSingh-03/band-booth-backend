const { pool } = require('../config/db');
const {
  ROLES,
  USER_STATUSES,
  ROOM_STATUSES,
  INSTRUMENT_STATUSES,
  BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  NIGHT_SLOT_START_HOUR,
} = require('../config/constants');
const { getStudioNowParts, formatHourTime } = require('../utils/booking');

const REVENUE_STATUSES = [BOOKING_STATUSES.CONFIRMED, BOOKING_STATUSES.COMPLETED];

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

const getOverview = async () => {
  const now = getStudioNowParts();
  const studioToday = now.date;
  const currentTime = formatHourTime(now.hour);
  const monthStart = `${studioToday.slice(0, 7)}-01`;

  const [
    [bookingStats],
    [todayBookings],
    [userStats],
    [roomStats],
    [instrumentStats],
    [recentBookings],
  ] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) AS total_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS pending_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS confirmed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS completed_bookings,
         SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS cancelled_bookings,
         SUM(CASE WHEN booking_date = ? AND status IN (?) THEN 1 ELSE 0 END) AS today_active_bookings,
         SUM(CASE WHEN booking_date >= ? AND status IN (?) THEN 1 ELSE 0 END) AS upcoming_bookings,
         COALESCE(SUM(CASE WHEN status IN (?) THEN duration_hours ELSE 0 END), 0) AS total_hours_booked,
         COALESCE(SUM(CASE WHEN status IN (?) THEN total_price ELSE 0 END), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN booking_date = ? AND status IN (?) THEN total_price ELSE 0 END), 0) AS today_revenue,
         COALESCE(SUM(CASE WHEN booking_date >= ? AND booking_date <= ? AND status IN (?) THEN total_price ELSE 0 END), 0) AS month_revenue
       FROM bookings`,
      [
        BOOKING_STATUSES.PENDING,
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CANCELLED,
        studioToday,
        ACTIVE_BOOKING_STATUSES,
        studioToday,
        ACTIVE_BOOKING_STATUSES,
        REVENUE_STATUSES,
        REVENUE_STATUSES,
        studioToday,
        REVENUE_STATUSES,
        monthStart,
        studioToday,
        REVENUE_STATUSES,
      ]
    ),
    pool.query(
      `SELECT
         b.id, b.booking_code, b.room_id, r.name AS room_name,
         b.user_id, u.email AS user_email,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time, b.end_time, b.duration_hours, b.total_price, b.status, b.notes
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       JOIN users u ON u.id = b.user_id
       WHERE b.booking_date = ? AND b.status IN (?)
       ORDER BY b.start_time ASC, r.id ASC`,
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
         b.id, b.booking_code, b.room_id, r.name AS room_name,
         b.user_id, u.email AS user_email,
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS booking_date,
         b.start_time, b.end_time, b.duration_hours, b.total_price, b.status, b.created_at
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       JOIN users u ON u.id = b.user_id
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT 5`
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
    const formatted = { ...row, total_price: Number(row.total_price) };
    if (row.start_time <= currentTime && row.end_time > currentTime) {
      activeNow.push(formatted);
    } else if (row.start_time > currentTime) {
      upcomingToday.push(formatted);
    }
  }

  return {
    studio_clock: {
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
      total_hours_booked: Number(b.total_hours_booked || 0),
      cancellation_rate_percent: cancellationRate,
    },
    revenue: {
      total: Number(Number(b.total_revenue || 0).toFixed(2)),
      today: Number(Number(b.today_revenue || 0).toFixed(2)),
      this_month: Number(Number(b.month_revenue || 0).toFixed(2)),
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
    })),
  };
};

const getAnalytics = async ({ fromDate = null, toDate = null, roomId = null } = {}) => {
  const studioToday = getStudioNowParts().date;
  const resolvedTo = toDate || studioToday;
  const resolvedFrom = fromDate || shiftDate(resolvedTo, -29);

  const conditions = ['b.booking_date >= ?', 'b.booking_date <= ?'];
  const params = [resolvedFrom, resolvedTo];

  if (roomId !== null) {
    conditions.push('b.room_id = ?');
    params.push(roomId);
  }

  const whereClause = conditions.join(' AND ');
  const nightTimeThreshold = formatHourTime(NIGHT_SLOT_START_HOUR);

  const [
    [dailyRows],
    [roomRows],
    [slotRows],
    [instrumentRows],
    [customerRows],
  ] = await Promise.all([
    pool.query(
      `SELECT
         DATE_FORMAT(b.booking_date, '%Y-%m-%d') AS date,
         SUM(CASE WHEN b.status IN (?) THEN 1 ELSE 0 END) AS bookings_count,
         SUM(CASE WHEN b.status = ? THEN 1 ELSE 0 END) AS cancelled_count,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.duration_hours ELSE 0 END), 0) AS hours_booked,
         COALESCE(SUM(CASE WHEN b.status IN (?) THEN b.total_price ELSE 0 END), 0) AS revenue
       FROM bookings b
       WHERE ${whereClause}
       GROUP BY DATE_FORMAT(b.booking_date, '%Y-%m-%d')
       ORDER BY date ASC`,
      [REVENUE_STATUSES, BOOKING_STATUSES.CANCELLED, REVENUE_STATUSES, REVENUE_STATUSES, ...params]
    ),
    pool.query(
      `SELECT
         r.id AS room_id,
         r.name AS room_name,
         r.status,
         COUNT(b.id) AS bookings_count,
         COALESCE(SUM(b.duration_hours), 0) AS hours_booked,
         COALESCE(SUM(b.total_price), 0) AS revenue
       FROM rooms r
       LEFT JOIN bookings b ON b.room_id = r.id
         AND b.booking_date >= ?
         AND b.booking_date <= ?
         AND b.status IN (?)
       ${roomId !== null ? 'WHERE r.id = ?' : ''}
       GROUP BY r.id, r.name, r.status
       ORDER BY revenue DESC, bookings_count DESC, r.id ASC`,
      roomId !== null
        ? [resolvedFrom, resolvedTo, REVENUE_STATUSES, roomId]
        : [resolvedFrom, resolvedTo, REVENUE_STATUSES]
    ),
    pool.query(
      `SELECT
         b.booking_date,
         b.start_time,
         b.end_time,
         b.duration_hours,
         b.total_price,
         DAYOFWEEK(b.booking_date) AS dow
       FROM bookings b
       WHERE ${whereClause} AND b.status IN (?)`,
      [...params, REVENUE_STATUSES]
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
         WHERE b.booking_date >= ?
           AND b.booking_date <= ?
           AND b.status IN (?)
           ${roomId !== null ? 'AND b.room_id = ?' : ''}
         GROUP BY bi.instrument_id
       ) booked ON booked.instrument_id = i.id
       ORDER BY total_units_booked DESC, bookings_count DESC, i.name ASC`,
      roomId !== null
        ? [resolvedFrom, resolvedTo, REVENUE_STATUSES, roomId]
        : [resolvedFrom, resolvedTo, REVENUE_STATUSES]
    ),
    pool.query(
      `SELECT
         u.id AS user_id,
         u.email,
         u.status,
         COUNT(b.id) AS bookings_count,
         COALESCE(SUM(b.duration_hours), 0) AS total_hours,
         COALESCE(SUM(b.total_price), 0) AS total_spent
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       WHERE ${whereClause} AND b.status IN (?)
       GROUP BY u.id, u.email, u.status
       ORDER BY total_spent DESC, bookings_count DESC
       LIMIT 10`,
      [...params, REVENUE_STATUSES]
    ),
  ]);

  // Fill every day in [resolvedFrom, resolvedTo]
  const dailyMap = new Map(dailyRows.map((row) => [row.date, row]));
  const dailyTrend = listDatesBetween(resolvedFrom, resolvedTo).map((dateStr) => {
    const row = dailyMap.get(dateStr);
    return {
      date: dateStr,
      bookings_count: Number(row?.bookings_count || 0),
      cancelled_count: Number(row?.cancelled_count || 0),
      hours_booked: Number(row?.hours_booked || 0),
      revenue: Number(Number(row?.revenue || 0).toFixed(2)),
    };
  });

  // Room performance shares
  const totalBookingsRange = roomRows.reduce((s, r) => s + Number(r.bookings_count || 0), 0);
  const totalRevenueRange = roomRows.reduce((s, r) => s + Number(r.revenue || 0), 0);
  const roomPerformance = roomRows.map((r) => {
    const count = Number(r.bookings_count || 0);
    const rev = Number(Number(r.revenue || 0).toFixed(2));
    return {
      room_id: r.room_id,
      room_name: r.room_name,
      status: r.status,
      bookings_count: count,
      hours_booked: Number(r.hours_booked || 0),
      revenue: rev,
      bookings_share_percent:
        totalBookingsRange > 0 ? Number(((count / totalBookingsRange) * 100).toFixed(1)) : 0,
      revenue_share_percent:
        totalRevenueRange > 0 ? Number(((rev / totalRevenueRange) * 100).toFixed(1)) : 0,
    };
  });

  // Day vs Night/Weekend split + Peak Hours
  const dayStats = { bookings_count: 0, hours_booked: 0, revenue: 0 };
  const nightStats = { bookings_count: 0, hours_booked: 0, revenue: 0 };
  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    bookings_count: 0,
  }));

  for (const row of slotRows) {
    const isWeekend = row.dow === 1 || row.dow === 7; // MySQL DAYOFWEEK: 1=Sun, 7=Sat
    const isNight = row.start_time >= nightTimeThreshold || row.end_time > nightTimeThreshold;
    const target = isWeekend || isNight ? nightStats : dayStats;
    target.bookings_count += 1;
    target.hours_booked += Number(row.duration_hours || 0);
    target.revenue += Number(row.total_price || 0);

    const startH = Number(String(row.start_time).slice(0, 2));
    const endH = Number(String(row.end_time).slice(0, 2));
    for (let h = startH; h < endH && h < 24; h += 1) {
      hourBuckets[h].bookings_count += 1;
    }
  }

  return {
    range: {
      from_date: resolvedFrom,
      to_date: resolvedTo,
      room_id: roomId,
    },
    totals: {
      bookings_count: totalBookingsRange,
      hours_booked: roomPerformance.reduce((s, r) => s + r.hours_booked, 0),
      revenue: Number(totalRevenueRange.toFixed(2)),
    },
    daily_trend: dailyTrend,
    room_performance: roomPerformance,
    day_vs_night_split: [
      {
        key: 'day',
        label: 'Weekday Day (until 17:00)',
        bookings_count: dayStats.bookings_count,
        hours_booked: dayStats.hours_booked,
        revenue: Number(dayStats.revenue.toFixed(2)),
        share_percent:
          totalBookingsRange > 0
            ? Number(((dayStats.bookings_count / totalBookingsRange) * 100).toFixed(1))
            : 0,
      },
      {
        key: 'night_weekend',
        label: 'Night (from 17:00) & Weekend',
        bookings_count: nightStats.bookings_count,
        hours_booked: nightStats.hours_booked,
        revenue: Number(nightStats.revenue.toFixed(2)),
        share_percent:
          totalBookingsRange > 0
            ? Number(((nightStats.bookings_count / totalBookingsRange) * 100).toFixed(1))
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
      total_spent: Number(Number(c.total_spent || 0).toFixed(2)),
    })),
  };
};

module.exports = {
  getOverview,
  getAnalytics,
};
