/* 알림 스케줄러
   - 메인 스레드의 setTimeout으로 정해진 시간을 잡고, 발사 시점에 SW에 메시지
   - 앱이 백그라운드로 가도 PWA로 설치되어 있으면 다음 알림 재계산
   - 약 알림: 오늘자 meds[0].takenAt가 null이면 10분 뒤 재알림 (최대 6회)
*/

const ALARM_KEYS = ['wake', 'med', 'review']; // 기상 / 약 / 취침전 리뷰

function pad(n) { return String(n).padStart(2, '0'); }
function fmtHM(h, m) { return `${pad(h)}:${pad(m)}`; }
function parseHM(s) { const [h, m] = s.split(':').map(Number); return { h, m }; }

/* 다음 발사 시각 (오늘 지나면 내일) */
function nextFireAt(timeStr) {
  const { h, m } = parseHM(timeStr);
  const now = new Date();
  const t = new Date(now);
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t;
}

const Scheduler = {
  timers: {}, // key -> timeout id
  snoozeCount: 0,

  async getSettings() {
    const defaults = {
      wakeTime: '06:30',
      medTime: '09:20',
      reviewTime: '22:00',
      medSnoozeMinutes: 10,
      medSnoozeMax: 6,
      enabled: true
    };
    const saved = await DB.getSettings();
    return Object.assign({}, defaults, saved || {});
  },

  async saveSettings(s) {
    await DB.setSettings(s);
    await this.scheduleAll();
  },

  async requestPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return await Notification.requestPermission();
  },

  clearAll() {
    Object.values(this.timers).forEach((t) => clearTimeout(t));
    this.timers = {};
  },

  async scheduleAll() {
    this.clearAll();
    const settings = await this.getSettings();
    if (!settings.enabled) return;
    if (Notification.permission !== 'granted') return;

    this.scheduleOne('wake', settings.wakeTime, '☀️ 좋은 아침! 기상 체크인', '오늘 기상·취침 기록하고 하루를 시작해요');
    this.scheduleOne('med', settings.medTime, '💊 약 먹을 시간', '먹고 나서 꼭 \"약 먹었어요\" 눌러주세요');
    this.scheduleOne('review', settings.reviewTime, '🌙 취침 전 하루 리뷰', '3줄만 적고 잠자리 준비해요');
  },

  scheduleOne(key, timeStr, title, body) {
    const fire = nextFireAt(timeStr);
    const delay = fire.getTime() - Date.now();
    this.timers[key] = setTimeout(async () => {
      await this.fire(key, title, body);
      // 발사 후 24시간 뒤에 다시 (다음날)
      this.scheduleOne(key, timeStr, title, body);
      // 약은 미확인 시 스누즈
      if (key === 'med') this.scheduleMedSnoozeIfNeeded();
    }, Math.max(1000, delay));
    console.log(`[scheduler] ${key} → ${fire.toLocaleString('ko-KR')} (${Math.round(delay/60000)}분 뒤)`);
  },

  async scheduleMedSnoozeIfNeeded() {
    const settings = await this.getSettings();
    this.snoozeCount = 0;
    const tick = async () => {
      const today = await DB.getDay(todayStr());
      const taken = today.meds && today.meds.length > 0 && today.meds[0].takenAt;
      if (taken) return; // 확인 완료
      if (this.snoozeCount >= settings.medSnoozeMax) return;
      this.snoozeCount++;
      await this.fire('med-snooze', '💊 약 아직 안 드셨어요', `${this.snoozeCount}번째 알림 · 잊지 마세요`);
      this.timers['med-snooze'] = setTimeout(tick, settings.medSnoozeMinutes * 60 * 1000);
    };
    this.timers['med-snooze'] = setTimeout(tick, settings.medSnoozeMinutes * 60 * 1000);
  },

  async fire(key, title, body) {
    const reg = await navigator.serviceWorker.getRegistration();
    const opts = {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: key, // 같은 종류는 1개만 유지
      renotify: true,
      data: { url: `./index.html?screen=${key}` }
    };
    if (reg && reg.showNotification) {
      await reg.showNotification(title, opts);
    } else if ('Notification' in window) {
      new Notification(title, opts);
    }
  }
};

window.Scheduler = Scheduler;
