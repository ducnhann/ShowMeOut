import { mkdirSync, openSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentTurnResult } from './chat.ts';

export type ChatMessage = { role: 'user' | 'model'; text: string; results?: AgentTurnResult['results'] };

export type JournalRequest = { key: string; owner: string; endpoint: string; method: 'POST' | 'PUT'; path: string; body: unknown; expectedRevision?: number; actionInput?: unknown };
export type JournalEntry = JournalRequest & { response?: { status: number; body: any; etag?: string }; created: number };
export class CommerceJournal {
  readonly db: DatabaseSync;
  private closed = false;
  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS requests(key TEXT NOT NULL,owner TEXT NOT NULL,endpoint TEXT NOT NULL,method TEXT NOT NULL,path TEXT NOT NULL,
        body TEXT NOT NULL,response TEXT,created INTEGER NOT NULL,PRIMARY KEY(owner,key));
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,access_token TEXT NOT NULL,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS guests(id TEXT PRIMARY KEY,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS logins(id TEXT PRIMARY KEY,verifier TEXT NOT NULL,nonce TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_messages(id INTEGER PRIMARY KEY,owner TEXT NOT NULL,role TEXT NOT NULL,text TEXT NOT NULL,results TEXT);
      CREATE TABLE IF NOT EXISTS shopping_state(owner TEXT PRIMARY KEY,cart TEXT,cart_etag TEXT,checkout TEXT,checkout_etag TEXT,summary TEXT);`);
    if (!this.db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'account'))
      this.db.exec("ALTER TABLE sessions ADD COLUMN account TEXT NOT NULL DEFAULT ''");
    if (!this.db.prepare('PRAGMA table_info(requests)').all().some(column => column.name === 'expected_revision'))
      this.db.exec('ALTER TABLE requests ADD COLUMN expected_revision INTEGER');
    if (!this.db.prepare('PRAGMA table_info(requests)').all().some(column => column.name === 'action_input'))
      this.db.exec('ALTER TABLE requests ADD COLUMN action_input TEXT');
  }
  chat(owner: string): ChatMessage[] {
    return this.db.prepare('SELECT m.* FROM chat_messages m JOIN guests g ON g.id=m.owner WHERE m.owner=? AND g.expires>? ORDER BY m.id').all(owner, Date.now())
      .map(row => ({ role: row.role === 'model' ? 'model' : 'user', text: String(row.text), ...(row.results ? { results: JSON.parse(String(row.results)) } : {}) }));
  }
  appendChat(owner: string, message: ChatMessage) {
    if (!this.db.prepare('SELECT 1 FROM guests WHERE id=? AND expires>?').get(owner, Date.now())) throw new Error('shopping_session_required');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO chat_messages(owner,role,text,results) VALUES(?,?,?,?)').run(owner, message.role, message.text, message.results ? JSON.stringify(message.results) : null);
      this.db.prepare('DELETE FROM chat_messages WHERE owner=? AND id NOT IN (SELECT id FROM chat_messages WHERE owner=? ORDER BY id DESC LIMIT 40)').run(owner, owner);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  prepare(request: JournalRequest): JournalEntry {
    if (request.expectedRevision !== undefined && (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1)) throw new Error('invalid_expected_revision');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.get(request.owner, request.key);
      if (existing) {
        if (JSON.stringify([existing.endpoint,existing.method,existing.path,existing.body,existing.expectedRevision,existing.actionInput]) !== JSON.stringify([request.endpoint,request.method,request.path,request.body,request.expectedRevision,request.actionInput]))
          throw new Error('journal_key_conflict');
        this.db.exec('COMMIT'); return existing;
      }
      // ponytail: one unresolved request per shopper; split by resource if parallel cart actions become necessary.
      if (this.db.prepare('SELECT 1 FROM requests WHERE owner=? AND response IS NULL').get(request.owner)) throw new Error('pending_request_recover_first');
      const created = Date.now();
      this.db.prepare('INSERT INTO requests(key,owner,endpoint,method,path,body,created,expected_revision,action_input) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(request.key, request.owner, request.endpoint, request.method, request.path, JSON.stringify(request.body), created, request.expectedRevision ?? null, request.actionInput === undefined ? null : JSON.stringify(request.actionInput));
      this.db.exec('COMMIT'); return { ...request, created };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  get(owner: string, key: string): JournalEntry | undefined {
    const row = this.db.prepare('SELECT * FROM requests WHERE owner=? AND key=?').get(owner, key);
    return row ? { key: String(row.key), owner: String(row.owner), endpoint: String(row.endpoint), method: row.method as 'POST' | 'PUT',
      path: String(row.path), body: JSON.parse(String(row.body)), created: Number(row.created),
      ...(row.response ? { response: JSON.parse(String(row.response)) } : {}),
      ...(row.expected_revision !== null ? { expectedRevision: Number(row.expected_revision) } : {}),
      ...(row.action_input ? { actionInput: JSON.parse(String(row.action_input)) } : {}) } : undefined;
  }
  recent(owner: string) {
    return this.db.prepare('SELECT key FROM requests WHERE owner=? ORDER BY created DESC LIMIT 20').all(owner)
      .map(row => this.get(owner, String(row.key))!);
  }
  finish(owner: string, key: string, response: { status: number; body: unknown }) {
    this.db.prepare('UPDATE requests SET response=COALESCE(response,?) WHERE owner=? AND key=?').run(JSON.stringify(response), owner, key);
  }
  backupRequests(destination: string) {
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
    closeSync(openSync(destination, 'wx', 0o600));
    const copy = new CommerceJournal(destination);
    try {
      // Copy durable requests and hashed guest metadata; login sessions, tokens and PKCE verifiers are excluded.
      copy.db.exec('BEGIN');
      const insert = copy.db.prepare('INSERT INTO requests(key,owner,endpoint,method,path,body,response,created,expected_revision,action_input) VALUES(?,?,?,?,?,?,?,?,?,?)');
      for (const row of this.db.prepare('SELECT * FROM requests').all())
        insert.run(row.key!, row.owner!, row.endpoint!, row.method!, row.path!, row.body!, row.response!, row.created!, row.expected_revision ?? null, row.action_input ?? null);
      const guestInsert = copy.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)');
      for (const row of this.db.prepare('SELECT * FROM guests').all()) guestInsert.run(row.id!, row.csrf!, row.expires!);
      copy.db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
    } finally { copy.close(); }
  }
  close() {
    if (this.closed) return;
    this.db.close(); this.closed = true;
  }
}
