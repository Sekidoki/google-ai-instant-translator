const $ = (id) => document.getElementById(id);
let running = false;
let outDir = '';
let ctx = null;
let stream = null;
let node = null;

// ---------- 設定 ----------
const bound = ['fontSize', 'opacity', 'displayMode', 'readingCps', 'hideAfterSec', 'targetLang', 'fallbackLang', 'glossary'];
const checks = ['showOriginal', 'showTranslation', 'draftTranslate'];

async function loadSettings() {
  const s = await window.api.getSettings();
  bound.forEach((k) => ($(k).value = s[k]));
  checks.forEach((k) => ($(k).checked = s[k]));
  $('hints').value = (s.languageHints || []).join(', ');
  $('fontSizeV').value = s.fontSize + ' px';
  $('opacityV').value = Math.round(s.opacity * 100) + '%';
  updatePreview();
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
    if (k === 'fontSize') $('fontSizeV').value = v + ' px';
    if (k === 'opacity') $('opacityV').value = Math.round(v * 100) + '%';
    updatePreview();
  })
);
checks.forEach((k) =>
  $(k).addEventListener('change', () => {
    window.api.setSettings({ [k]: $(k).checked });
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
$('mic').addEventListener('change', () => window.api.setSettings({ micId: $('mic').value }));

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

// ---------- 麥克風 ----------
async function listMics(selected) {
  try {
    const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
    tmp.getTracks().forEach((t) => t.stop());
  } catch (e) {
    showError('無法取得麥克風權限：' + e.message + '（請於作業系統隱私設定允許本程式使用麥克風）');
  }
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  $('mic').innerHTML = devs.map((d) => `<option value="${d.deviceId}">${d.label || '麥克風'}</option>`).join('');
  if (selected && devs.some((d) => d.deviceId === selected)) $('mic').value = selected;
}

async function startCapture() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: $('mic').value ? { exact: $('mic').value } : undefined,
      channelCount: 1,
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    },
  });
  ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule('audio-worklet.js');
  const src = ctx.createMediaStreamSource(stream);
  node = new AudioWorkletNode(ctx, 'pcm-chunker');
  node.port.onmessage = (e) => {
    window.api.sendAudio(e.data.pcm);
    $('level').style.width = Math.min(100, Math.round(e.data.rms * 400)) + '%';
  };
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
