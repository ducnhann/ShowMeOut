import { mkdirSync, openSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { AgentTurnResult } from './chat.ts';

// Saved-chat bounds (per guest owner; guests already expire after 24h, which also removes their chats).
export const MAX_MESSAGES_PER_CONVERSATION = 40;
export const MAX_CONVERSATIONS_PER_OWNER = 20;
export type ConversationSummary = { id: string; title: string; updated: number };
export type ChatMessage = { role: 'user' | 'model'; text: string; results?: AgentTurnResult['results'] };

export type JournalRequest = { key: string; owner: string; endpoint: string; method: 'POST' | 'PUT'; path: string; body: unknown; expectedRevision?: number; actionInput?: unknown };
export type JournalEntry = JournalRequest & { response?: { status: number; body: any; etag?: string }; created: number };
const titleOf = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 60);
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
      CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY,owner TEXT NOT NULL,title TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL,updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS shopping_state(owner TEXT PRIMARY KEY,cart TEXT,cart_etag TEXT,checkout TEXT,checkout_etag TEXT,summary TEXT);`);
    if (!this.db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'account'))
      this.db.exec("ALTER TABLE sessions ADD COLUMN account TEXT NOT NULL DEFAULT ''");
    if (!this.db.prepare('PRAGMA table_info(chat_messages)').all().some(column => column.name === 'conversation_id'))
      this.db.exec('ALTER TABLE chat_messages ADD COLUMN conversation_id TEXT');
    this.db.exec('CREATE INDEX IF NOT EXISTS chat_messages_conversation ON chat_messages(conversation_id,id); CREATE INDEX IF NOT EXISTS conversations_owner ON conversations(owner,updated)');
    this.adoptLegacyMessages();
    if (!this.db.prepare('PRAGMA table_info(requests)').all().some(column => column.name === 'expected_revision'))
      this.db.exec('ALTER TABLE requests ADD COLUMN expected_revision INTEGER');
    if (!this.db.prepare('PRAGMA table_info(shopping_state)').all().some(column => column.name === 'dismissed_checkout'))
      this.db.exec('ALTER TABLE shopping_state ADD COLUMN dismissed_checkout TEXT');
    // One checkout per seller: every checkout of the split bill, newest last (checkout keeps the newest for older readers).
    if (!this.db.prepare('PRAGMA table_info(shopping_state)').all().some(column => column.name === 'checkouts'))
      this.db.exec('ALTER TABLE shopping_state ADD COLUMN checkouts TEXT');
    if (!this.db.prepare('PRAGMA table_info(requests)').all().some(column => column.name === 'action_input'))
      this.db.exec('ALTER TABLE requests ADD COLUMN action_input TEXT');
    // Where a sign-in goes back to (a same-origin path), and when a session began, so an expired one can return to the right step.
    if (!this.db.prepare('PRAGMA table_info(logins)').all().some(column => column.name === 'next'))
      this.db.exec('ALTER TABLE logins ADD COLUMN next TEXT');
    if (!this.db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'created'))
      this.db.exec('ALTER TABLE sessions ADD COLUMN created INTEGER NOT NULL DEFAULT 0');
  }
  // Upgrade path: an older journal has one flat per-owner transcript; it becomes that owner's single conversation.
  private adoptLegacyMessages() {
    const owners = this.db.prepare('SELECT DISTINCT owner FROM chat_messages WHERE conversation_id IS NULL').all();
    for (const row of owners) {
      const owner = String(row.owner), id = randomUUID();
      const first = this.db.prepare("SELECT text FROM chat_messages WHERE owner=? AND conversation_id IS NULL AND role='user' ORDER BY id LIMIT 1").get(owner);
      const now = Date.now();
      this.db.prepare('INSERT INTO conversations(id,owner,title,created,updated) VALUES(?,?,?,?,?)').run(id, owner, first ? titleOf(String(first.text)) : '', now, now);
      this.db.prepare('UPDATE chat_messages SET conversation_id=? WHERE owner=? AND conversation_id IS NULL').run(id, owner);
    }
  }
  /** Unexpired guests only; newest first. */
  conversations(owner: string): ConversationSummary[] {
    return this.db.prepare('SELECT c.id,c.title,c.updated FROM conversations c JOIN guests g ON g.id=c.owner WHERE c.owner=? AND g.expires>? ORDER BY c.updated DESC,c.rowid DESC')
      .all(owner, Date.now()).map(row => ({ id: String(row.id), title: String(row.title), updated: Number(row.updated) }));
  }
  ownsConversation(owner: string, id: string) {
    return Boolean(this.db.prepare('SELECT 1 FROM conversations c JOIN guests g ON g.id=c.owner WHERE c.id=? AND c.owner=? AND g.expires>?').get(id, owner, Date.now()));
  }
  latestConversation(owner: string) { return this.conversations(owner)[0]?.id; }
  /** Creates a conversation, reusing the newest one when it is still empty. Oldest conversations beyond the cap are removed. */
  createConversation(owner: string): string {
    if (!this.db.prepare('SELECT 1 FROM guests WHERE id=? AND expires>?').get(owner, Date.now())) throw new Error('shopping_session_required');
    const latest = this.latestConversation(owner);
    if (latest && !this.db.prepare('SELECT 1 FROM chat_messages WHERE conversation_id=?').get(latest)) return latest;
    const id = randomUUID(), now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO conversations(id,owner,title,created,updated) VALUES(?,?,?,?,?)').run(id, owner, '', now, now);
      const stale = `SELECT id FROM conversations WHERE owner=? ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET ${MAX_CONVERSATIONS_PER_OWNER}`;
      this.db.prepare(`DELETE FROM chat_messages WHERE conversation_id IN (${stale})`).run(owner);
      this.db.prepare(`DELETE FROM conversations WHERE id IN (${stale})`).run(owner);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    return id;
  }
  /** Transcript of one conversation (default: the owner's newest). Unknown or foreign ids yield nothing. */
  chat(owner: string, conversationId?: string): ChatMessage[] {
    const id = conversationId ?? this.latestConversation(owner);
    if (!id || !this.ownsConversation(owner, id)) return [];
    return this.db.prepare('SELECT * FROM chat_messages WHERE conversation_id=? AND owner=? ORDER BY id').all(id, owner)
      .map(row => ({ role: row.role === 'model' ? 'model' : 'user', text: String(row.text), ...(row.results ? { results: JSON.parse(String(row.results)) } : {}) }));
  }
  appendChat(owner: string, message: ChatMessage, conversationId?: string) {
    if (!this.db.prepare('SELECT 1 FROM guests WHERE id=? AND expires>?').get(owner, Date.now())) throw new Error('shopping_session_required');
    const id = conversationId ?? this.latestConversation(owner) ?? this.createConversation(owner);
    if (!this.ownsConversation(owner, id)) throw new Error('conversation_not_found');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO chat_messages(owner,role,text,results,conversation_id) VALUES(?,?,?,?,?)').run(owner, message.role, message.text, message.results ? JSON.stringify(message.results) : null, id);
      this.db.prepare('DELETE FROM chat_messages WHERE conversation_id=? AND id NOT IN (SELECT id FROM chat_messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?)').run(id, id, MAX_MESSAGES_PER_CONVERSATION);
      this.db.prepare("UPDATE conversations SET updated=?,title=CASE WHEN title='' THEN ? ELSE title END WHERE id=?").run(Date.now(), message.role === 'user' ? titleOf(message.text) : 'Shopping activity', id);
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
