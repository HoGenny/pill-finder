// 앱의 약관 내용(src/content/legal.ts)으로 웹 페이지를 만든다. 저장소의 docs/ 를 GitHub Pages로 공개한다.
//
//   node mobile/scripts/make-legal-pages.mjs
//
// 만드는 페이지 (App Store Connect에 넣는 주소)
// - docs/index.html          지원 페이지 (지원 URL)
// - docs/privacy/index.html  개인정보 처리방침 (개인정보 처리방침 URL)
// - docs/terms/index.html    이용약관
// - docs/sources/index.html  데이터 출처
//
// node 22.18 이상은 .ts 파일의 타입을 지우고 바로 읽는다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONTACT, LEGAL_DOCS, OPERATOR, TERMS_VERSION } from '../src/content/legal.ts';

const DOCS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');

const escape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 본문의 줄바꿈은 그대로, 이메일 주소는 누를 수 있게
const paragraph = (text) =>
  escape(text)
    .replace(/\n/g, '<br>')
    .replace(/([\w.+-]+@[\w-]+\.[\w.]+)/g, '<a href="mailto:$1">$1</a>');

const NAV = [
  ['', '지원'],
  ['privacy/', '개인정보 처리방침'],
  ['terms/', '이용약관'],
  ['sources/', '데이터 출처'],
];

function page({ title, depth, body }) {
  const root = depth ? '../' : './';
  const nav = NAV.map(([path, label]) => `<a href="${root}${path}">${label}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · 알록</title>
<style>
  :root { color-scheme: light dark; --ink: #191f28; --sub: #4e5968; --bg: #f2f4f6; --card: #fff; --blue: #1b64da; }
  @media (prefers-color-scheme: dark) { :root { --ink: #f2f4f6; --sub: #b0b8c1; --bg: #17171c; --card: #22262c; --blue: #3d7fea; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink);
    font: 16px/1.7 -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", sans-serif; word-break: keep-all; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 20px 64px; }
  header { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 24px; }
  .brand { font-weight: 800; font-size: 22px; letter-spacing: -0.5px; color: var(--ink); text-decoration: none; }
  nav { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 14px; }
  nav a { color: var(--sub); text-decoration: none; }
  nav a:hover { color: var(--blue); }
  h1 { font-size: 28px; line-height: 1.3; letter-spacing: -0.6px; margin: 0 0 6px; }
  .date { color: var(--sub); font-size: 14px; margin: 0 0 20px; }
  .card { background: var(--card); border-radius: 16px; padding: 8px 24px; }
  section { padding: 16px 0; }
  section + section { border-top: 1px solid color-mix(in srgb, var(--sub) 18%, transparent); }
  h2 { font-size: 17px; margin: 0 0 6px; }
  p { margin: 0; color: var(--sub); }
  a { color: var(--blue); }
  footer { margin-top: 24px; color: var(--sub); font-size: 13px; }
</style>
</head>
<body>
<main>
<header><a class="brand" href="${root}">알록</a><nav>${nav}</nav></header>
${body}
<footer>운영: ${escape(OPERATOR)} · 문의 <a href="mailto:${CONTACT}">${CONTACT}</a></footer>
</main>
</body>
</html>
`;
}

function docPage(key) {
  const doc = LEGAL_DOCS[key];
  const sections = doc.sections
    .map((s) => `<section><h2>${escape(s.title)}</h2><p>${paragraph(s.body)}</p></section>`)
    .join('\n');
  const date = doc.undated ? '' : `<p class="date">시행일 ${TERMS_VERSION}</p>`;
  return page({ title: doc.title, depth: 1, body: `<h1>${escape(doc.title)}</h1>\n${date}\n<div class="card">\n${sections}\n</div>` });
}

const support = page({
  title: '지원',
  depth: 0,
  body: `<h1>알록 지원</h1>
<p class="date">알약 사진이나 각인·모양·색으로 어떤 약인지 찾아 주는 앱</p>
<div class="card">
<section><h2>문의</h2><p>앱 사용 중 문제나 제안이 있으면 <a href="mailto:${CONTACT}">${CONTACT}</a>로 보내 주세요. 사용 중인 기기와 iOS 버전을 함께 적어 주시면 빨리 도와드릴 수 있어요.</p></section>
<section><h2>계정 삭제</h2><p>앱의 설정 &gt; 계정 삭제에서 언제든 계정과 백업한 정보를 지울 수 있어요. 로그인하지 않아도 모든 기능을 쓸 수 있어요.</p></section>
<section><h2>참고용 정보</h2><p>알록이 보여 주는 결과와 정보는 참고용이며 의사·약사의 진단이나 복약 지도를 대신하지 않아요. 약을 먹기 전에는 반드시 약사나 의사에게 확인하세요.</p></section>
</div>`,
});

const out = (path, html) => {
  const file = join(DOCS_DIR, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  console.log('만들었어요:', join('docs', path));
};
out('index.html', support);
for (const key of ['privacy', 'terms', 'sources']) out(join(key, 'index.html'), docPage(key));
// GitHub Pages가 Jekyll로 바꾸지 않고 그대로 보여 주게
out('.nojekyll', '');
