/* IndexedDB 래퍼 - 일자별 체크인 로그 + 아이디어 캡처 + 클러스터 */
const DB_NAME = 'haru-routine';
const DB_VER = 2;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('days')) {
        db.createObjectStore('days', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('journal')) {
        db.createObjectStore('journal', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('captures')) {
        const cs = db.createObjectStore('captures', { keyPath: 'id', autoIncrement: true });
        cs.createIndex('createdAt', 'createdAt');
        cs.createIndex('source', 'source');
      }
      if (!db.objectStoreNames.contains('clusters')) {
        db.createObjectStore('clusters', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

async function getStore(store, mode = 'readonly') {
  const db = await openDB();
  return db.transaction(store, mode).objectStore(store);
}

const DB = {
  async getDay(date) {
    const s = await getStore('days');
    return new Promise((res) => {
      const r = s.get(date);
      r.onsuccess = () => res(r.result || { date, wake: null, bed: null, youtubeStart: null, meds: [], tasks: [], review: null });
      r.onerror = () => res(null);
    });
  },
  async putDay(day) {
    const s = await getStore('days', 'readwrite');
    return new Promise((res, rej) => {
      const r = s.put(day);
      r.onsuccess = () => res();
      r.onerror = (e) => rej(e.target.error);
    });
  },
  async allDays() {
    const s = await getStore('days');
    return new Promise((res) => {
      const out = [];
      s.openCursor().onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) { out.push(cur.value); cur.continue(); } else res(out);
      };
    });
  },
  async getJournal(date) {
    const s = await getStore('journal');
    return new Promise((res) => {
      const r = s.get(date);
      r.onsuccess = () => res(r.result || null);
    });
  },
  async putJournal(date, text) {
    const s = await getStore('journal', 'readwrite');
    return new Promise((res) => {
      const r = s.put({ date, text, updatedAt: new Date().toISOString() });
      r.onsuccess = () => res();
    });
  },
  async allJournal() {
    const s = await getStore('journal');
    return new Promise((res) => {
      const out = [];
      s.openCursor().onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) { out.push(cur.value); cur.continue(); } else res(out);
      };
    });
  },
  async getSettings() {
    const s = await getStore('kv');
    return new Promise((res) => {
      const r = s.get('settings');
      r.onsuccess = () => res(r.result ? r.result.value : null);
    });
  },
  async setSettings(settings) {
    const s = await getStore('kv', 'readwrite');
    return new Promise((res) => {
      const r = s.put({ key: 'settings', value: settings });
      r.onsuccess = () => res();
    });
  },
  /* Captures */
  async addCapture(cap) {
    const s = await getStore('captures', 'readwrite');
    return new Promise((res, rej) => {
      const row = Object.assign({}, cap, { createdAt: new Date().toISOString() });
      const r = s.add(row);
      r.onsuccess = () => res(r.result);
      r.onerror = (e) => rej(e.target.error);
    });
  },
  async updateCapture(id, patch) {
    const s = await getStore('captures', 'readwrite');
    return new Promise((res, rej) => {
      const g = s.get(id);
      g.onsuccess = () => {
        const row = g.result; if (!row) return rej(new Error('not found'));
        Object.assign(row, patch, { updatedAt: new Date().toISOString() });
        const p = s.put(row);
        p.onsuccess = () => res();
        p.onerror = (e) => rej(e.target.error);
      };
    });
  },
  async deleteCapture(id) {
    const s = await getStore('captures', 'readwrite');
    return new Promise((res, rej) => {
      const r = s.delete(id);
      r.onsuccess = () => res();
      r.onerror = (e) => rej(e.target.error);
    });
  },
  async allCaptures() {
    const s = await getStore('captures');
    return new Promise((res) => {
      const out = [];
      s.openCursor(null, 'prev').onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) { out.push(cur.value); cur.continue(); } else res(out);
      };
    });
  },
  async getCapture(id) {
    const s = await getStore('captures');
    return new Promise((res) => {
      const r = s.get(id);
      r.onsuccess = () => res(r.result || null);
    });
  },
  /* Clusters */
  async addCluster(cluster) {
    const s = await getStore('clusters', 'readwrite');
    return new Promise((res) => {
      const row = Object.assign({ captureIds: [], createdAt: new Date().toISOString() }, cluster);
      const r = s.add(row);
      r.onsuccess = () => res(r.result);
    });
  },
  async updateCluster(id, patch) {
    const s = await getStore('clusters', 'readwrite');
    return new Promise((res) => {
      const g = s.get(id);
      g.onsuccess = () => {
        const row = g.result; if (!row) return res();
        Object.assign(row, patch);
        s.put(row).onsuccess = () => res();
      };
    });
  },
  async deleteCluster(id) {
    const s = await getStore('clusters', 'readwrite');
    return new Promise((res) => { s.delete(id).onsuccess = () => res(); });
  },
  async allClusters() {
    const s = await getStore('clusters');
    return new Promise((res) => {
      const out = [];
      s.openCursor().onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) { out.push(cur.value); cur.continue(); } else res(out);
      };
    });
  },
  /* Export / Import */
  async exportAll() {
    const [days, journal, settings, captures, clusters] = await Promise.all([
      this.allDays(), this.allJournal(), this.getSettings(),
      this.allCaptures(), this.allClusters()
    ]);
    const safeCaptures = captures.map(c => {
      const o = Object.assign({}, c);
      if (o.audioBlob) { o.hadAudio = true; delete o.audioBlob; }
      return o;
    });
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      days, journal, settings: settings || {},
      captures: safeCaptures,
      clusters
    };
  },
  async importAll(data) {
    if (!data || (data.version !== 1 && data.version !== 2)) throw new Error('지원하지 않는 백업 형식');
    if (Array.isArray(data.days)) for (const d of data.days) await this.putDay(d);
    if (Array.isArray(data.journal)) for (const j of data.journal) await this.putJournal(j.date, j.text);
    if (data.settings) await this.setSettings(data.settings);
    if (Array.isArray(data.captures)) {
      for (const c of data.captures) {
        const row = Object.assign({}, c); delete row.id;
        await this.addCapture(row);
      }
    }
    if (Array.isArray(data.clusters)) {
      for (const cl of data.clusters) {
        const row = Object.assign({}, cl); delete row.id;
        await this.addCluster(row);
      }
    }
  }
};

function todayStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

function yesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayStr(d);
}

window.DB = DB;
window.todayStr = todayStr;
window.yesterdayStr = yesterdayStr;
