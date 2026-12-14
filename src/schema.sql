CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Web sessions, API tokens (MCP/CLI) and OAuth access tokens all live here.
CREATE TABLE IF NOT EXISTS tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,              -- session | api | oauth_access | oauth_refresh
  token_hash TEXT UNIQUE NOT NULL,
  name TEXT,
  client_id TEXT,
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT,
  redirect_uris TEXT[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS apps (
  id BIGSERIAL PRIMARY KEY,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '✦',
  tags TEXT[] NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL DEFAULT 'public',   -- public | unlisted | private
  runtime TEXT,                                -- static | node | python | docker
  status TEXT NOT NULL DEFAULT 'new',          -- new | building | running | sleeping | stopped | failed
  container_name TEXT,
  host_port INT UNIQUE,
  image TEXT,
  db_name TEXT,
  db_user TEXT,
  db_password TEXT,
  env JSONB NOT NULL DEFAULT '{}',
  current_deployment_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deployments (
  id BIGSERIAL PRIMARY KEY,
  app_id BIGINT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued',       -- queued | building | live | failed | superseded
  runtime TEXT,
  log TEXT NOT NULL DEFAULT '',
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id BIGSERIAL PRIMARY KEY,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id BIGINT REFERENCES apps(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'post',           -- post | launch | update
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS posts_created_idx ON posts(created_at DESC);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_stars (
  app_id BIGINT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, user_id)
);

-- One-time codes for "Sign in with Talos" inside hosted apps.
CREATE TABLE IF NOT EXISTS app_login_codes (
  code_hash TEXT PRIMARY KEY,
  app_id BIGINT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS app_sessions (
  token_hash TEXT PRIMARY KEY,
  app_id BIGINT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

-- One-time-ish upload links handed to AIs so they can send an archive with curl
-- instead of writing every file into a tool call.
CREATE TABLE IF NOT EXISTS upload_tokens (
  token_hash TEXT PRIMARY KEY,
  app_id BIGINT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auto_deploy BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ NOT NULL,
  uses INT NOT NULL DEFAULT 0
);

-- Apps can be served on their own hostname (e.g. swimai.buzee.net) instead of <slug>.talos.buzee.net.
ALTER TABLE apps ADD COLUMN IF NOT EXISTS custom_domain TEXT UNIQUE;

-- Every uploaded file. Bytes live in S3 (private objects); this row says who owns it and who may read it.
CREATE TABLE IF NOT EXISTS uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id BIGINT REFERENCES users(id) ON DELETE SET NULL,   -- Talos user who uploaded (null for app end-user files)
  app_id BIGINT REFERENCES apps(id) ON DELETE SET NULL,       -- set for app media, source archives, app storage
  post_id BIGINT REFERENCES posts(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,          -- avatar | post_image | app_icon | source_archive | app_file
  end_user_id BIGINT,          -- app_file: the app's signed-in Talos user, when the app says so
  s3_key TEXT UNIQUE NOT NULL,
  content_type TEXT NOT NULL,
  size BIGINT NOT NULL,
  sha256 TEXT NOT NULL,
  original_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS uploads_owner_idx ON uploads(owner_id, kind);
CREATE INDEX IF NOT EXISTS uploads_app_idx ON uploads(app_id, kind);
CREATE INDEX IF NOT EXISTS uploads_post_idx ON uploads(post_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_upload_id UUID;
ALTER TABLE apps ADD COLUMN IF NOT EXISTS icon_upload_id UUID;
-- true when icon_upload_id was taken from the app's own manifest/apple-touch-icon; a hand-uploaded icon sets it false and is never replaced
ALTER TABLE apps ADD COLUMN IF NOT EXISTS icon_auto BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE apps ADD COLUMN IF NOT EXISTS storage_token TEXT;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS source_upload_id UUID;
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
-- keep upload rows when an app is deleted, so S3 deletes can be retried
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uploads_app_id_fkey' AND confdeltype='c') THEN
    ALTER TABLE uploads DROP CONSTRAINT uploads_app_id_fkey;
    ALTER TABLE uploads ADD CONSTRAINT uploads_app_id_fkey FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS app_limit INT;  -- per-user override of MAX_APPS_PER_USER

-- MCP / API-token access is invitation only. Admins (ADMIN_USERNAMES) always have it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mcp_access BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS invites (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  max_uses INT NOT NULL DEFAULT 1,
  uses INT NOT NULL DEFAULT 0,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invite_redemptions (
  invite_id BIGINT NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (invite_id, user_id)
);

-- Deploy history: what triggered each deployment and which files changed vs the previous successful one.
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS manifest JSONB;   -- { path: sha1 }
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS changes JSONB;    -- { base, added[], modified[], removed[], total }
ALTER TABLE upload_tokens ADD COLUMN IF NOT EXISTS message TEXT;

-- Passkeys (Face ID / Touch ID / security keys) for passwordless sign-in.
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,                -- credential id, base64url
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key BYTEA NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[],
  name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys(user_id);
CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
