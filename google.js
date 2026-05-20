/* Google Identity Services (GIS) + Calendar + Drive 백업
   사용자가 자신의 OAuth Client ID를 설정에 넣어두면 동작합니다.
   필요한 스코프:
     - https://www.googleapis.com/auth/calendar.events  (오늘 일정 읽기/쓰기)
     - https://www.googleapis.com/auth/drive.file       (앱이 만든 파일만 접근)
*/

const Google = {
  tokenClient: null,
  accessToken: null,
  clientId: null,
  scopes: 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.file',

  async init() {
    const settings = await DB.getSettings();
    this.clientId = (settings && settings.googleClientId) || null;
    if (!this.clientId) return false;
    if (!window.google || !google.accounts || !google.accounts.oauth2) {
      console.warn('Google Identity Services 스크립트가 로드되지 않았습니다');
      return false;
    }
    this.tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: this.clientId,
      scope: this.scopes,
      callback: (resp) => {
        if (resp && resp.access_token) {
          this.accessToken = resp.access_token;
          window.dispatchEvent(new CustomEvent('google-signin', { detail: resp }));
        }
      }
    });
    return true;
  },

  signIn() {
    if (!this.tokenClient) throw new Error('먼저 설정에서 Google Client ID를 등록하세요');
    this.tokenClient.requestAccessToken({ prompt: 'consent' });
  },

  signOut() {
    if (this.accessToken && window.google) {
      google.accounts.oauth2.revoke(this.accessToken, () => {});
    }
    this.accessToken = null;
  },

  isSignedIn() { return !!this.accessToken; },

  async api(url, opts = {}) {
    if (!this.accessToken) throw new Error('Google 로그인 필요');
    const headers = Object.assign({
      'Authorization': `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json'
    }, opts.headers || {});
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Google API ${res.status}: ${t}`);
    }
    return res;
  },

  /* ===== Calendar ===== */
  async todayEvents() {
    const start = new Date(); start.setHours(0,0,0,0);
    const end = new Date(); end.setHours(23,59,59,999);
    const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?` +
      `timeMin=${encodeURIComponent(start.toISOString())}&timeMax=${encodeURIComponent(end.toISOString())}` +
      `&singleEvents=true&orderBy=startTime`;
    const res = await this.api(url);
    const data = await res.json();
    return (data.items || []).map((e) => ({
      id: e.id,
      summary: e.summary || '(제목 없음)',
      start: e.start.dateTime || e.start.date,
      end: e.end.dateTime || e.end.date,
      allDay: !e.start.dateTime
    }));
  },

  async createEvent({ summary, startISO, endISO, description }) {
    const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const body = {
      summary,
      description: description || '',
      start: { dateTime: startISO, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      end:   { dateTime: endISO,   timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    };
    const res = await this.api(url, { method: 'POST', body: JSON.stringify(body) });
    return res.json();
  },

  /* ===== Drive 백업 ===== */
  async findBackupFileId(name = 'haru-routine-backup.json') {
    const url = `https://www.googleapis.com/drive/v3/files?` +
      `q=${encodeURIComponent(`name='${name}' and trashed=false`)}&spaces=drive&fields=files(id,name,modifiedTime)`;
    const res = await this.api(url);
    const data = await res.json();
    return data.files && data.files[0] ? data.files[0].id : null;
  },

  async backupToDrive() {
    const data = await DB.exportAll();
    const name = 'haru-routine-backup.json';
    const existing = await this.findBackupFileId(name);
    const metadata = { name, mimeType: 'application/json' };
    const boundary = '-------haru' + Date.now();
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify(metadata) + `\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      JSON.stringify(data) + `\r\n` +
      `--${boundary}--`;

    const url = existing
      ? `https://www.googleapis.com/upload/drive/v3/files/${existing}?uploadType=multipart`
      : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
    const method = existing ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    });
    if (!res.ok) throw new Error(`백업 실패 ${res.status}: ${await res.text()}`);
    return res.json();
  },

  async restoreFromDrive() {
    const id = await this.findBackupFileId();
    if (!id) throw new Error('Drive에 백업 파일이 없습니다');
    const res = await this.api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
    const data = await res.json();
    await DB.importAll(data);
    return data;
  }
};

window.Google = Google;
