/* 메인 앱 로직 */
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

function toast(msg, ms = 1800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

function fmtTime(d) {
  if (!d) return '';
  const x = new Date(d);
  return `${String(x.getHours()).padStart(2,'0')}:${String(x.getMinutes()).padStart(2,'0')}`;
}

function escapeHTML(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

const TITLES = { wake: '아침 체크인', med: '약 체크인', review: '취침 전 리뷰', notes: '노트 (아이디어 함)', settings: '설정', loop: '루프 탈출' };
function showScreen(name) {
  $$('.screen').forEach((s) => s.classList.remove('active'));
  $('#screen-' + name).classList.add('active');
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.screen === name));
  $('#screenTitle').textContent = TITLES[name] || '';
  if (name === 'wake') renderWake();
  if (name === 'med') renderMed();
  if (name === 'review') renderReview();
  if (name === 'notes') renderNotes();
  if (name === 'loop') renderLoop();
  if (name === 'settings') renderSettings();
}

$$('.tabbar button').forEach((b) => b.addEventListener('click', () => showScreen(b.dataset.screen)));

function pickInitialScreen() {
  const url = new URL(location.href);
  const s = url.searchParams.get('screen');
  if (s && ['wake','med','review','notes','loop','settings'].includes(s)) return s;
  const h = new Date().getHours();
  if (h < 9) return 'wake';
  if (h < 12) return 'med';
  if (h >= 20) return 'review';
  return 'wake';
}

/* ===== 1. 아침 ===== */
async function renderWake() {
  const day = await DB.getDay(todayStr());
  const wakeBox = $('#wakeStatus');
  if (day.wake) {
    wakeBox.innerHTML = `<div class="status-done">✅ 기상 기록됨 · <span class="big-time" style="font-size:20px">${fmtTime(day.wake)}</span></div>`;
    $('#btnWake').textContent = '기상 시각 다시 찍기';
  } else {
    wakeBox.innerHTML = `<div class="status-warn">⏰ 아직 기상 도장을 안 찍었어요</div>`;
    $('#btnWake').textContent = '지금 기상 도장 찍기';
  }
  const yesterday = await DB.getDay(yesterdayStr());
  if (yesterday.bed) $('#bedTime').value = fmtTime(yesterday.bed);
  if (yesterday.youtubeStart) $('#ytStart').value = fmtTime(yesterday.youtubeStart);
  const j = await DB.getJournal(yesterdayStr());
  if (j && j.text) {
    $('#journalStatus').innerHTML = `<div class="status-done">✅ 어제 일기 있음</div><div class="quote" style="margin-top:8px">${escapeHTML(j.text).slice(0, 200)}</div>`;
    $('#lateJournal').value = j.text;
  } else {
    $('#journalStatus').innerHTML = `<div class="status-warn">⚠️ 어제 일기 비어있음 · 지금 3줄만 적기</div>`;
    $('#lateJournal').value = '';
  }
  await renderTodayEvents();
  renderTaskList(day.tasks || []);
}

async function renderTodayEvents() {
  const box = $('#todayEvents');
  if (!Google.isSignedIn()) {
    box.innerHTML = '<div class="sub">Google 로그인하면 오늘 일정이 여기에 보여요</div>';
    return;
  }
  try {
    const events = await Google.todayEvents();
    if (events.length === 0) { box.innerHTML = '<div class="sub">오늘 캘린더 일정 없음</div>'; return; }
    box.innerHTML = events.map((e) => {
      const t = e.allDay ? '하루 종일' : `${fmtTime(e.start)} ~ ${fmtTime(e.end)}`;
      return `<div class="event"><div>${escapeHTML(e.summary)}</div><div class="time">${t}</div></div>`;
    }).join('');
  } catch (err) {
    box.innerHTML = `<div class="sub">캘린더 불러오기 실패: ${escapeHTML(err.message)}</div>`;
  }
}

function renderTaskList(tasks) {
  const ul = $('#taskList');
  ul.innerHTML = '';
  tasks.forEach((t, i) => {
    const li = document.createElement('li');
    if (t.done) li.classList.add('done');
    li.innerHTML = `<input type="checkbox" ${t.done ? 'checked' : ''}/><span class="txt">${escapeHTML(t.text)}</span><button class="btn ghost" style="min-height:36px;max-width:60px">×</button>`;
    li.querySelector('input').addEventListener('change', async (e) => {
      const day = await DB.getDay(todayStr());
      day.tasks[i].done = e.target.checked;
      await DB.putDay(day);
      renderTaskList(day.tasks);
    });
    li.querySelector('button').addEventListener('click', async () => {
      const day = await DB.getDay(todayStr());
      day.tasks.splice(i, 1);
      await DB.putDay(day);
      renderTaskList(day.tasks);
    });
    ul.appendChild(li);
  });
}

$('#btnWake').addEventListener('click', async () => {
  const day = await DB.getDay(todayStr());
  day.wake = new Date().toISOString();
  await DB.putDay(day);
  toast('기상 도장 찍힘!');
  renderWake(); updateStreak();
});

$('#btnSaveBed').addEventListener('click', async () => {
  const bed = $('#bedTime').value;
  const yt = $('#ytStart').value;
  if (!bed) { toast('취침 시각을 입력하세요'); return; }
  const y = await DB.getDay(yesterdayStr());
  const base = new Date(); base.setDate(base.getDate() - 1);
  const [bh, bm] = bed.split(':').map(Number);
  const bedDate = new Date(base); bedDate.setHours(bh, bm, 0, 0);
  if (bh < 6) bedDate.setDate(bedDate.getDate() + 1);
  y.bed = bedDate.toISOString();
  if (yt) {
    const [yh, ym] = yt.split(':').map(Number);
    const ytDate = new Date(base); ytDate.setHours(yh, ym, 0, 0);
    y.youtubeStart = ytDate.toISOString();
  } else { y.youtubeStart = null; }
  await DB.putDay(y);
  toast('어제 기록 저장됨');
});

$('#btnSaveJournal').addEventListener('click', async () => {
  const text = $('#lateJournal').value.trim();
  if (!text) { toast('내용을 입력하세요'); return; }
  await DB.putJournal(yesterdayStr(), text);
  toast('일기 저장됨'); renderWake();
});

$('#btnAddTask').addEventListener('click', async () => {
  const v = $('#newTask').value.trim();
  if (!v) return;
  const day = await DB.getDay(todayStr());
  day.tasks = day.tasks || [];
  day.tasks.push({ text: v, done: false, createdAt: new Date().toISOString() });
  await DB.putDay(day);
  $('#newTask').value = '';
  renderTaskList(day.tasks);
});

/* ===== 2. 약 ===== */
async function renderMed() {
  const day = await DB.getDay(todayStr());
  const taken = day.meds && day.meds.length > 0 && day.meds[0].takenAt;
  const box = $('#medStatus');
  if (taken) {
    box.innerHTML = `<div class="status-done">✅ 오늘 약 복용 완료 · <span class="big-time" style="font-size:20px">${fmtTime(day.meds[0].takenAt)}</span></div>`;
    $('#btnMedTaken').textContent = '이미 먹었어요 (다시 도장 안 됨)';
    $('#btnMedTaken').disabled = true;
  } else {
    box.innerHTML = `<div class="status-warn">⏰ 아직 약 안 먹음 · 지금이 적기예요</div>`;
    $('#btnMedTaken').textContent = '방금 약 먹었어요';
    $('#btnMedTaken').disabled = false;
  }
  const hist = $('#medHistory');
  hist.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const ds = todayStr(d);
    const dd = await DB.getDay(ds);
    const t = dd.meds && dd.meds[0] && dd.meds[0].takenAt;
    hist.innerHTML += `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)"><span>${ds.slice(5)}</span><span>${t ? '✅ ' + fmtTime(t) : '❌ 미복용'}</span></div>`;
  }
}

$('#btnMedTaken').addEventListener('click', async () => {
  const day = await DB.getDay(todayStr());
  if (day.meds && day.meds[0] && day.meds[0].takenAt) { toast('이미 도장 찍혔어요'); return; }
  day.meds = [{ takenAt: new Date().toISOString() }];
  await DB.putDay(day);
  toast('약 복용 도장 찍힘! 잘했어요 👍'); renderMed();
});

$('#btnMedReset').addEventListener('click', async () => {
  if (!confirm('오늘 약 복용 기록을 지울까요?')) return;
  const day = await DB.getDay(todayStr());
  day.meds = [];
  await DB.putDay(day); renderMed(); toast('취소됨');
});

$('#btnMedSnooze').addEventListener('click', () => {
  setTimeout(() => Scheduler.fire('med-snooze', '💊 약 알림 (스누즈)', '이제 드실 시간이에요'), 10 * 60 * 1000);
  toast('10분 뒤 다시 알릴게요');
});

/* ===== 3. 리뷰 ===== */
async function renderReview() {
  const day = await DB.getDay(todayStr());
  if (day.review) {
    $('#rGood').value = day.review.good || '';
    $('#rBad').value = day.review.bad || '';
    $('#rNext').value = day.review.next || '';
  }
  const sum = $('#todaySummary');
  const wake = day.wake ? fmtTime(day.wake) : '미기록';
  const med = day.meds && day.meds[0] && day.meds[0].takenAt ? fmtTime(day.meds[0].takenAt) : '미복용';
  const tasksDone = (day.tasks || []).filter((t) => t.done).length;
  const tasksTotal = (day.tasks || []).length;
  sum.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <div><div class="chip">기상</div><div class="big-time" style="font-size:18px">${wake}</div></div>
    <div><div class="chip">약</div><div class="big-time" style="font-size:18px">${med}</div></div>
    <div><div class="chip">할 일</div><div class="big-time" style="font-size:18px">${tasksDone}/${tasksTotal}</div></div>
    <div><div class="chip">일기</div><div class="big-time" style="font-size:18px">${day.review ? '✅' : '⏳'}</div></div>
    </div>`;
}

$('#btnSaveReview').addEventListener('click', async () => {
  const day = await DB.getDay(todayStr());
  day.review = { good: $('#rGood').value.trim(), bad: $('#rBad').value.trim(), next: $('#rNext').value.trim(), at: new Date().toISOString() };
  await DB.putDay(day);
  await DB.putJournal(todayStr(), `좋았던 것: ${day.review.good}\n아쉬운 것: ${day.review.bad}\n내일 1순위: ${day.review.next}`);
  toast('하루 마무리 저장됨. 푹 쉬세요 🌙'); renderReview(); updateStreak();
  if (Google.isSignedIn()) {
    try {
      const start = new Date(); const end = new Date(start.getTime() + 30*60*1000);
      await Google.createEvent({ summary: '🌙 잠자리 준비', startISO: start.toISOString(), endISO: end.toISOString(), description: '하루 루틴 앱 자동 등록' });
    } catch (e) { console.warn(e); }
  }
});

/* ===== 4. 설정 ===== */
async function renderSettings() {
  const s = await Scheduler.getSettings();
  $('#wakeTime').value = s.wakeTime;
  $('#medTime').value = s.medTime;
  $('#reviewTime').value = s.reviewTime;
  $('#medSnoozeMinutes').value = s.medSnoozeMinutes;
  $('#googleClientId').value = s.googleClientId || '';
  $('#googleStatus').textContent = Google.isSignedIn() ? '✅ Google 로그인됨' : '🔓 로그인 필요';
}

$('#btnSaveSettings').addEventListener('click', async () => {
  const cur = await Scheduler.getSettings();
  await Scheduler.saveSettings(Object.assign({}, cur, {
    wakeTime: $('#wakeTime').value || '06:30',
    medTime: $('#medTime').value || '09:20',
    reviewTime: $('#reviewTime').value || '22:00',
    medSnoozeMinutes: Number($('#medSnoozeMinutes').value) || 10
  }));
  toast('알림 설정 저장됨');
});

$('#btnEnableNotif').addEventListener('click', async () => {
  const p = await Scheduler.requestPermission();
  if (p === 'granted') {
    await Scheduler.scheduleAll();
    toast('알림 권한 허용됨!');
    Scheduler.fire('test', '✅ 알림 테스트', '이렇게 알림이 옵니다');
  } else if (p === 'denied') toast('알림 권한 거부됨');
  else toast('알림이 지원되지 않습니다');
});

$('#btnGoogleSave').addEventListener('click', async () => {
  const cur = await Scheduler.getSettings();
  const id = $('#googleClientId').value.trim();
  await DB.setSettings(Object.assign({}, cur, { googleClientId: id }));
  toast('Client ID 저장됨. 새로고침 권장');
});

$('#btnGoogleSignIn').addEventListener('click', async () => {
  try { const ok = await Google.init(); if (!ok) { toast('먼저 Client ID를 저장하세요'); return; } Google.signIn(); }
  catch (e) { toast(e.message); }
});

window.addEventListener('google-signin', () => { toast('Google 로그인 성공'); renderSettings(); });

$('#btnBackup').addEventListener('click', async () => {
  try { await Google.backupToDrive(); toast('Drive에 백업 완료'); }
  catch (e) { toast('백업 실패: ' + e.message); }
});

$('#btnRestore').addEventListener('click', async () => {
  if (!confirm('Drive의 백업으로 덮어쓸까요?')) return;
  try { await Google.restoreFromDrive(); toast('복원 완료'); showScreen('wake'); }
  catch (e) { toast('복원 실패: ' + e.message); }
});

$('#btnExport').addEventListener('click', async () => {
  const data = await DB.exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `haru-routine-${todayStr()}.json`;
  a.click();
});

$('#btnImport').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const data = JSON.parse(await f.text()); await DB.importAll(data); toast('가져오기 완료'); showScreen('wake'); }
  catch (err) { toast('가져오기 실패: ' + err.message); }
});

$('#howto').addEventListener('click', (e) => {
  e.preventDefault();
  alert('1. https://console.cloud.google.com → 새 프로젝트\n2. Calendar API, Drive API 사용 설정\n3. OAuth 동의 화면 (External, 테스트 사용자에 본인 이메일)\n4. 사용자 인증 정보 → OAuth 클라이언트 ID (웹 애플리케이션)\n   승인된 JavaScript 원본에 이 페이지 URL 추가\n5. Client ID 복사해서 위에 붙여넣고 저장\n\n자세한 안내는 README.md 참고');
});

/* ===== 스트릭 ===== */
async function updateStreak() {
  const days = await DB.allDays();
  let count = 0;
  for (let i = 0; i < 90; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = todayStr(d);
    const dd = days.find((x) => x.date === k);
    if (dd && (dd.wake || (dd.meds && dd.meds[0] && dd.meds[0].takenAt))) count++;
    else if (i > 0) break;
  }
  $('#streak').textContent = `🔥 ${count}일`;
}

/* ===== 캡처 모달 (FAB) ===== */
let capState = { audioBlob: null, isRecording: false, isMic: false };

function openCapture(prefillText = '') {
  $('#capText').value = prefillText;
  $('#capLive').style.display = 'none';
  $('#capLive').textContent = '';
  $('#micStatus').style.display = 'none';
  capState = { audioBlob: null, isRecording: false, isMic: false };
  $('#fab').classList.remove('recording');
  $('#capModal').classList.add('show');
  setTimeout(() => $('#capText').focus(), 100);
}

function closeCapture() {
  if (capState.isMic) Capture.stopSTT();
  if (capState.isRecording) Capture.stopRecording();
  $('#capModal').classList.remove('show');
  $('#fab').classList.remove('recording');
}

$('#fab').addEventListener('click', () => openCapture());
$('#btnCapCancel').addEventListener('click', closeCapture);
$('#capModal').addEventListener('click', (e) => { if (e.target.id === 'capModal') closeCapture(); });

$('#btnMic').addEventListener('click', () => {
  if (capState.isMic) {
    Capture.stopSTT(); capState.isMic = false;
    $('#micStatus').style.display = 'none';
    $('#btnMic').textContent = '🎤 받아쓰기'; return;
  }
  if (!Capture.supportsSTT()) { toast('이 브라우저는 받아쓰기 미지원 → 녹음 사용'); return; }
  $('#capLive').style.display = 'block';
  $('#micStatus').style.display = 'flex';
  $('#micStatusText').textContent = '말하세요... (한국어)';
  $('#btnMic').textContent = '⏸ 받아쓰기 중지';
  capState.isMic = true;
  const ok = Capture.startSTT(
    (partial) => { $('#capLive').textContent = partial; },
    (finalText) => {
      capState.isMic = false;
      $('#btnMic').textContent = '🎤 받아쓰기';
      $('#micStatus').style.display = 'none';
      const cur = $('#capText').value.trim();
      $('#capText').value = (cur ? cur + '\n' : '') + finalText;
      $('#capLive').style.display = 'none';
    },
    (err) => {
      capState.isMic = false;
      $('#btnMic').textContent = '🎤 받아쓰기';
      $('#micStatus').style.display = 'none';
      toast('받아쓰기 실패: ' + (err.error || err.message || '알 수 없음'));
    }
  );
  if (!ok) { capState.isMic = false; $('#btnMic').textContent = '🎤 받아쓰기'; }
});

$('#btnRec').addEventListener('click', async () => {
  if (capState.isRecording) {
    capState.audioBlob = await Capture.stopRecording();
    capState.isRecording = false;
    $('#btnRec').textContent = '⏺ 녹음';
    $('#micStatus').style.display = 'none';
    $('#fab').classList.remove('recording');
    toast('녹음 저장됨 (저장 버튼 누르면 확정)'); return;
  }
  try {
    await Capture.startRecording();
    capState.isRecording = true;
    $('#btnRec').textContent = '⏹ 녹음 중지';
    $('#micStatus').style.display = 'flex';
    $('#micStatusText').textContent = '녹음 중...';
    $('#fab').classList.add('recording');
  } catch (e) { toast('녹음 실패: ' + e.message); }
});

$('#btnCapSave').addEventListener('click', async () => {
  const text = $('#capText').value.trim();
  if (!text && !capState.audioBlob) { toast('내용이 비어 있어요'); return; }
  await Capture.save({ text, audioBlob: capState.audioBlob, source: 'capture' });
  toast('💡 저장됨');
  closeCapture();
  if ($('#screen-notes').classList.contains('active')) renderNotes();
});

let fabHoldTimer = null;
$('#fab').addEventListener('pointerdown', () => {
  fabHoldTimer = setTimeout(async () => {
    openCapture();
    setTimeout(() => $('#btnRec').click(), 200);
  }, 500);
});
$('#fab').addEventListener('pointerup', () => { if (fabHoldTimer) clearTimeout(fabHoldTimer); });
$('#fab').addEventListener('pointerleave', () => { if (fabHoldTimer) clearTimeout(fabHoldTimer); });

/* ===== 노트함 ===== */
let capFilter = { q: '', tag: null };

async function renderNotes() {
  const all = await DB.allCaptures();
  const tagCount = {};
  all.forEach(c => (c.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
  const sortedTags = Object.entries(tagCount).sort((a, b) => b[1] - a[1]);
  $('#tagCloud').innerHTML = sortedTags.length
    ? sortedTags.map(([t, n]) => `<span class="chip" data-tag="${escapeHTML(t)}" style="cursor:pointer">#${escapeHTML(t)} ${n}</span>`).join('')
    : '<div class="sub">아직 태그가 없어요. 메모에 #키워드 를 넣어보세요.</div>';
  $$('#tagCloud .chip').forEach(c => c.addEventListener('click', () => {
    capFilter.tag = c.dataset.tag === capFilter.tag ? null : c.dataset.tag;
    renderNotes();
  }));

  const q = ($('#capSearch').value || '').trim().toLowerCase();
  capFilter.q = q;
  const filtered = all.filter(c => {
    if (capFilter.tag && !(c.tags || []).includes(capFilter.tag)) return false;
    if (q) {
      const hay = (c.text || '').toLowerCase() + ' ' + (c.tags || []).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const list = $('#captureList');
  if (filtered.length === 0) {
    list.innerHTML = '<div class="sub">표시할 메모가 없어요. + 버튼으로 추가해보세요.</div>';
  } else {
    list.innerHTML = '';
    for (const c of filtered) {
      const div = document.createElement('div');
      div.className = 'cap' + (c.source === 'loop' ? ' loop' : '');
      const when = new Date(c.createdAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const tagsHTML = (c.tags || []).map(t => `<span class="tag">#${escapeHTML(t)}</span>`).join('');
      div.innerHTML = `
        <div class="meta">
          <span>${when}</span>
          ${c.source === 'loop' ? '<span class="chip" style="background:rgba(181,101,29,.15);color:var(--review);border-color:transparent">루프</span>' : ''}
          ${c.audioBlob || c.hadAudio ? '<span>🎤</span>' : ''}
        </div>
        <div class="body">${escapeHTML(c.text || '(음성만)')}</div>
        <div class="tags">${tagsHTML}</div>
        <div class="ops">
          <button class="btn ghost" data-act="edit">편집</button>
          <button class="btn ghost" data-act="cluster">묶음에 추가</button>
          <button class="btn ghost danger" data-act="del">삭제</button>
        </div>`;
      if (c.audioBlob) {
        const url = URL.createObjectURL(c.audioBlob);
        const audio = document.createElement('audio');
        audio.controls = true; audio.src = url;
        div.insertBefore(audio, div.querySelector('.tags'));
      }
      div.querySelector('[data-act="edit"]').addEventListener('click', async () => {
        const t = prompt('내용 편집', c.text || ''); if (t === null) return;
        await DB.updateCapture(c.id, { text: t, tags: Capture.extractTags(t) });
        renderNotes();
      });
      div.querySelector('[data-act="del"]').addEventListener('click', async () => {
        if (!confirm('이 메모를 삭제할까요?')) return;
        await DB.deleteCapture(c.id); renderNotes();
      });
      div.querySelector('[data-act="cluster"]').addEventListener('click', async () => {
        const clusters = await DB.allClusters();
        if (clusters.length === 0) { toast('먼저 클러스터를 만드세요'); return; }
        const names = clusters.map((cl, i) => `${i + 1}. ${cl.name}`).join('\n');
        const pick = prompt('어느 묶음에?\n' + names, '1');
        const idx = Number(pick) - 1;
        if (isNaN(idx) || !clusters[idx]) return;
        const cl = clusters[idx];
        if (!cl.captureIds.includes(c.id)) cl.captureIds.push(c.id);
        await DB.updateCluster(cl.id, { captureIds: cl.captureIds });
        toast(`"${cl.name}"에 추가됨`); renderNotes();
      });
      list.appendChild(div);
    }
  }

  const clusters = await DB.allClusters();
  const clBox = $('#clusterList');
  if (clusters.length === 0) {
    clBox.innerHTML = '<div class="sub">아직 묶음이 없어요.</div>';
  } else {
    clBox.innerHTML = clusters.map(cl => `
      <div class="cluster">
        <h4>${escapeHTML(cl.name)}</h4>
        <div class="count">${(cl.captureIds || []).length}개 메모</div>
        <div class="row" style="margin-top:8px">
          <button class="btn ghost" data-cl="${cl.id}" data-op="view">열기</button>
          <button class="btn ghost" data-cl="${cl.id}" data-op="md">마크다운</button>
          <button class="btn ghost danger" data-cl="${cl.id}" data-op="del">삭제</button>
        </div>
      </div>`).join('');
    $$('#clusterList [data-cl]').forEach(b => b.addEventListener('click', async () => {
      const id = Number(b.dataset.cl);
      const cl = clusters.find(x => x.id === id);
      if (b.dataset.op === 'del') {
        if (!confirm(`"${cl.name}" 묶음을 삭제할까요? (메모는 보존됨)`)) return;
        await DB.deleteCluster(id); renderNotes(); return;
      }
      const items = (cl.captureIds || []).map(cid => all.find(c => c.id === cid)).filter(Boolean);
      if (b.dataset.op === 'view') {
        alert(`📚 ${cl.name}\n\n` + items.map((c, i) => `${i+1}. ${(c.text||'(음성)').slice(0, 80)}`).join('\n'));
      }
      if (b.dataset.op === 'md') {
        const md = `# ${cl.name}\n\n` + items.map(c => {
          const when = new Date(c.createdAt).toLocaleString('ko-KR');
          return `## ${when}\n${c.text || '(음성 메모)'}\n${(c.tags||[]).map(t=>`#${t}`).join(' ')}\n`;
        }).join('\n');
        downloadFile(`${cl.name}.md`, md, 'text/markdown');
      }
    }));
  }
}

$('#capSearch').addEventListener('input', () => {
  clearTimeout(window._csT);
  window._csT = setTimeout(renderNotes, 200);
});
$('#btnCapClear').addEventListener('click', () => {
  $('#capSearch').value = ''; capFilter = { q: '', tag: null }; renderNotes();
});
$('#btnAddCluster').addEventListener('click', async () => {
  const name = $('#newClusterName').value.trim();
  if (!name) { toast('이름을 입력하세요'); return; }
  await DB.addCluster({ name }); $('#newClusterName').value = ''; renderNotes();
});
$('#btnExportMD').addEventListener('click', async () => {
  const caps = await DB.allCaptures();
  if (caps.length === 0) { toast('내보낼 메모가 없어요'); return; }
  const byDay = {};
  caps.forEach(c => { const d = c.createdAt.slice(0, 10); (byDay[d] = byDay[d] || []).push(c); });
  let md = `# 아이디어 모음 (${todayStr()})\n\n`;
  Object.keys(byDay).sort().reverse().forEach(d => {
    md += `## ${d}\n\n`;
    byDay[d].forEach(c => { md += `- ${c.text || '(음성)'} ${(c.tags||[]).map(t=>`\`#${t}\``).join(' ')}\n`; });
    md += '\n';
  });
  downloadFile(`ideas-${todayStr()}.md`, md, 'text/markdown');
});
$('#btnOpenLoop').addEventListener('click', () => showScreen('loop'));

function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
}

/* ===== 루프 탈출 ===== */
function renderLoop() {
  ['#loopThought', '#loopName', '#g5', '#g4', '#g3', '#g2', '#g1'].forEach(s => { if ($(s)) $(s).value = ''; });
}

$('#btnLoopDone').addEventListener('click', async () => {
  const thought = $('#loopThought').value.trim();
  const name = $('#loopName').value.trim();
  if (!thought) { toast('1단계 생각을 적어주세요'); return; }
  const g = ['g5','g4','g3','g2','g1'].map(k => $('#' + k).value.trim()).filter(Boolean);
  const text = `[루프 탈출]\n생각: ${thought}\n` + (name ? `이름: ${name}\n` : '') + (g.length ? `그라운딩: ${g.join(' / ')}\n` : '');
  await Capture.save({ text, source: 'loop' });

  const when = $('#parkWhen').value;
  let delayMs = 0;
  if (when === '60') delayMs = 60 * 60 * 1000;
  else if (when === 'next-morning') {
    const next = new Date(); next.setDate(next.getDate() + 1); next.setHours(8, 0, 0, 0);
    delayMs = next - new Date();
  } else if (when === 'review') {
    const t = new Date(); t.setHours(22, 0, 0, 0);
    if (t < new Date()) t.setDate(t.getDate() + 1);
    delayMs = t - new Date();
  }
  if (delayMs > 0 && delayMs < 24 * 3600 * 1000) {
    setTimeout(() => Scheduler.fire('worry', '🌀 걱정 시간', `예약한 생각: ${name || thought.slice(0, 30)}`), delayMs);
    toast('기록 + 걱정 시간 예약 완료');
  } else {
    toast('기록 완료. 머리에서 빠져나왔어요 👍');
  }
  showScreen('notes');
});
$('#btnLoopBack').addEventListener('click', () => showScreen('notes'));

/* ===== 부팅 ===== */
async function boot() {
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./sw.js'); }
    catch (e) { console.warn('SW 등록 실패', e); }
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    await Scheduler.scheduleAll();
  }
  setTimeout(() => Google.init().catch(() => {}), 800);
  updateStreak();
  showScreen(pickInitialScreen());
  const url = new URL(location.href);
  if (url.searchParams.get('action') === 'capture') setTimeout(() => openCapture(), 300);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'open' && e.data.target) {
      const m = e.data.target.match(/screen=(\w+)/);
      if (m) showScreen(m[1]);
    }
  });
}

boot();
