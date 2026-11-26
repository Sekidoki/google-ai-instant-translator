const box = document.getElementById('box');
const origArea = document.getElementById('origArea');
const tranArea = document.getElementById('tranArea');
const origText = document.getElementById('origText');
const tranText = document.getElementById('tranText');

let cfg = { showOriginal: true, showTranslation: true, hideAfterSec: 8, displayMode: 'paged' };
let editing = false;
let hideTimer = null;

// 分頁模式：一次一頁，主程序依閱讀速度決定何時換頁
let page = null;
// 即時模式：連續捲動
let view = { sentences: [], tail: { text: '', translation: '' } };
let hiddenAfterId = 0; // 靜默隱藏之後，這個編號以前的句子不再顯示
let mode = 'paged'; // 目前實際在用的模式（由收到的訊息種類決定）

const CJK = /[　-〿぀-ヿ㐀-鿿＀-￯]/;
const sep = (a, b) => (CJK.test(a.slice(-1)) || CJK.test(b[0]) ? '' : ' ');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 把「已固定的句子」與「還在變動的尾巴」組成連續文字；尾巴用較淡的樣式。 */
function fill(el, parts, tail) {
  el.textContent = '';
  let prev = '';
  for (const p of parts) {
    if (!p) continue;
    el.append(document.createTextNode((prev ? sep(prev, p) : '') + p));
    prev = p;
  }
  if (tail) {
    const span = document.createElement('span');
    span.className = 't';
    span.textContent = (prev ? sep(prev, tail) : '') + tail;
    el.append(span);
  }
}

/**
 * 平滑捲動：內容變高時，舊內容從原本的位置緩緩上移，而不是瞬間跳上去。
 * （做法參考 MeetDot 的逐像素平滑捲動與 Google AR 的 CHI 2023 穩定化研究）
 */
function smoothGrow(el, before) {
  const after = el.offsetHeight;
  if (reduceMotion || before === 0 || after <= before) return;
  el.style.transition = 'none';
  el.style.transform = `translateY(${after - before}px)`;
  void el.offsetHeight; // 強制 reflow，讓起始位置生效
  el.style.transition = 'transform .28s ease-out';
  el.style.transform = 'translateY(0)';
}

function fadeIn(el) {
  if (reduceMotion) return;
  el.classList.remove('fade');
  void el.offsetHeight;
  el.classList.add('fade');
}

function drawLive(v) {
  const hOrig = origText.offsetHeight;
  const hTran = tranText.offsetHeight;
  fill(origText, v.sentences.map((s) => s.text), v.tail.text);
  fill(tranText, v.sentences.map((s) => s.translation), v.tail.translation);
  smoothGrow(origText, hOrig);
  smoothGrow(tranText, hTran);
  return !v.sentences.length && !v.tail.text;
}

let lastPageKey = '';
function drawPage(p) {
  origText.textContent = p ? p.orig : '';
  tranText.textContent = p ? p.text : '';
  const key = p ? `${p.id}:${p.index}` : '';
  if (key && key !== lastPageKey) {
    fadeIn(tranText);
    if (!lastPageKey.startsWith(`${p.id}:`)) fadeIn(origText); // 同一句的第二頁，原文不用重新淡入
  }
  lastPageKey = key;
  return !p;
}

function draw() {
  document.body.classList.toggle('paged', mode === 'paged' || (editing && cfg.displayMode !== 'live'));
  let empty;
  if (editing) {
    const samplePage = cfg.displayMode !== 'live';
    mode = samplePage ? 'paged' : 'view';
    document.body.classList.toggle('paged', samplePage);
    empty = samplePage
      ? drawPage({ id: 0, index: 0, orig: 'もう一つの確定した文です。', text: '分頁模式：一次顯示一頁，依閱讀速度停留。' })
      : drawLive({
          sentences: [
            { id: 1, text: '已固定的句子（原文）。', translation: 'A confirmed sentence.' },
            { id: 2, text: 'もう一つの確定した文です。', translation: 'Another confirmed sentence.' },
          ],
          tail: { text: '正在講的尾巴', translation: 'The part being spoken' },
        });
  } else if (mode === 'paged') {
    empty = drawPage(page);
  } else {
    empty = drawLive({ sentences: view.sentences.filter((s) => s.id > hiddenAfterId), tail: view.tail });
  }
  origArea.hidden = !cfg.showOriginal;
  tranArea.hidden = !cfg.showTranslation;
  box.hidden = editing ? false : empty;
}

function armHide(extraMs = 0) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    hiddenAfterId = view.sentences.reduce((m, s) => Math.max(m, s.id), hiddenAfterId);
    view = { sentences: [], tail: { text: '', translation: '' } };
    page = null;
    draw();
  }, extraMs + cfg.hideAfterSec * 1000);
}

window.api.onOverlaySettings((s) => {
  cfg = s;
  document.documentElement.style.setProperty('--fs', s.fontSize + 'px');
  document.documentElement.style.setProperty('--op', s.opacity);
  draw();
});

window.api.onOverlayState((st) => {
  if (st.clear) {
    hiddenAfterId = 0;
    view = { sentences: [], tail: { text: '', translation: '' } };
    page = null;
    lastPageKey = '';
    clearTimeout(hideTimer);
  }
  if (st.page) {
    mode = 'paged';
    page = st.page;
    armHide(st.page.dwellMs); // 這頁停留完之後，再靜默 hideAfterSec 秒才隱藏
  }
  if (st.view) {
    mode = 'view';
    view = st.view;
    armHide();
  }
  draw();
});

window.api.onOverlayEdit((on) => {
  editing = on;
  document.body.classList.toggle('edit', on);
  draw();
});
