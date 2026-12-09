-- Runs once when the Postgres container is first created (and in CI).
-- The app connects as `rentease`, an ordinary role: NOT a superuser and
-- without BYPASSRLS, so row-level security applies to it (ADR-043).
CREATE ROLE rentease LOGIN PASSWORD 'rentease' NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
CREATE DATABASE rentease_dev OWNER rentease;
CREATE DATABASE rentease_test OWNER rentease;
