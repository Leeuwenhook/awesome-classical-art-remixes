import { neon } from '@neondatabase/serverless';

/**
 * Private storage for visitor submissions, partitioned by environment like the votes.
 *
 * add(record, { token }) returns 'created' or 'duplicate'. Resending the same form
 * (same post, same token) while it is still pending updates it, so a retry after a
 * lost response still succeeds without a second row.
 */

export const STATUSES = ['pending', 'approved', 'rejected'];

/** In-memory store with the same contract, for tests and local development. */
export class MemorySubmissionStore {
  constructor({ namespace = 'development', rows = [] } = {}) {
    this.namespace = namespace;
    this.rows = rows;
  }

  #find(match) {
    return this.rows.find(row => row.env === this.namespace && match(row));
  }

  async add(record, { token }) {
    const existing = this.#find(row => row.urlKey === record.urlKey);
    if (existing) {
      if (existing.clientToken !== token || existing.status !== 'pending') return 'duplicate';
      Object.assign(existing, record);
      return 'created';
    }
    const id = this.rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
    this.rows.push({ ...record, id, env: this.namespace, clientToken: token, status: 'pending', createdAt: new Date().toISOString() });
    return 'created';
  }

  async list({ status = 'pending' } = {}) {
    return this.rows
      .filter(row => row.env === this.namespace && (status === 'all' || row.status === status))
      .map(row => ({ ...row }));
  }

  async setStatus(id, status) {
    const row = this.#find(candidate => candidate.id === id);
    if (!row) return false;
    row.status = status;
    return true;
  }

  async remove(id) {
    const row = this.#find(candidate => candidate.id === id);
    if (!row) return false;
    this.rows.splice(this.rows.indexOf(row), 1);
    return true;
  }
}

const SCHEMA_BOOTSTRAP_SQL = `
DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('remixmuseum:submissions:schema:v1'));

  CREATE TABLE IF NOT EXISTS remix_submissions (
    id BIGSERIAL PRIMARY KEY,
    env TEXT NOT NULL,
    url_key TEXT NOT NULL,
    client_token TEXT NOT NULL,
    url TEXT NOT NULL,
    creator TEXT NOT NULL DEFAULT '',
    artwork TEXT NOT NULL DEFAULT '',
    artwork_other TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    permission TEXT NOT NULL DEFAULT '',
    permission_url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'en',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    UNIQUE (env, url_key)
  );
END
$$;
`;

export class PostgresSubmissionStore {
  constructor({ databaseUrl, namespace }) {
    if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgresSubmissionStore');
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

  async add(r, { token }) {
    await this.ensureSchema();
    const rows = await this.sql`
      INSERT INTO remix_submissions
        (env, url_key, client_token, url, creator, artwork, artwork_other, kind, permission, permission_url, notes, contact, lang)
      VALUES
        (${this.namespace}, ${r.urlKey}, ${token}, ${r.url}, ${r.creator}, ${r.artwork}, ${r.artworkOther}, ${r.kind},
         ${r.permission}, ${r.permissionUrl}, ${r.notes}, ${r.contact}, ${r.lang})
      ON CONFLICT (env, url_key) DO UPDATE
        SET url = EXCLUDED.url, creator = EXCLUDED.creator, artwork = EXCLUDED.artwork,
            artwork_other = EXCLUDED.artwork_other, kind = EXCLUDED.kind, permission = EXCLUDED.permission,
            permission_url = EXCLUDED.permission_url, notes = EXCLUDED.notes, contact = EXCLUDED.contact,
            lang = EXCLUDED.lang
        WHERE remix_submissions.client_token = EXCLUDED.client_token
          AND remix_submissions.status = 'pending'
      RETURNING id
    `;
    return rows.length ? 'created' : 'duplicate';
  }

  async list({ status = 'pending' } = {}) {
    await this.ensureSchema();
    const rows = await this.sql`
      SELECT id, url, creator, artwork, artwork_other, kind, permission, permission_url, notes, contact, lang, status, created_at
        FROM remix_submissions
       WHERE env = ${this.namespace}
         AND (${status} = 'all' OR status = ${status})
       ORDER BY id
    `;
    return rows.map(row => ({
      id: Number(row.id),
      url: row.url,
      creator: row.creator,
      artwork: row.artwork,
      artworkOther: row.artwork_other,
      kind: row.kind,
      permission: row.permission,
      permissionUrl: row.permission_url,
      notes: row.notes,
      contact: row.contact,
      lang: row.lang,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async setStatus(id, status) {
    await this.ensureSchema();
    const rows = await this.sql`
      UPDATE remix_submissions SET status = ${status}, reviewed_at = NOW()
       WHERE env = ${this.namespace} AND id = ${id}
      RETURNING id
    `;
    return rows.length > 0;
  }

  async remove(id) {
    await this.ensureSchema();
    const rows = await this.sql`
      DELETE FROM remix_submissions WHERE env = ${this.namespace} AND id = ${id} RETURNING id
    `;
    return rows.length > 0;
  }
}
