-- Migration 008: medicine images
ALTER TABLE medicines
  ADD COLUMN image_url VARCHAR(500) NULL AFTER description;
