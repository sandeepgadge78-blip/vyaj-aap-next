import { DatabaseSync } from 'node:sqlite';
import { UnifiedLedger } from '../../../dist/finance/unified.js';

// फक्त synthetic demo: मालकाचा ID हा partition आहे, authentication नाही.
function ownerId(owner) {
  if (typeof owner !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(owner)) throw new RangeError('OWNER_ID');
  return owner;
}
const MAX_EVENTS = 2000;
export class SqliteTransactionStore {
  #db;
  #closed = false;
  constructor(path) {
    if (typeof path !== 'string' || !path || path === ':memory:') throw new RangeError('DURABLE_PATH');
    this.#db = new DatabaseSync(path);
    try {
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;');
      this.#transaction(() => {
        const version = this.#db.prepare('PRAGMA user_version').get().user_version;
        if (version === 0) {
          if (this.#db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get().n !== 0) throw new Error('UNKNOWN_SCHEMA');
          this.#db.exec(`CREATE TABLE events(owner TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq BETWEEN 1 AND 2000), wire TEXT NOT NULL CHECK(length(wire) BETWEEN 1 AND 32768), PRIMARY KEY(owner,seq)) STRICT;
CREATE TABLE outbox(owner TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(owner,seq), FOREIGN KEY(owner,seq) REFERENCES events(owner,seq)) STRICT;
PRAGMA user_version=1;`);
        } else if (version !== 1) throw new Error('SCHEMA_VERSION');
        this.#db.prepare('SELECT owner,seq,wire FROM events LIMIT 0').all();
        this.#db.prepare('SELECT owner,seq FROM outbox LIMIT 0').all();
      });
    } catch (error) { this.#db.close(); this.#closed = true; throw error; }
  }
  #transaction(work) {
    if (this.#closed) throw new Error('STORE_CLOSED');
    this.#db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.#db.exec('COMMIT'); return result; }
    catch (error) { try { this.#db.exec('ROLLBACK'); } catch { this.#closed = true; this.#db.close(); } throw error; }
  }
  #read(owner) {
    const rows = this.#db.prepare('SELECT seq,wire FROM events WHERE owner=? ORDER BY seq LIMIT 2001').all(owner);
    const queue = this.#db.prepare('SELECT seq FROM outbox WHERE owner=? ORDER BY seq LIMIT 2001').all(owner);
    if (rows.length > MAX_EVENTS || rows.length !== queue.length) throw new Error('OUTBOX_INTEGRITY');
    for (let i=0;i<rows.length;i++) {
      if (rows[i].seq !== i+1 || queue[i].seq !== i+1) throw new Error('SEQUENCE_INTEGRITY');
    }
    return UnifiedLedger.restore(rows.map(r=>r.wire));
  }
  load(owner) {
    const key=ownerId(owner);
    return this.#transaction(()=>this.#read(key));
  }
  pending(owner) {
    const key=ownerId(owner);
    return this.#transaction(()=>Object.freeze(this.#read(key).snapshot().map((wire,i)=>Object.freeze({seq:i+1,wire}))));
  }
  commit(owner,events,expected) {
    const key=ownerId(owner);
    return this.#transaction(()=>{
      const ledger=this.#read(key),before=ledger.snapshot().length;
      const result=ledger.commit(events,expected),after=ledger.snapshot();
      const insert=this.#db.prepare('INSERT INTO events(owner,seq,wire) VALUES(?,?,?)');
      const enqueue=this.#db.prepare('INSERT INTO outbox(owner,seq) VALUES(?,?)');
      // event आणि outbox एकाच SQL transaction मध्ये; ACK देणारा remote protocol अजून नाही.
      for(let i=before;i<after.length;i++){insert.run(key,i+1,after[i]);enqueue.run(key,i+1);}
      return result;
    });
  }
  close(){if(!this.#closed){this.#db.close();this.#closed=true;}}
}
