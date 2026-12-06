import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { UnifiedLedger } from '../../../dist/finance/unified.js';

const LIMIT = 8 * 1024 * 1024;
const MAX_EVENTS = 2000;
const SCHEMA = 2;
function ownerId(owner) {
  if (typeof owner !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(owner)) throw new RangeError('OWNER_ID');
  return owner;
}
function aad(owner, revision) {
  return Buffer.from(JSON.stringify(['vyaj-local-checkpoint', SCHEMA, owner, revision]), 'utf8');
}
function anchor(owner, row) {
  return createHash('sha256').update(aad(owner, row.revision)).update(row.nonce).update(row.tag).update(row.ciphertext).digest('hex');
}
function assertAnchor(expected, actual) {
  if (expected === undefined) return;
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected) || !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))) throw new Error('CHECKPOINT_CONFLICT');
}
// स्वतंत्र encrypted reference store; key बाहेरून सुरक्षितपणे द्यावी. PIN किंवा Auth नाही.
export class EncryptedTransactionStore {
  #db;
  #key;
  #owner;
  #closed = false;
  constructor(path, owner, key) {
    this.#owner = ownerId(owner);
    if (typeof path !== 'string' || !path || path === ':memory:') throw new RangeError('DURABLE_PATH');
    if (!(key instanceof Uint8Array) || key.byteLength !== 32) throw new RangeError('KEY_LENGTH');
    this.#key = Buffer.from(key);
    try {
      this.#db = new DatabaseSync(path);
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      this.#transaction(() => {
        const version = this.#db.prepare('PRAGMA user_version').get().user_version;
        if (version === 0) {
          if (this.#db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get().n !== 0) throw new Error('UNKNOWN_SCHEMA');
          this.#db.exec(`CREATE TABLE secure_ledger(owner TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL CHECK(revision BETWEEN 0 AND 2000), nonce BLOB NOT NULL CHECK(length(nonce)=12), tag BLOB NOT NULL CHECK(length(tag)=16), ciphertext BLOB NOT NULL CHECK(length(ciphertext) BETWEEN 2 AND 8388608)) STRICT; PRAGMA user_version=2;`);
        } else if (version !== SCHEMA) throw new Error('SCHEMA_VERSION');
        this.#db.prepare('SELECT owner,revision,nonce,tag,ciphertext FROM secure_ledger LIMIT 0').all();
      });
    } catch (error) { this.#key.fill(0); this.#db?.close(); this.#closed = true; throw error; }
  }
  #transaction(work) {
    if (this.#closed) throw new Error('STORE_CLOSED');
    this.#db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.#db.exec('COMMIT'); return result; }
    catch (error) {
      try { this.#db.exec('ROLLBACK'); } catch { this.close(); }
      throw error;
    }
  }
  #seal(log) {
    const revision = log.length;
    const plain = Buffer.from(JSON.stringify(log), 'utf8');
    try {
      if (revision > MAX_EVENTS || plain.length > LIMIT) throw new RangeError('CHECKPOINT_LIMIT');
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', this.#key, nonce, {authTagLength:16});
      cipher.setAAD(aad(this.#owner, revision));
      const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
      return {revision, nonce, tag:cipher.getAuthTag(), ciphertext};
    } finally { plain.fill(0); }
  }
  #read(expectedAnchor) {
    const row = this.#db.prepare('SELECT revision,nonce,tag,ciphertext FROM secure_ledger WHERE owner=? AND length(ciphertext) BETWEEN 2 AND 8388608').get(this.#owner);
    if (!row) throw new Error('CHECKPOINT_MISSING');
    if (!Number.isSafeInteger(row.revision) || row.revision < 0 || row.revision > MAX_EVENTS || !(row.nonce instanceof Uint8Array) || row.nonce.length !== 12 || !(row.tag instanceof Uint8Array) || row.tag.length !== 16 || !(row.ciphertext instanceof Uint8Array)) throw new Error('CHECKPOINT_FORMAT');
    const digest = anchor(this.#owner, row);
    assertAnchor(expectedAnchor, digest);
    const decipher = createDecipheriv('aes-256-gcm', this.#key, row.nonce, {authTagLength:16});
    decipher.setAAD(aad(this.#owner,row.revision));
    decipher.setAuthTag(row.tag);
    let chunk, plain;
    try {
      chunk = decipher.update(row.ciphertext);
      plain = Buffer.concat([chunk, decipher.final()]);
      const log = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(plain));
      if (!Array.isArray(log) || log.length !== row.revision) throw new Error('CHECKPOINT_FORMAT');
      return {ledger:UnifiedLedger.restore(log), anchor:digest};
    } finally { chunk?.fill(0); plain?.fill(0); }
  }
  // रिकामे खाते तयार करणे स्पष्ट operation आहे; load हरवलेले खाते पुन्हा तयार करत नाही.
  initialize() {
    return this.#transaction(() => {
      if (this.#db.prepare('SELECT 1 FROM secure_ledger WHERE owner=?').get(this.#owner)) throw new Error('OWNER_EXISTS');
      const row = this.#seal([]);
      this.#db.prepare('INSERT INTO secure_ledger(owner,revision,nonce,tag,ciphertext) VALUES(?,?,?,?,?)').run(this.#owner,row.revision,row.nonce,row.tag,row.ciphertext);
      return anchor(this.#owner,row);
    });
  }
  load(expectedAnchor) {
    return this.#transaction(() => Object.freeze(this.#read(expectedAnchor)));
  }
  pending(expectedAnchor) {
    return this.#transaction(() => {
      const state = this.#read(expectedAnchor);
      // या टप्प्यात ACK नाही; सर्व events pending आहेत, म्हणून queue त्याच sealed log मधून मिळते.
      return Object.freeze({anchor:state.anchor, items:Object.freeze(state.ledger.snapshot().map((wire,i)=>Object.freeze({seq:i+1,wire})))});
    });
  }
  commit(events, expectedRevision, expectedAnchor) {
    return this.#transaction(() => {
      const {ledger, anchor:previous} = this.#read(expectedAnchor);
      const result = ledger.commit(events,expectedRevision);
      if (result.posted === 0) return Object.freeze({...result,anchor:previous});
      const row = this.#seal(ledger.snapshot());
      const updated = this.#db.prepare('UPDATE secure_ledger SET revision=?,nonce=?,tag=?,ciphertext=? WHERE owner=?').run(row.revision,row.nonce,row.tag,row.ciphertext,this.#owner);
      if (updated.changes !== 1) throw new Error('CHECKPOINT_WRITE');
      return Object.freeze({...result,anchor:anchor(this.#owner,row)});
    });
  }
  close() {
    if (!this.#closed) { this.#closed = true; this.#key.fill(0); this.#db.close(); }
  }
}
