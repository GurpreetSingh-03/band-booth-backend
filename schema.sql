CREATE DATABASE IF NOT EXISTS `band-booth`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `band-booth`;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('active', 'suspended', 'archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role_status (role, status)
);

CREATE TABLE IF NOT EXISTS otp_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  otp VARCHAR(10) NOT NULL,
  type ENUM('registration', 'forgot_password') NOT NULL DEFAULT 'registration',
  is_used BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_otp_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_otp_logs_user_type (user_id, type, is_used)
);

CREATE TABLE IF NOT EXISTS rooms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  dimensions VARCHAR(50) NULL,
  capacity INT NULL,
  description TEXT NULL,
  included_equipment TEXT NULL,
  image_url VARCHAR(500) NULL,
  day_price DECIMAL(10, 2) NOT NULL DEFAULT 70.00,
  night_weekend_price DECIMAL(10, 2) NOT NULL DEFAULT 75.00,
  hourly_rate DECIMAL(10, 2) NULL,
  pricing_mode ENUM('flat_session', 'hourly') NOT NULL DEFAULT 'flat_session',
  status ENUM('active', 'maintenance', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS instruments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  category VARCHAR(80) NOT NULL DEFAULT 'other',
  description TEXT NULL,
  image_url VARCHAR(500) NULL,
  total_quantity INT NOT NULL DEFAULT 0,
  maintenance_quantity INT NOT NULL DEFAULT 0,
  price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(32) NOT NULL UNIQUE,
  user_id INT NULL,
  booking_source ENUM('web', 'walk_in', 'admin') NOT NULL DEFAULT 'web',
  customer_name VARCHAR(150) NULL,
  customer_email VARCHAR(255) NULL,
  customer_phone VARCHAR(30) NULL,
  user_email_snapshot VARCHAR(255) NULL,
  room_id INT NOT NULL,
  room_name_snapshot VARCHAR(100) NULL,
  room_dimensions_snapshot VARCHAR(50) NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_hours INT NOT NULL,
  room_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  instruments_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  payment_status ENUM('unpaid', 'partial', 'paid', 'refunded', 'partially_refunded') NOT NULL DEFAULT 'unpaid',
  paid_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  refunded_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(50) NULL,
  payment_notes VARCHAR(255) NULL,
  paid_at DATETIME NULL,
  status ENUM('pending', 'confirmed', 'completed', 'cancelled') NOT NULL DEFAULT 'confirmed',
  notes VARCHAR(500) NULL,
  cancelled_by ENUM('user', 'admin') NULL,
  cancellation_reason VARCHAR(255) NULL,
  cancelled_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT,
  INDEX idx_bookings_room_date_status (room_id, booking_date, status, start_time, end_time),
  INDEX idx_bookings_user_date (user_id, booking_date, status),
  INDEX idx_bookings_date_status (booking_date, status)
);

CREATE TABLE IF NOT EXISTS booking_instruments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  instrument_id INT NOT NULL,
  instrument_name_snapshot VARCHAR(120) NULL,
  instrument_category_snapshot VARCHAR(80) NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bi_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_bi_instrument FOREIGN KEY (instrument_id) REFERENCES instruments(id) ON DELETE RESTRICT,
  UNIQUE KEY uq_booking_instrument (booking_id, instrument_id)
);

CREATE TABLE IF NOT EXISTS booking_status_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  from_status ENUM('pending', 'confirmed', 'completed', 'cancelled') NULL,
  to_status ENUM('pending', 'confirmed', 'completed', 'cancelled') NOT NULL,
  changed_by_user_id INT NULL,
  changed_by_role ENUM('user', 'admin', 'system') NOT NULL,
  reason VARCHAR(255) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bsl_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  INDEX idx_bsl_booking (booking_id, created_at),
  INDEX idx_bsl_created_at (created_at)
);

CREATE TABLE IF NOT EXISTS settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  setting_value TEXT NOT NULL,
  value_type ENUM('boolean', 'number', 'string', 'json') NOT NULL DEFAULT 'string',
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  description VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(30) NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_contacts_created_at (created_at)
);

CREATE TABLE IF NOT EXISTS room_closures (
  id INT AUTO_INCREMENT PRIMARY KEY,
  room_id INT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  reason VARCHAR(255) NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_room_closures_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  CONSTRAINT fk_room_closures_admin FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_rc_dates_room (start_date, end_date, room_id)
);

INSERT INTO rooms (name, slug, dimensions, description, included_equipment, day_price, night_weekend_price, pricing_mode, status)
VALUES
  ('Purple Room', 'purple-room', '5.5m x 6m', 'Room 1 — soundproofed and acoustically treated band rehearsal room.', 'RCF HD12 powered speakers (1200W), Yamaha mixing desk, 5 microphones, 5 XLR cables, 5 mic stands', 70.00, 75.00, 'flat_session', 'active'),
  ('Aqua Room', 'aqua-room', '5.5m x 7m', 'Room 2 — soundproofed and acoustically treated band rehearsal room.', 'RCF HD12 powered speakers (1200W), Yamaha mixing desk, 5 microphones, 5 XLR cables, 5 mic stands', 70.00, 80.00, 'flat_session', 'active'),
  ('Pink Room', 'pink-room', '6m x 7m', 'Room 3 — soundproofed and acoustically treated band rehearsal room.', 'RCF HD12 powered speakers (1200W), Yamaha mixing desk, 5 microphones, 5 XLR cables, 5 mic stands', 70.00, 80.00, 'flat_session', 'active'),
  ('Blue Room', 'blue-room', '6m x 7m', 'Room 4 — soundproofed and acoustically treated band rehearsal room.', 'RCF HD12 powered speakers (1200W), Yamaha mixing desk, 5 microphones, 5 XLR cables, 5 mic stands', 70.00, 80.00, 'flat_session', 'active'),
  ('Green Room', 'green-room', '5.5m x 8.4m', 'Room 5 — largest soundproofed and acoustically treated rehearsal room.', 'RCF HD12 powered speakers (1200W), Yamaha mixing desk, 5 microphones, 5 XLR cables, 5 mic stands', 70.00, 85.00, 'flat_session', 'active')
ON DUPLICATE KEY UPDATE
  dimensions = VALUES(dimensions),
  day_price = VALUES(day_price),
  night_weekend_price = VALUES(night_weekend_price);

INSERT INTO instruments (name, category, description, total_quantity, maintenance_quantity, price, status)
VALUES
  ('Electric Guitar', 'guitar', 'Standard electric guitar for band rehearsal', 5, 0, 0.00, 'active'),
  ('Acoustic Guitar', 'guitar', 'Standard acoustic guitar for band rehearsal', 4, 0, 0.00, 'active'),
  ('Bass Guitar', 'guitar', '4-string bass guitar', 3, 0, 0.00, 'active'),
  ('Piano / Keyboard', 'piano', 'Full-size electric piano / keyboard', 3, 0, 0.00, 'active'),
  ('Saxophone', 'wind', 'Alto/tenor saxophone', 2, 0, 0.00, 'active'),
  ('Full Drum Kit', 'drums', 'Complete drum kit including cymbals, hardware, kick pedal, and throne', 3, 0, 0.00, 'active'),
  ('Guitar Amp', 'amplification', 'Guitar combo amplifier', 5, 0, 0.00, 'active'),
  ('Bass Amp', 'amplification', 'Bass amplifier', 4, 0, 0.00, 'active')
ON DUPLICATE KEY UPDATE
  category = VALUES(category);

INSERT INTO settings (setting_key, setting_value, value_type, is_public, description)
VALUES
  ('is_user_panel_visible', 'true', 'boolean', TRUE, 'Toggle visibility/availability of the user booking panel'),
  ('is_fixed_hours', 'false', 'boolean', TRUE, 'If true, users must book exact fixed_booking_hours duration'),
  ('fixed_booking_hours', '6', 'number', TRUE, 'Fixed booking duration in hours when is_fixed_hours is true'),
  ('studio_timezone', 'Australia/Melbourne', 'string', TRUE, 'IANA timezone of the studio (e.g. Australia/Melbourne)'),
  ('opening_hour', '10', 'number', TRUE, 'Daily studio opening hour (0-23)'),
  ('closing_hour', '23', 'number', TRUE, 'Daily studio closing hour (1-24)')
ON DUPLICATE KEY UPDATE
  value_type = VALUES(value_type),
  is_public = TRUE;
