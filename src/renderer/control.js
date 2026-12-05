const $ = (id) => document.getElementById(id);
let running = false;
let outDir = '';
let ctx = null;
let stream = null;
let glossaries = [];
let node = null;

// ---------- 設定 ----------
const bound = ['micGain', 'fontSize', 'opacity', 'displayMode', 'readingCps', 'hideAfterSec', 'targetLang', 'fallbackLang'];
const checks = ['micAutoGain', 'micDynamicGain', 'micNoiseSuppress', 'showOriginal', 'showTranslation', 'draftTranslate'];

async function loadSettings() {
  const s = await window.api.getSettings();
  bound.forEach((k) => ($(k).value = s[k]));
  checks.forEach((k) => ($(k).checked = s[k]));
  $('hints').value = (s.languageHints || []).join(', ');
  $('fontSizeV').value = s.fontSize + ' px';
  $('micGainV').value = '+' + s.micGain + ' dB';
  $('opacityV').value = Math.round(s.opacity * 100) + '%';
  updatePreview();
  await refreshGlossaries();
  showKeySource(s.keySource);
  const displays = await window.api.listDisplays();
  $('display').innerHTML = displays.map((d) => `<option value="${d.id}">${d.label}</option>`).join('');
  if (s.displayId) $('display').value = s.displayId;
  return s;
}

function showKeySource(src) {
  $('keyBadge').textContent = src === 'none' || !src ? '尚未設定' : '已設定';
  $('keyBadge').className = 'badge ' + (src === 'none' || !src ? 'warn' : 'ok');
  if (!src || src === 'none') $('keyBox').open = true;
  $('keyInfo').textContent =
    src === 'stored' ? '已儲存金鑰（系統加密）。' :
    src === 'env' ? '使用環境變數／.env 內的 GEMINI_API_KEY。' :
    '尚未設定金鑰。設定方式請見 docs/GOOGLE_API_SETUP.md。';
}

bound.forEach((k) =>
  $(k).addEventListener('input', () => {
    const v = $(k).type === 'range' || $(k).type === 'number' ? Number($(k).value) : $(k).value;
    window.api.setSettings({ [k]: v });
    if (k === 'micGain') { $('micGainV').value = '+' + v + ' dB'; applyGain(); }
    if (k === 'fontSize') $('fontSizeV').value = v + ' px';
    if (k === 'opacity') $('opacityV').value = Math.round(v * 100) + '%';
    updatePreview();
  })
);
checks.forEach((k) =>
  $(k).addEventListener('change', () => {
    window.api.setSettings({ [k]: $(k).checked });
    if (k === 'micDynamicGain') applyGain();
    updatePreview();
  })
);

// 預覽：與字幕視窗同樣的字級比例與不透明度
function updatePreview() {
  $('pvBox').style.setProperty('--fs', $('fontSize').value + 'px');
  $('pvBox').style.setProperty('--op', $('opacity').value);
  $('pvOrig').hidden = !$('showOriginal').checked;
  $('pvTran').hidden = !$('showTranslation').checked;
  $('pvBox').hidden = $('pvOrig').hidden && $('pvTran').hidden;
}
$('hints').addEventListener('change', () =>
  window.api.setSettings({ languageHints: $('hints').value.split(/[,\s]+/).filter(Boolean) })
);
$('display').addEventListener('change', () => window.api.setSettings({ displayId: Number($('display').value) }));
$('mic').addEventListener('change', () => {
  wantedMic = $('mic').value;
  window.api.setSettings({ micId: wantedMic });
});

$('saveKey').addEventListener('click', async () => {
  const r = await window.api.saveKey($('apiKey').value);
  if (r.ok) {
    $('apiKey').value = '';
    showKeySource(r.source);
    showError('');
  } else showError(r.error);
});

$('editBtn').addEventListener('click', () => window.api.setEditMode(true));
$('toggleBtn').addEventListener('click', () => window.api.toggleOverlay());
window.api.onEdit(() => {});

// ---------- 術語表（資料夾內一檔一份；啟用與順序存在設定）----------
const termCount = (text) => String(text).split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
const say = (m) => ($('glMsg').textContent = m || '');

function persistGlossState() {
  return window.api.setSettings({
    glossaryOrder: glossaries.map((g) => g.id),
    glossaryOff: glossaries.filter((g) => !g.enabled).map((g) => g.id),
  });
}

function updateGlossBadge() {
  const on = glossaries.filter((g) => g.enabled);
  const n = on.reduce((a, g) => a + termCount(g.text), 0);
  $('glossBadge').textContent = glossaries.length ? `${on.length} 份啟用・${n} 詞` : '尚未建立';
}

/** 從資料夾重新讀取，並套用已存的優先順序與停用清單。 */
async function refreshGlossaries() {
  const [{ entries, dir, custom, error }, s] = await Promise.all([window.api.listGlossaries(), window.api.getSettings()]);
  const rank = new Map((s.glossaryOrder || []).map((id, i) => [id, i]));
  const off = new Set(s.glossaryOff || []);
  glossaries = entries
    .map((e, i) => ({ ...e, enabled: !off.has(e.id), _r: rank.has(e.id) ? rank.get(e.id) : rank.size + i }))
    .sort((a, b) => a._r - b._r);
  $('glDir').value = dir;
  $('glDirNote').textContent = custom
    ? '使用你指定的資料夾。換資料夾不會搬移原有檔案。'
    : '預設位置。可改選其他資料夾（例如雲端同步資料夾或團隊共用資料夾）。';
  if (error) say(error);
  renderGlossaries();
}

/** 把一份術語表寫回檔案；名稱改變時檔名也會改，所以要更新 id 與排序記錄。 */
async function writeGlossary(g) {
  try {
    const saved = await window.api.saveGlossary({ id: g.id, name: g.name, category: g.category, text: g.text });
    const idChanged = saved.id !== g.id;
    g.id = saved.id;
    g.name = saved.name;
    if (idChanged) {
      await persistGlossState();
      renderGlossaries();
    }
    say('');
  } catch (e) {
    say('儲存失敗：' + e.message);
  }
}

function renderGlossaries() {
  const list = $('glList');
  list.textContent = '';
  updateGlossBadge();
  if (!glossaries.length) {
    const p = document.createElement('p');
    p.className = 'gl-empty';
    p.textContent = '術語表資料夾是空的。可按「新增術語表」直接輸入、「匯入檔案…」，或把 .txt 檔放進資料夾後按「重新整理」。';
    list.append(p);
    return;
  }
  glossaries.forEach((g, i) => {
    const card = document.createElement('div');
    card.className = 'gl' + (g.enabled ? '' : ' off');
    const head = document.createElement('div');
    head.className = 'gl-head';

    const en = document.createElement('input');
    en.type = 'checkbox';
    en.checked = g.enabled;
    en.title = '啟用這份術語表';
    en.setAttribute('aria-label', `啟用「${g.name}」`);
    en.addEventListener('change', () => {
      g.enabled = en.checked;
      card.classList.toggle('off', !g.enabled);
      updateGlossBadge();
      persistGlossState();
    });

    const name = document.createElement('input');
    name.type = 'text';
    name.value = g.name;
    name.maxLength = 60;
    name.setAttribute('aria-label', '術語表名稱（同時是檔名）');
    name.addEventListener('change', async () => {
      g.name = name.value.trim() || g.name;
      await writeGlossary(g);
      name.value = g.name;
    });

    const cat = document.createElement('input');
    cat.type = 'text';
    cat.value = g.category;
    cat.maxLength = 30;
    cat.placeholder = '分類／領域';
    cat.setAttribute('list', 'glCats');
    cat.setAttribute('aria-label', '分類');
    cat.addEventListener('change', () => { g.category = cat.value.trim(); writeGlossary(g); });

    const mk = (label, title, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      if (cls) b.className = cls;
      b.addEventListener('click', fn);
      return b;
    };
    const move = (d) => async () => {
      const j = i + d;
      if (j < 0 || j >= glossaries.length) return;
      [glossaries[i], glossaries[j]] = [glossaries[j], glossaries[i]];
      await persistGlossState();
      renderGlossaries();
    };
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = `${termCount(g.text)} 詞`;
    const tools = document.createElement('div');
    tools.className = 'gl-tools';
    tools.append(
      count,
      mk('↑', '上移（優先度較高）', move(-1)),
      mk('↓', '下移', move(1)),
      mk('刪除', `刪除「${g.name}」`, async () => {
        if (!confirm(`刪除術語表「${g.name}」？檔案會移到資源回收筒／垃圾桶。`)) return;
        await window.api.deleteGlossary(g.id);
        glossaries.splice(i, 1);
        await persistGlossState();
        renderGlossaries();
      }, 'danger')
    );
    head.append(en, name, cat, tools);

    const body = document.createElement('div');
    body.className = 'gl-body';
    const ta = document.createElement('textarea');
    ta.rows = Math.min(10, Math.max(3, termCount(g.text) + 1));
    ta.value = g.text;
    ta.spellcheck = false;
    ta.placeholder = '每行一個。「Wikimedia」＝保持原樣；「維基媒體=Wikimedia」＝指定譯法；# 開頭為註解';
    ta.setAttribute('aria-label', `「${g.name}」的詞條`);
    ta.addEventListener('input', () => { g.text = ta.value; count.textContent = `${termCount(g.text)} 詞`; updateGlossBadge(); });
    ta.addEventListener('change', () => writeGlossary(g));
    body.append(ta);
    card.append(head, body);
    list.append(card);
  });
}

$('glAdd').addEventListener('click', async () => {
  const saved = await window.api.saveGlossary({ name: `術語表 ${glossaries.length + 1}`, category: '', text: '' });
  glossaries.push({ ...saved, enabled: true });
  await persistGlossState();
  renderGlossaries();
  $('glList').lastElementChild?.querySelector('textarea')?.focus();
});
$('glImport').addEventListener('click', async () => {
  const { added, errors } = await window.api.importGlossaries();
  for (const g of added) glossaries.push({ ...g, enabled: true });
  if (added.length) {
    await persistGlossState();
    renderGlossaries();
  }
  const total = added.reduce((a, g) => a + termCount(g.text), 0);
  say((added.length ? `已匯入 ${added.length} 份、共 ${total} 詞。` : '') + (errors.length ? ' 未匯入：' + errors.join('；') : ''));
});
$('glExport').addEventListener('click', async () => {
  if (!glossaries.length) return say('沒有可匯出的術語表。');
  const r = await window.api.exportGlossaries();
  say(r.ok ? '已匯出。' : '');
});
const switchDir = (fn) => async () => {
  await fn();
  await refreshGlossaries();
};
$('glChooseDir').addEventListener('click', switchDir(() => window.api.chooseGlossaryDir()));
$('glResetDir').addEventListener('click', switchDir(() => window.api.resetGlossaryDir()));
$('glFolder').addEventListener('click', () => window.api.openGlossaryFolder());
$('glRefresh').addEventListener('click', async () => { await refreshGlossaries(); say('已重新讀取。'); });
// 回到視窗時自動重讀（使用者可能剛用編輯器改過檔案）；正在輸入時不覆蓋
window.addEventListener('focus', () => {
  if (!document.activeElement?.closest?.('#glList') && !running) refreshGlossaries();
});

// ---------- 麥克風 ----------
let wantedMic = ''; // 使用者偏好的裝置；裝置暫時拔除時保留，插回後自動選回
let micRefreshPending = false;

// 只列舉、不重新要權限；沿用目前選擇，找不到時退回偏好裝置或系統預設
async function refreshMics() {
  if (running) { micRefreshPending = true; return; } // 執行中下拉選單鎖定，停止後再更新
  micRefreshPending = false;
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  const current = $('mic').value;
  const sel = $('mic');
  sel.replaceChildren(...devs.map((d) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || '麥克風';
    return o;
  }));
  const pick = [current, wantedMic].find((id) => id && devs.some((d) => d.deviceId === id));
  if (pick) sel.value = pick;
}

async function listMics(selected) {
  wantedMic = selected || '';
  try {
    const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
    tmp.getTracks().forEach((t) => t.stop());
  } catch (e) {
    showError('無法取得麥克風權限：' + e.message + '（請於作業系統隱私設定允許本程式使用麥克風）');
  }
  await refreshMics();
}

// 插拔麥克風時自動更新清單；回到視窗時再補一次（部分平臺不一定觸發 devicechange）
navigator.mediaDevices.addEventListener('devicechange', () => refreshMics());
window.addEventListener('focus', () => refreshMics());

// dB → 線性倍率，即時送給 AudioWorklet（執行中也可調整）
function applyGain() {
  node?.port.postMessage({ gain: 10 ** (Number($('micGain').value) / 20), dynamic: $('micDynamicGain').checked });
}

async function startCapture() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: $('mic').value ? { exact: $('mic').value } : undefined,
      echoCancellation: false,
      autoGainControl: $('micAutoGain').checked,
      noiseSuppression: $('micNoiseSuppress').checked,
    },
  });
  ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule('audio-worklet.js');
  const src = ctx.createMediaStreamSource(stream);
  node = new AudioWorkletNode(ctx, 'pcm-chunker', { channelCount: 2, channelCountMode: 'max' });
  node.port.onmessage = (e) => {
    window.api.sendAudio(e.data.pcm, e.data.ch);
    $('level').style.width = Math.min(100, Math.round(e.data.rms * 400)) + '%';
  };
  applyGain();
  src.connect(node);
}

async function stopCapture() {
  node?.disconnect();
  stream?.getTracks().forEach((t) => t.stop());
  await ctx?.close();
  node = stream = ctx = null;
  $('level').style.width = '0';
}

// ---------- 執行 ----------
function setRunning(on) {
  running = on;
  $('runBtn').textContent = on ? '停止' : '開始';
  $('runBtn').classList.toggle('stop', on);
  $('stateText').textContent = on ? '執行中' : '未啟動';
  $('state').classList.toggle('on', on);
  $('mic').disabled = on;
  $('micAutoGain').disabled = $('micNoiseSuppress').disabled = on; // 擷取條件只在開始時套用
  if (!on && micRefreshPending) refreshMics();
}

function showError(msg) {
  $('error').hidden = !msg;
  $('error').textContent = msg || '';
}

async function toggleRun() {
  $('runBtn').disabled = true;
  showError('');
  try {
    if (!running) {
      const r = await window.api.start();
      if (!r.ok) throw new Error(r.error);
      outDir = r.dir;
      try {
        await startCapture();
      } catch (e) {
        await window.api.stop();
        throw e;
      }
      $('log').textContent = '';
      setRunning(true);
    } else {
      await stopCapture();
      const r = await window.api.stop();
      outDir = r.dir || outDir;
      setRunning(false);
    }
  } catch (e) {
    showError(e.message);
    setRunning(false);
  } finally {
    $('runBtn').disabled = false;
  }
}

$('runBtn').addEventListener('click', toggleRun);
window.api.onToggleRun(toggleRun);
$('openBtn').addEventListener('click', () => window.api.openOutput(outDir ? 'session' : 'base'));

function showOutput(info) {
  $('outDir').value = info.dir;
  $('outNote').textContent = info.custom
    ? '使用你指定的資料夾。每次開始會在其中建立以日期時間命名的子資料夾。'
    : info.packaged
      ? '預設：文件資料夾。每次開始會建立以日期時間命名的子資料夾。'
      : '開發模式預設：專案的 outputs 資料夾（打包後預設會改放文件資料夾）。';
}
$('chooseOut').addEventListener('click', async () => showOutput(await window.api.chooseOutput()));
$('resetOut').addEventListener('click', async () => showOutput(await window.api.resetOutput()));

window.api.onStatus((s) => ($('stateText').textContent = running ? `執行中（${s}）` : s));
window.api.onError((m) => showError(m));
window.api.onLog((e) => {
  const d = document.createElement('div');
  d.className = 'item';
  const o = document.createElement('div');
  o.className = 'orig';
  o.textContent = e.text;
  const t = document.createElement('div');
  t.className = 'tr';
  t.textContent = e.translation || '（翻譯失敗）';
  d.append(o, t);
  $('log').prepend(d);
});

(async () => {
  const s = await loadSettings();
  showOutput(await window.api.outputInfo());
  await listMics(s.micId);
})();
