/**
 * 당근 ADHD 커뮤니티 채팅 AI 정리 도구
 *
 * 사용법:
 *   node organize.js                          → output/raw-chats.json 읽어서 정리
 *   node organize.js --text chat.txt          → 텍스트 파일 직접 입력
 *   cat chat.txt | node organize.js --stdin   → 표준 입력으로 파이프
 *
 * 환경 변수:
 *   ANTHROPIC_API_KEY  (필수)
 */

import Anthropic from '@anthropic-ai/sdk';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';

const OUTPUT_DIR = 'output';
const BATCH_SIZE = 30; // Claude API 한 번에 처리할 포스트 수

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── 텍스트 파일에서 채팅 메시지 파싱 ──────────────────────────────────────
function parseRawText(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const posts = [];
  let current = null;

  // 당근 채팅 내보내기 형식: "닉네임  HH:MM\n메시지 내용"
  // 또는 붙여넣기 텍스트 (줄 단위)
  const timePattern = /\d{1,2}:\d{2}/;
  const datePattern = /20\d{2}[-./]\d{1,2}[-./]\d{1,2}/;

  for (const line of lines) {
    if (datePattern.test(line)) {
      if (current) posts.push(current);
      current = { text: line, author: null, time: line };
      continue;
    }

    if (timePattern.test(line) && line.length < 80) {
      // 타임스탬프 포함 짧은 줄 → 새 메시지 시작
      if (current) posts.push(current);
      current = { text: '', author: null, time: line };
      continue;
    }

    if (current) {
      current.text += (current.text ? ' ' : '') + line;
    } else {
      current = { text: line, author: null, time: null };
    }
  }
  if (current && current.text) posts.push(current);

  // 너무 짧은 것(단순 이모지, 줄임 등) 제거
  return posts.filter(p => p.text.replace(/\s/g, '').length >= 10);
}

// ── Claude API 호출: 의미 분류 ─────────────────────────────────────────────
async function classifyBatch(posts) {
  const postsJson = JSON.stringify(
    posts.map((p, i) => ({ id: i, text: p.text })),
    null,
    2,
  );

  const resp = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: `아래는 당근마켓 ADHD 커뮤니티 채팅에서 추출한 글입니다.
각 글을 분석해서 JSON 배열로 반환해주세요.

반환 형식 (JSON 배열만, 설명 없이):
[
  {
    "id": 숫자,
    "category": "팁/정보" | "경험공유" | "질문" | "답변" | "감성지지" | "기타",
    "score": 1~5 (1=의미없음, 5=매우유익),
    "summary": "핵심 내용 한 줄 (50자 이내)",
    "tags": ["태그1", "태그2"],
    "keep": true/false
  }
]

분류 기준:
- 팁/정보: ADHD 관리법, 루틴, 약, 도구 추천 등 실용 정보
- 경험공유: 본인 경험·일상·어려움·성취 이야기
- 질문: 커뮤니티에 물어보는 글
- 답변: 질문에 대한 답변 (단독으로도 유익한 경우)
- 감성지지: 공감·위로·응원 위주 (정보 없어도 정서적 가치 있음)
- 기타: 단순 인사, 잡담, 이모지만, 의미 파악 불가

keep=true 조건: score >= 3 이고 기타 아닌 것

입력 글:
${postsJson}`,
      },
    ],
  });

  const raw = resp.content[0].text;
  // JSON 블록 추출
  const match = raw.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('Claude 응답에서 JSON을 찾을 수 없습니다:\n' + raw);
  return JSON.parse(match[0]);
}

// ── 마크다운 생성 ──────────────────────────────────────────────────────────
function buildMarkdown(postsWithMeta) {
  const categories = ['팁/정보', '경험공유', '질문', '답변', '감성지지', '기타'];
  const catEmoji = {
    '팁/정보': '💡',
    경험공유: '📖',
    질문: '❓',
    답변: '✅',
    감성지지: '🫂',
    기타: '💬',
  };

  const kept = postsWithMeta.filter(p => p.meta?.keep);
  const byCategory = {};
  for (const cat of categories) byCategory[cat] = [];
  for (const p of kept) {
    const cat = p.meta?.category || '기타';
    (byCategory[cat] || byCategory['기타']).push(p);
  }

  const now = new Date().toLocaleDateString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  let md = `# 당근 ADHD 커뮤니티 — 의미있는 글 모음\n`;
  md += `> 정리일: ${now} | 총 ${kept.length}개 선별\n\n`;

  // 카테고리별 점수 상위 글
  for (const cat of categories) {
    const items = byCategory[cat];
    if (items.length === 0) continue;

    // 점수 내림차순 정렬
    items.sort((a, b) => (b.meta?.score || 0) - (a.meta?.score || 0));

    md += `## ${catEmoji[cat]} ${cat} (${items.length}개)\n\n`;
    for (const p of items) {
      const score = p.meta?.score || '-';
      const tags = p.meta?.tags?.map(t => `\`${t}\``).join(' ') || '';
      const summary = p.meta?.summary || '';
      md += `### ${summary}\n`;
      if (tags) md += `${tags}\n`;
      md += `> 점수: ${'⭐'.repeat(score)}  \n`;
      md += `\n${p.text}\n\n`;
      if (p.time) md += `<sub>${p.time}</sub>\n`;
      md += `---\n\n`;
    }
  }

  // 전체 통계
  const allScores = postsWithMeta.map(p => p.meta?.score || 0);
  const avg = allScores.reduce((a, b) => a + b, 0) / allScores.length;
  md += `\n## 📊 통계\n`;
  md += `| 항목 | 값 |\n|---|---|\n`;
  md += `| 전체 글 수 | ${postsWithMeta.length} |\n`;
  md += `| 선별된 글 | ${kept.length} |\n`;
  md += `| 평균 점수 | ${avg.toFixed(1)} / 5 |\n`;
  for (const cat of categories) {
    if (byCategory[cat].length > 0)
      md += `| ${catEmoji[cat]} ${cat} | ${byCategory[cat].length} |\n`;
  }

  return md;
}

// ── 메인 ──────────────────────────────────────────────────────────────────
async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('❌ ANTHROPIC_API_KEY 환경 변수를 설정하세요.');
    console.error('   export ANTHROPIC_API_KEY=sk-ant-...');
    process.exit(1);
  }

  await mkdir(OUTPUT_DIR, { recursive: true });

  let posts = [];

  // 입력 소스 결정
  const args = process.argv.slice(2);
  const textFileIdx = args.indexOf('--text');
  const useStdin = args.includes('--stdin');

  if (useStdin) {
    // 표준 입력에서 읽기
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    posts = parseRawText(text);
    console.log(`stdin에서 ${posts.length}개 메시지 파싱`);

  } else if (textFileIdx >= 0 && args[textFileIdx + 1]) {
    // 텍스트 파일
    const file = args[textFileIdx + 1];
    const text = await readFile(file, 'utf-8');
    posts = parseRawText(text);
    console.log(`${file}에서 ${posts.length}개 메시지 파싱`);

  } else {
    // scrape.js 결과 JSON
    const rawFile = path.join(OUTPUT_DIR, 'raw-chats.json');
    if (!existsSync(rawFile)) {
      console.error(`❌ ${rawFile} 가 없습니다. 먼저 node scrape.js 를 실행하거나`);
      console.error('   node organize.js --text [채팅파일.txt] 로 직접 파일을 지정하세요.');
      process.exit(1);
    }
    const data = JSON.parse(await readFile(rawFile, 'utf-8'));
    posts = data.posts || [];
    console.log(`raw-chats.json에서 ${posts.length}개 포스트 로드`);
  }

  if (posts.length === 0) {
    console.error('❌ 처리할 글이 없습니다.');
    process.exit(1);
  }

  // 배치 처리
  const postsWithMeta = [...posts];
  const total = Math.ceil(posts.length / BATCH_SIZE);
  console.log(`\nClaude API로 분류 중... (${total}개 배치)`);

  for (let i = 0; i < posts.length; i += BATCH_SIZE) {
    const batch = posts.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    process.stdout.write(`  배치 ${batchNum}/${total} 처리 중...`);

    const metas = await classifyBatch(batch);

    for (const meta of metas) {
      if (meta.id < batch.length) {
        postsWithMeta[i + meta.id].meta = meta;
      }
    }
    console.log(` 완료`);
  }

  // JSON 저장
  const jsonOut = path.join(OUTPUT_DIR, 'classified.json');
  await writeFile(jsonOut, JSON.stringify(postsWithMeta, null, 2), 'utf-8');

  // 마크다운 저장
  const md = buildMarkdown(postsWithMeta);
  const mdOut = path.join(OUTPUT_DIR, 'adhd-insights.md');
  await writeFile(mdOut, md, 'utf-8');

  const kept = postsWithMeta.filter(p => p.meta?.keep).length;
  console.log(`\n✅ 완료!`);
  console.log(`   선별된 글: ${kept} / ${posts.length}`);
  console.log(`   → ${mdOut}`);
  console.log(`   → ${jsonOut}`);
}

main().catch(err => {
  console.error('오류:', err.message);
  process.exit(1);
});
