/* 빠른 캡처 모듈
   - 텍스트 즉시 저장 (debounce 800ms)
   - 음성 받아쓰기: Web Speech API (SpeechRecognition)
     · Chrome (Android) / Safari (iOS 14.5+, webkitSpeechRecognition) 지원
   - Raw 녹음 fallback: MediaRecorder → Blob 저장
   - 태그 자동 추출: #해시태그 형식
*/

const Capture = {
  recognition: null,
  mediaRecorder: null,
  audioChunks: [],
  isListening: false,

  /* ===== 음성 받아쓰기 (실시간 텍스트) ===== */
  supportsSTT() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  },

  startSTT(onPartial, onFinal, onError) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { onError && onError(new Error('이 브라우저는 음성 인식 미지원 → 녹음으로 대체')); return false; }
    this.recognition = new SR();
    this.recognition.lang = 'ko-KR';
    this.recognition.continuous = true;
    this.recognition.interimResults = true;

    let finalText = '';
    this.recognition.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const txt = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += txt + ' ';
        else interim += txt;
      }
      onPartial && onPartial((finalText + interim).trim());
    };
    this.recognition.onerror = (e) => { onError && onError(e); };
    this.recognition.onend = () => {
      this.isListening = false;
      onFinal && onFinal(finalText.trim());
    };
    this.recognition.start();
    this.isListening = true;
    return true;
  },

  stopSTT() {
    if (this.recognition && this.isListening) {
      try { this.recognition.stop(); } catch (e) {}
    }
  },

  /* ===== Raw 녹음 (Blob) ===== */
  async startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('마이크 접근 미지원');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.audioChunks = [];
    // 호환 가능한 mime 선택
    let mime = 'audio/webm';
    if (window.MediaRecorder && !MediaRecorder.isTypeSupported(mime)) {
      mime = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    }
    this.mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    this.mediaRecorder.ondataavailable = (e) => { if (e.data.size) this.audioChunks.push(e.data); };
    this.mediaRecorder.start();
    this._stream = stream;
  },

  async stopRecording() {
    return new Promise((resolve) => {
      if (!this.mediaRecorder) return resolve(null);
      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.audioChunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
        if (this._stream) this._stream.getTracks().forEach(t => t.stop());
        resolve(blob);
      };
      this.mediaRecorder.stop();
    });
  },

  /* ===== 저장 ===== */
  extractTags(text) {
    if (!text) return [];
    const m = text.match(/#[\p{L}\p{N}_]+/gu);
    return m ? Array.from(new Set(m.map(s => s.slice(1)))) : [];
  },

  async save({ text, audioBlob, source = 'capture', mood = null }) {
    const tags = this.extractTags(text || '');
    return await DB.addCapture({ text: text || '', audioBlob: audioBlob || null, tags, source, mood });
  }
};

window.Capture = Capture;
