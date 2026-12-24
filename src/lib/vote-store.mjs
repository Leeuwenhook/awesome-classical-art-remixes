import { neon } from '@neondatabase/serverless';
import { actionToDirection, applyVoteTransition } from './votes.mjs';

const VALID_NAMESPACE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Resolve the storage namespace so preview and production votes never mix.
 */
export function resolveVoteNamespace(env = process.env) {
  const explicit = env.VOTE_NAMESPACE?.trim().toLowerCase();
  if (explicit) {
    if (!VALID_NAMESPACE.test(explicit)) {
      throw new Error(`Invalid VOTE_NAMESPACE: ${explicit}`);
    }
    return explicit;
  }
  if (env.VERCEL_ENV === 'production') return 'production';
  if (env.VERCEL_ENV === 'preview') return 'preview';
  return 'development';
}

/**
 * In-memory vote store implementing the same contract as PostgresVoteStore.
 * Used for unit tests, concurrency tests, and local development without a database.
 */
export class MemoryVoteStore {
  constructor({ namespace = 'development', now = () => Date.now() } = {}) {
    this.namespace = namespace;
    this.now = now;
    this.totals = new Map(); // `${env}:${id}` -> { up, down }
    this.votes = new Map(); // `${env}:${id}:${voterHash}` -> -1 | 1
    this.rateLimits = new Map(); // `${env}:${keyHash}:${bucket}` -> { count, expiresAt }
  }

  async getVotes({ ids, voterHash = null }) {
    const counts = {};
    const myVotes = {};
    for (const id of ids) {
      const total = this.totals.get(`${this.namespace}:${id}`) ?? { up: 0, down: 0 };
      counts[id] = { up: total.up, down: total.down };
      myVotes[id] = voterHash ? (this.votes.get(`${this.namespace}:${id}:${voterHash}`) ?? 0) : 0;
    }
    return { counts, myVotes };
  }

  async castVote({ id, voterHash, action }) {
    const totalKey = `${this.namespace}:${id}`;
    const voteKey = `${this.namespace}:${id}:${voterHash}`;
    const total = this.totals.get(totalKey) ?? { up: 0, down: 0 };
    const prev = this.votes.get(voteKey) ?? 0;
    const next = applyVoteTransition({ up: total.up, down: total.down, myVote: prev }, action);
    if (next.myVote === 0) this.votes.delete(voteKey);
    else this.votes.set(voteKey, next.myVote);
    this.totals.set(totalKey, { up: next.up, down: next.down });
    return { id, up: next.up, down: next.down, myVote: next.myVote };
  }

  async checkRateLimit({ keyHash, limit, windowSeconds = 60, ttlSeconds = 600 }) {
    const nowMs = this.now();
    for (const [k, entry] of this.rateLimits) {
      if (entry.expiresAt <= nowMs) this.rateLimits.delete(k);
    }
    const windowMs = windowSeconds * 1000;
    const bucket = Math.floor(nowMs / windowMs);
    const key = `${this.namespace}:${keyHash}:${bucket}`;
    const existing = this.rateLimits.get(key);
    const count = (existing?.count ?? 0) + 1;
    const windowEndMs = (bucket + 1) * windowMs;
    const expiresAt = Math.max(windowEndMs, nowMs + ttlSeconds * 1000);
    this.rateLimits.set(key, { count, expiresAt });
    const retryAfterSeconds = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
    return { allowed: count <= limit, retryAfterSeconds };
  }
}

const SCHEMA_BOOTSTRAP_SQL = `
DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('remixmuseum:votes:schema:v1'));

  CREATE TABLE IF NOT EXISTS remix_vote_totals (
    env TEXT NOT NULL,
    remix_id TEXT NOT NULL,
    up_count INTEGER NOT NULL DEFAULT 0 CHECK (up_count >= 0),
    down_count INTEGER NOT NULL DEFAULT 0 CHECK (down_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (env, remix_id)
  );

  CREATE TABLE IF NOT EXISTS remix_votes (
    env TEXT NOT NULL,
    remix_id TEXT NOT NULL,
    voter_hash TEXT NOT NULL,
    direction SMALLINT NOT NULL CHECK (direction IN (-1, 1)),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (env, remix_id, voter_hash)
  );

  CREATE TABLE IF NOT EXISTS vote_rate_limits (
    env TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (env, key_hash, window_start)
  );

  CREATE INDEX IF NOT EXISTS idx_vote_rate_limits_expires_at
    ON vote_rate_limits (expires_at);

  CREATE OR REPLACE FUNCTION cast_remix_vote(
    p_env TEXT,
    p_remix_id TEXT,
    p_voter_hash TEXT,
    p_next SMALLINT
  )
  RETURNS TABLE(up_count INTEGER, down_count INTEGER, my_vote SMALLINT)
  LANGUAGE plpgsql
  AS $fn$
  DECLARE
    v_prev SMALLINT := 0;
    v_up_delta INTEGER := 0;
    v_down_delta INTEGER := 0;
    v_up INTEGER := 0;
    v_down INTEGER := 0;
  BEGIN
    IF p_next NOT IN (-1, 0, 1) THEN
      RAISE EXCEPTION 'Invalid vote direction: %', p_next;
    END IF;

    -- Serialize concurrent mutations by the same anonymous voter on the same work.
    PERFORM pg_advisory_xact_lock(
      hashtext(p_env || ':' || p_remix_id),
      hashtext(p_voter_hash)
    );

    SELECT direction
      INTO v_prev
      FROM remix_votes
     WHERE env = p_env
       AND remix_id = p_remix_id
       AND voter_hash = p_voter_hash;

    IF NOT FOUND THEN
      v_prev := 0;
    END IF;

    v_up_delta := (CASE WHEN p_next = 1 THEN 1 ELSE 0 END)
                - (CASE WHEN v_prev = 1 THEN 1 ELSE 0 END);
    v_down_delta := (CASE WHEN p_next = -1 THEN 1 ELSE 0 END)
                  - (CASE WHEN v_prev = -1 THEN 1 ELSE 0 END);

    IF p_next = 0 THEN
      IF v_prev <> 0 THEN
        DELETE FROM remix_votes
         WHERE env = p_env
           AND remix_id = p_remix_id
           AND voter_hash = p_voter_hash;
      END IF;
    ELSIF v_prev = 0 THEN
      INSERT INTO remix_votes (env, remix_id, voter_hash, direction, updated_at)
      VALUES (p_env, p_remix_id, p_voter_hash, p_next, NOW());
    ELSIF v_prev <> p_next THEN
      UPDATE remix_votes
         SET direction = p_next,
             updated_at = NOW()
       WHERE env = p_env
         AND remix_id = p_remix_id
         AND voter_hash = p_voter_hash;
    END IF;

    IF v_up_delta <> 0 OR v_down_delta <> 0 THEN
      INSERT INTO remix_vote_totals (env, remix_id, up_count, down_count, updated_at)
      VALUES (p_env, p_remix_id, GREATEST(0, v_up_delta), GREATEST(0, v_down_delta), NOW())
      ON CONFLICT (env, remix_id) DO UPDATE
        SET up_count = GREATEST(0, remix_vote_totals.up_count + v_up_delta),
            down_count = GREATEST(0, remix_vote_totals.down_count + v_down_delta),
            updated_at = NOW()
      RETURNING remix_vote_totals.up_count, remix_vote_totals.down_count
        INTO v_up, v_down;
    ELSE
      SELECT remix_vote_totals.up_count, remix_vote_totals.down_count
        INTO v_up, v_down
        FROM remix_vote_totals
       WHERE env = p_env
         AND remix_id = p_remix_id;

      IF NOT FOUND THEN
        v_up := 0;
        v_down := 0;
      END IF;
    END IF;

    RETURN QUERY SELECT v_up, v_down, p_next;
  END;
  $fn$;

  CREATE OR REPLACE FUNCTION check_vote_rate_limit(
    p_env TEXT,
    p_key_hash TEXT,
    p_limit INTEGER,
    p_window_seconds INTEGER,
    p_ttl_seconds INTEGER
  )
  RETURNS TABLE(allowed BOOLEAN, retry_after_seconds INTEGER)
  LANGUAGE plpgsql
  AS $fn$
  DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_window_start TIMESTAMPTZ;
    v_window_end TIMESTAMPTZ;
    v_expires_at TIMESTAMPTZ;
    v_count INTEGER;
  BEGIN
    DELETE FROM vote_rate_limits
     WHERE expires_at < v_now;

    v_window_start := to_timestamp(
      floor(extract(epoch FROM v_now) / p_window_seconds) * p_window_seconds
    );
    v_window_end := v_window_start + make_interval(secs => p_window_seconds);
    v_expires_at := GREATEST(v_window_end, v_now + make_interval(secs => p_ttl_seconds));

    INSERT INTO vote_rate_limits (env, key_hash, window_start, count, expires_at)
    VALUES (p_env, p_key_hash, v_window_start, 1, v_expires_at)
    ON CONFLICT (env, key_hash, window_start) DO UPDATE
      SET count = vote_rate_limits.count + 1,
          expires_at = GREATEST(vote_rate_limits.expires_at, EXCLUDED.expires_at)
    RETURNING vote_rate_limits.count INTO v_count;

    RETURN QUERY SELECT
      (v_count <= p_limit),
      GREATEST(1, CEIL(extract(epoch FROM (v_window_end - v_now)))::INTEGER);
  END;
  $fn$;
END
$$;
`;

/**
 * Neon Serverless Postgres vote store.
 * Stores ONLY real upvotes/downvotes and salted hashes; never stores seeds or raw IPs.
 */
export class PostgresVoteStore {
  constructor({ databaseUrl, namespace }) {
    if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgresVoteStore');
    this.namespace = namespace;
    this.sql = neon(databaseUrl);
    this.schemaReady = null;
  }

  async ensureSchema() {
    if (!this.schemaReady) {
      this.schemaReady = this.sql.query(SCHEMA_BOOTSTRAP_SQL).catch(err => {
        this.schemaReady = null;
        throw err;
      });
    }
    await this.schemaReady;
  }

  async getVotes({ ids, voterHash = null }) {
    await this.ensureSchema();
    const counts = {};
    const myVotes = {};
    for (const id of ids) {
      counts[id] = { up: 0, down: 0 };
      myVotes[id] = 0;
    }
    if (ids.length === 0) return { counts, myVotes };

    const totalRows = await this.sql`
      SELECT remix_id, up_count, down_count
        FROM remix_vote_totals
       WHERE env = ${this.namespace}
         AND remix_id = ANY(${ids})
    `;
    for (const row of totalRows) {
      counts[row.remix_id] = { up: Number(row.up_count), down: Number(row.down_count) };
    }

    if (voterHash) {
      const myRows = await this.sql`
        SELECT remix_id, direction
          FROM remix_votes
         WHERE env = ${this.namespace}
           AND voter_hash = ${voterHash}
           AND remix_id = ANY(${ids})
      `;
      for (const row of myRows) {
        myVotes[row.remix_id] = Number(row.direction);
      }
    }

    return { counts, myVotes };
  }

  async castVote({ id, voterHash, action }) {
    await this.ensureSchema();
    const next = actionToDirection(action);
    if (next === null) throw new Error(`Invalid vote action: ${action}`);
    const rows = await this.sql`
      SELECT up_count, down_count, my_vote
        FROM cast_remix_vote(${this.namespace}, ${id}, ${voterHash}, ${next}::smallint)
    `;
    const row = rows[0];
    return {
      id,
      up: Number(row.up_count),
      down: Number(row.down_count),
      myVote: Number(row.my_vote),
    };
  }

  async checkRateLimit({ keyHash, limit, windowSeconds = 60, ttlSeconds = 600 }) {
    await this.ensureSchema();
    const rows = await this.sql`
      SELECT allowed, retry_after_seconds
        FROM check_vote_rate_limit(
          ${this.namespace},
          ${keyHash},
          ${limit}::integer,
          ${windowSeconds}::integer,
          ${ttlSeconds}::integer
        )
    `;
    const row = rows[0];
    return {
      allowed: Boolean(row.allowed),
      retryAfterSeconds: Number(row.retry_after_seconds || 1),
    };
  }
}
