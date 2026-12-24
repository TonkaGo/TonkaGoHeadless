-- +goose Up
ALTER TABLE headless_keys
 ADD COLUMN client_network text NOT NULL DEFAULT '',
 ADD COLUMN per_minute integer NOT NULL DEFAULT 120 CHECK (per_minute BETWEEN 1 AND 60000),
 ADD COLUMN period timestamptz,
 ADD COLUMN requests integer NOT NULL DEFAULT 0;
