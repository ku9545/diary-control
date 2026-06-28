/**
 * 당근마켓 ADHD 커뮤니티 채팅 스크래퍼
 *
 * 사용법:
 *   node scrape.js [URL]        URL 없으면 daangn.com 홈에서 시작
 *
 * 실행 순서:
 *   1. 브라우저가 열립니다 (headless: false 로 설정 시 본인 PC에서만 가능)
 *   2. 당근 로그인 → ADHD 모임/채팅 페이지로 이동
 *   3. Enter 입력하면 자동 스크롤 후 추출
 *   4. output/raw-chats.json 저장
 *
 * 원격 환경(이 서버)에서 실행 시:
 *   headless 모드로 동작 — cookies.json 파일을 먼저 준비하세요 (아래 참고)
 */

import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import readline from 'readline';

const CHROMIUM_PATH = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const OUTPUT_DIR = 'output';
const COOKIES_FILE = 'cookies.json';

// 원격 환경이면 headless, 로컬이면 false
const IS_HEADLESS = !process.env.SHOW_BROWSER;

function ask(question) {
  if (IS_HEADLESS) return Promise.resolve('');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans); }));
}

async function autoScroll(page) {
  let prev = 0;
  let stuckCount = 0;
  process.stdout.write('스크롤 중');
  while (stuckCount < 3) {
    const curr = await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      return document.body.scrollHeight;
    });
    await page.waitForTimeout(1800);
    process.stdout.write('.');
    if (curr === prev) stuckCount++;
    else stuckCount = 0;
    prev = curr;
  }
  console.log(' 완료');
}

/**
 * 당근마켓 페이지 구조에 맞는 포스트 추출
 * 동네생활 게시글 / 모임 채팅 / 일반 피드 모두 시도
 */
async function extractPosts(page) {
  return page.evaluate(() => {
    const results = [];
    const seen = new Set();

    // 당근마켓 DOM 패턴 (버전에 따라 달라질 수 있음)
    const candidateSelectors = [
      // 동네생활 게시글
      'article[class*="article"]',
      'div[class*="ArticleItem"]',
      'div[class*="PostItem"]',
      'div[class*="feedItem"]',
      'div[class*="FeedItem"]',
      // 모임 채팅/게시판
      'div[class*="ChatBubble"]',
      'div[class*="chatItem"]',
      'div[class*="MessageItem"]',
      'div[class*="message"]',
      // 일반 카드형
      'li[class*="item"]',
      'div[class*="card"]',
      'article',
    ];

    for (const sel of candidateSelectors) {
      const els = document.querySelectorAll(sel);
      if (els.length < 2) continue;

      els.forEach(el => {
        const text = el.innerText?.trim();
        if (!text || text.length < 15 || seen.has(text)) return;
        seen.add(text);

        // 날짜·시간 탐색
        const timeEl = el.querySelector('time, [class*="time"], [class*="date"], [class*="Time"]');
        const authorEl = el.querySelector('[class*="author"], [class*="nick"], [class*="user"], [class*="name"]');

        results.push({
          text,
          author: authorEl?.innerText?.trim() || null,
          time: timeEl?.getAttribute('datetime') || timeEl?.innerText?.trim() || null,
          source_selector: sel,
        });
      });

      if (results.length > 5) break; // 첫 번째로 히트한 패턴으로 충분
    }

    // 선택자로 못 잡은 경우 — 전체 텍스트 블록 fallback
    if (results.length === 0) {
      const pTags = document.querySelectorAll('p, span[class*="content"], div[class*="content"]');
      pTags.forEach(el => {
        const text = el.innerText?.trim();
        if (!text || text.length < 20 || seen.has(text)) return;
        seen.add(text);
        results.push({ text, author: null, time: null, source_selector: 'fallback' });
      });
    }

    return results;
  });
}

async function main() {
  const targetUrl = process.argv[2] || 'https://www.daangn.com';

  await mkdir(OUTPUT_DIR, { recursive: true });

  const launchOpts = {
    headless: IS_HEADLESS,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  };
  // 로컬 Playwright 사용 시 executablePath 불필요; 이 서버에서는 필요
  if (existsSync(CHROMIUM_PATH)) launchOpts.executablePath = CHROMIUM_PATH;

  const browser = await chromium.launch(launchOpts);
  const ctx = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; SM-G998B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    viewport: { width: 390, height: 844 },
  });

  // 저장된 쿠키가 있으면 자동 로그인
  if (existsSync(COOKIES_FILE)) {
    const cookies = JSON.parse(await readFile(COOKIES_FILE, 'utf-8'));
    await ctx.addCookies(cookies);
    console.log(`cookies.json 로드 완료 (${cookies.length}개)`);
  }

  const page = await ctx.newPage();

  console.log(`\n이동 중: ${targetUrl}`);
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

  if (!IS_HEADLESS) {
    await ask(
      '\n=== 당근 로그인 후 ADHD 커뮤니티/채팅 페이지로 이동하세요. ===\n' +
        '준비 완료 후 Enter 키를 누르세요...',
    );
  } else {
    // headless: 로그인 없이 공개 페이지만 접근
    await page.waitForTimeout(3000);
    console.log('headless 모드 — 공개 페이지 스크래핑합니다.');
    console.log('로그인이 필요한 페이지라면 cookies.json을 준비하세요. (README 참고)');
  }

  await autoScroll(page);

  // 현재 URL 저장 (나중에 재방문에 사용)
  const currentUrl = page.url();

  const posts = await extractPosts(page);

  // 세션 쿠키 저장 (다음 실행 시 재사용)
  const cookies = await ctx.cookies();
  await writeFile(COOKIES_FILE, JSON.stringify(cookies, null, 2), 'utf-8');

  await browser.close();

  if (posts.length === 0) {
    console.log('\n⚠️  포스트를 찾지 못했습니다.');
    console.log('  - URL이 맞는지 확인하세요:', currentUrl);
    console.log('  - 로그인이 필요한 페이지라면 cookies.json을 먼저 준비하세요.');
    process.exit(1);
  }

  const result = {
    scraped_at: new Date().toISOString(),
    source_url: currentUrl,
    count: posts.length,
    posts,
  };

  const outFile = path.join(OUTPUT_DIR, 'raw-chats.json');
  await writeFile(outFile, JSON.stringify(result, null, 2), 'utf-8');
  console.log(`\n✅ ${posts.length}개 포스트 → ${outFile}`);
  console.log('다음 단계: node organize.js');
}

main().catch(err => {
  console.error('오류:', err.message);
  process.exit(1);
});
