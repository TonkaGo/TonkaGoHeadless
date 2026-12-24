-- +goose Up
CREATE TABLE headless_apps (
 name text PRIMARY KEY,
 policy jsonb NOT NULL,
 revision bigint NOT NULL DEFAULT 1
);
CREATE TABLE headless_keys (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 app text NOT NULL REFERENCES headless_apps(name),
 label text NOT NULL,
 digest bytea NOT NULL UNIQUE,
 scopes text[] NOT NULL,
 created_by bigint NOT NULL,
 expires timestamptz NOT NULL,
 revoked boolean NOT NULL DEFAULT false,
 used timestamptz
);
CREATE INDEX headless_keys_app ON headless_keys(app);
