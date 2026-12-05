'use strict';
const path = require('node:path');
const {
  app, BrowserWindow, ipcMain, screen, globalShortcut, shell, session, systemPreferences, safeStorage, dialog,
} = require('electron');
const { loadDotEnv } = require('./env');
const { createSettingsStore } = require('./settings');
const { parseImport, exportCsv } = require('./glossary');
const { createGlossaryStore, applyState } = require('./glossary-store');
const { Pipeline } = require('./pipeline');
const { resolveOutputBase, resolveGlossaryDir } = require('./paths');

loadDotEnv(path.join(app.getAppPath(), '.env'));

if (!app.requestSingleInstanceLock()) app.quit();

let store;
let controlWin = null;
let overlayWin = null;
let pipeline = null;
let editMode = false;
let lastSessionDir = '';

const RENDERER = path.join(__dirname, '..', 'renderer');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

// ---------- API Key ----------
function getApiKey() {
  const enc = store.get().apiKeyEnc;
  if (enc && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    } catch {
      /* 解密失敗則改用環境變數 */
    }
  }
  return process.env.GEMINI_API_KEY || '';
}

function keySource() {
  if (store.get().apiKeyEnc) return 'stored';
  if (process.env.GEMINI_API_KEY) return 'env';
  return 'none';
}

// ---------- 視窗 ----------
function pickDisplay() {
  const id = store.get().displayId;
  const all = screen.getAllDisplays();
  return all.find((d) => d.id === id) || screen.getPrimaryDisplay();
}

function defaultOverlayBounds() {
  const wa = pickDisplay().workArea;
  const w = Math.round(wa.width * 0.8);
  const h = 300;
  return { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + wa.height - h - 40, width: w, height: h };
}

function createControl() {
  controlWin = new BrowserWindow({
    width: 760, height: 860, title: 'AI Instant Translator',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  controlWin.setMenuBarVisibility(false);
  controlWin.loadFile(path.join(RENDERER, 'control.html'));
  controlWin.on('closed', () => {
    controlWin = null;
    app.quit();
  });
}

function createOverlay() {
  const b = store.get().overlayBounds || defaultOverlayBounds();
  overlayWin = new BrowserWindow({
    ...b,
    transparent: true, frame: false, hasShadow: false, resizable: true,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // 蓋過全螢幕簡報（PowerPoint / Keynote / LibreOffice）
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true, { forward: true }); // 預設滑鼠穿透，不干擾簡報操作
  overlayWin.loadFile(path.join(RENDERER, 'overlay.html'));
  overlayWin.once('ready-to-show', () => {
    overlayWin.showInactive();
    pushOverlaySettings();
  });
  overlayWin.on('closed', () => (overlayWin = null));
}

function pushOverlaySettings() {
  overlayWin?.webContents.send('overlay:settings', store.get());
}

function setEditMode(on) {
  if (!overlayWin) return;
  editMode = on;
  overlayWin.setFocusable(on);
  overlayWin.setIgnoreMouseEvents(!on, { forward: true });
  overlayWin.webContents.send('overlay:edit', on);
  if (!on) store.set({ overlayBounds: overlayWin.getBounds() });
}

function toggleOverlayVisible() {
  if (!overlayWin) return;
  overlayWin.isVisible() ? overlayWin.hide() : overlayWin.showInactive();
}

function moveOverlayToSelectedDisplay() {
  if (!overlayWin) return;
  const b = defaultOverlayBounds();
  overlayWin.setBounds(b);
  store.set({ overlayBounds: b });
}

// ---------- 輸出資料夾 ----------
/** 開發階段預設為專案的 outputs；打包後預設為「文件」；使用者指定的資料夾優先。 */
function outputBase() {
  return resolveOutputBase({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    documentsPath: app.getPath('documents'),
    custom: store.get().outputDir,
  });
}

function outputInfo() {
  return { dir: outputBase(), custom: !!store.get().outputDir.trim(), packaged: app.isPackaged };
}

// ---------- 術語表 ----------
function glossaryDir() {
  return resolveGlossaryDir({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    documentsPath: app.getPath('documents'),
    custom: store.get().glossaryDir,
  });
}
/** 每次依目前設定建立（無狀態，只是路徑＋檔案操作），使用者換資料夾後立即生效。 */
const gs = () => createGlossaryStore(glossaryDir());
const glossaryInfo = () => ({ dir: glossaryDir(), custom: !!store.get().glossaryDir.trim() });
/** 讀取資料夾，套用個人的優先順序與停用清單。 */
function currentGlossaries() {
  const st = store.get();
  return applyState(gs().list(), { order: st.glossaryOrder, off: st.glossaryOff });
}

// ---------- IPC ----------
function sendControl(channel, payload) {
  controlWin?.webContents.send(channel, payload);
}

function registerIpc() {
  ipcMain.handle('settings:get', () => ({ ...store.get(), apiKeyEnc: undefined, keySource: keySource() }));
  ipcMain.handle('settings:set', (_e, patch) => {
    delete patch.apiKeyEnc;
    for (const k of ['glossaryOrder', 'glossaryOff']) {
      if (k in patch) patch[k] = (Array.isArray(patch[k]) ? patch[k] : []).filter((x) => typeof x === 'string').slice(0, 200);
    }
    const prev = store.get().displayId;
    store.set(patch);
    pushOverlaySettings();
    if ('displayId' in patch && patch.displayId !== prev) moveOverlayToSelectedDisplay();
    return true;
  });
  ipcMain.handle('key:save', (_e, key) => {
    key = String(key || '').trim();
    if (!key) {
      store.set({ apiKeyEnc: null });
      return { ok: true, source: keySource() };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: '此系統無法安全加密儲存金鑰，請改用環境變數 GEMINI_API_KEY 或 .env 檔。' };
    }
    store.set({ apiKeyEnc: safeStorage.encryptString(key).toString('base64') });
    return { ok: true, source: 'stored' };
  });
  ipcMain.handle('displays:list', () =>
    screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `螢幕 ${i + 1}（${d.bounds.width}×${d.bounds.height}）${d.id === screen.getPrimaryDisplay().id ? ' 主要' : ''}`,
    }))
  );

  ipcMain.handle('pipeline:start', async () => {
    if (pipeline) return { ok: false, error: '已在執行中' };
    const apiKey = getApiKey();
    if (!apiKey) return { ok: false, error: '尚未設定 Gemini API 金鑰' };
    const s = { ...store.get(), glossaries: currentGlossaries() };
    try {
      const p = new Pipeline({ apiKey, settings: s, outputBase: outputBase() });
      p.on('overlay', (st) => overlayWin?.webContents.send('overlay:state', st));
      p.on('log', (entry) => sendControl('pipeline:log', entry));
      p.on('status', (st) => sendControl('pipeline:status', st));
      p.on('error', (e) => sendControl('pipeline:error', e.message));
      await p.start();
      pipeline = p;
      lastSessionDir = p.outputDir;
      return { ok: true, dir: p.outputDir };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('pipeline:stop', async () => {
    const p = pipeline;
    pipeline = null;
    if (p) await p.stop();
    overlayWin?.webContents.send('overlay:state', { clear: true });
    return { ok: true, dir: p?.outputDir };
  });
  ipcMain.on('audio:chunk', (_e, buf, ch) => pipeline?.pushAudio(Buffer.from(buf), ch));

  ipcMain.handle('output:info', () => outputInfo());
  ipcMain.handle('output:choose', async () => {
    const r = await dialog.showOpenDialog(controlWin, {
      title: '選擇逐字稿與譯文的輸出資料夾',
      defaultPath: outputBase(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!r.canceled && r.filePaths[0]) store.set({ outputDir: r.filePaths[0] });
    return outputInfo();
  });
  ipcMain.handle('output:reset', () => {
    store.set({ outputDir: '' });
    return outputInfo();
  });
  // 只開啟本次場次或輸出根資料夾，不接受渲染程序傳來的任意路徑
  ipcMain.handle('output:open', (_e, which) => {
    const dir = which === 'session' && lastSessionDir ? lastSessionDir : outputBase();
    require('node:fs').mkdirSync(dir, { recursive: true });
    return shell.openPath(dir);
  });
  // 術語表：一份一個檔案，放在術語表資料夾。檔案路徑只在主程序處理。
  ipcMain.handle('glossary:list', () => {
    try {
      return { entries: gs().list(), ...glossaryInfo() };
    } catch (e) {
      return { entries: [], ...glossaryInfo(), error: `無法讀取術語表資料夾：${e.message}` };
    }
  });
  ipcMain.handle('glossary:dir-choose', async () => {
    const r = await dialog.showOpenDialog(controlWin, {
      title: '選擇術語表資料夾',
      defaultPath: glossaryDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!r.canceled && r.filePaths[0]) store.set({ glossaryDir: r.filePaths[0] });
    return glossaryInfo();
  });
  ipcMain.handle('glossary:dir-reset', () => {
    store.set({ glossaryDir: '' });
    return glossaryInfo();
  });
  ipcMain.handle('glossary:save', (_e, g) => gs().save(g || {}));
  ipcMain.handle('glossary:delete', (_e, id) => gs().remove(id, (p) => shell.trashItem(p)));
  ipcMain.handle('glossary:folder', () => {
    gs().list();
    return shell.openPath(glossaryDir());
  });
  ipcMain.handle('glossary:import', async () => {
    const r = await dialog.showOpenDialog(controlWin, {
      title: '匯入術語表',
      filters: [{ name: '術語表（txt／csv／tsv）', extensions: ['txt', 'csv', 'tsv'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled) return { added: [], errors: [] };
    const fsp = require('node:fs/promises');
    const added = [];
    const errors = [];
    for (const f of r.filePaths) {
      try {
        const st = await fsp.stat(f);
        if (st.size > 2_000_000) throw new Error('檔案超過 2 MB');
        const found = parseImport(path.basename(f), await fsp.readFile(f, 'utf8'));
        if (!found.length) throw new Error('沒有可用的詞條');
        for (const g of found) added.push(gs().save(g));
      } catch (e) {
        errors.push(`${path.basename(f)}：${e.message}`);
      }
    }
    return { added, errors };
  });
  ipcMain.handle('glossary:export', async () => {
    const r = await dialog.showSaveDialog(controlWin, {
      title: '匯出術語表',
      defaultPath: path.join(app.getPath('documents'), '術語表.csv'),
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false };
    require('node:fs').writeFileSync(r.filePath, exportCsv(gs().list()));
    return { ok: true };
  });
  ipcMain.handle('overlay:edit', (_e, on) => setEditMode(!!on));
  ipcMain.handle('overlay:toggle', () => toggleOverlayVisible());
}

function registerShortcuts() {
  const reg = (accel, fn) => {
    if (!globalShortcut.register(accel, fn)) console.warn('無法註冊快捷鍵：', accel);
  };
  reg('CommandOrControl+Alt+O', toggleOverlayVisible);
  reg('CommandOrControl+Alt+E', () => {
    setEditMode(!editMode);
    sendControl('cmd:edit', editMode);
  });
  reg('CommandOrControl+Alt+S', () => sendControl('cmd:toggle-run'));
}

// ---------- 啟動 ----------
app.whenReady().then(async () => {
  store = createSettingsStore(path.join(app.getPath('userData'), 'settings.json'));
  // 舊版單一術語表 → 搬成資料夾裡的一個檔案
  if (store.get().glossary.trim()) {
    gs().save({ name: '我的術語表', text: store.get().glossary });
    store.set({ glossary: '' });
  }

  // 只允許麥克風（audio）權限
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) =>
    cb(permission === 'media' && (details.mediaTypes || []).every((t) => t === 'audio'))
  );
  if (process.platform === 'darwin') {
    await systemPreferences.askForMediaAccess('microphone').catch(() => {});
  }

  registerIpc();
  createControl();
  createOverlay();
  registerShortcuts();
});

app.on('second-instance', () => {
  if (controlWin) {
    if (controlWin.isMinimized()) controlWin.restore();
    controlWin.focus();
  }
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
