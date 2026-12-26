-- Biftu Pharmacy Management System
-- Migration 007: security hardening
--
-- Additive only. No column is removed and no business row is touched.
--  - failed_login_count / lock_level / locked_until: account lockout
--  - totp_secret / totp_enabled / totp_last_step: authenticator app 2FA
--  - session_timeout_minutes: idle session timeout per account
--  - password_changed_at: password age
--  - user_recovery_codes: hashed, single-use recovery codes
--  - login_activity.reason: why a login try was refused

ALTER TABLE users
  ADD COLUMN failed_login_count SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER must_change_password,
  ADD COLUMN lock_level TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER failed_login_count,
  ADD COLUMN locked_until DATETIME NULL AFTER lock_level,
  ADD COLUMN totp_secret VARCHAR(255) NULL AFTER locked_until,
  ADD COLUMN totp_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER totp_secret,
  ADD COLUMN totp_last_step INT UNSIGNED NULL AFTER totp_enabled,
  ADD COLUMN session_timeout_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 30 AFTER totp_last_step,
  ADD COLUMN password_changed_at DATETIME NULL AFTER session_timeout_minutes;

ALTER TABLE login_activity
  ADD COLUMN reason VARCHAR(40) NULL AFTER user_agent;

CREATE TABLE IF NOT EXISTS user_recovery_codes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  code_lookup CHAR(32) NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_recovery_lookup (code_lookup),
  KEY idx_recovery_user (user_id, used_at),
  CONSTRAINT fk_recovery_codes_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
