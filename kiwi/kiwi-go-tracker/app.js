/* Kiwi Go Tracker - PWA locale, senza backend. Dati personali salvati sul dispositivo. */
const STORAGE_KEY = 'kiwi-go-tracker-db-v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const POD_CAPACITY = 1000;
const PUFF_LIQUID_ML_ESTIMATE = 0.001; // Ipotesi indicativa modificabile nel codice, non misura clinica.

const BASE_COLORS = {
  'Nero opaco': '#30363e',
  'Silver': '#aeb8c2',
  'Titanium': '#697681',
  'Blu notte': '#304b78',
  'Verde': '#376b59',
  'Rosa': '#a66f7e'
};
const TASTES = {
  'Mint': '#64d8b3',
  'Mango Ice': '#e5b34c',
  'Dry Tobacco': '#9b765b',
  'Smooth Tobacco': '#c49c74',
  'Blueberry Ice': '#718bdd',
  'Watermelon Ice': '#e67e83',
  'Altro': '#9aabb7'
};
const $ = (selector, root = document) => root.querySelector(selector);
function uiIcon(name, size = 18) { return `<svg class="ui-icon" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="icons/sprite.svg#${name}"></use></svg>`; }
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let db = readDatabase();
let currentUser = null;
let view = 'auth'; // auth | config | app
let authMode = 'login';
let activeTab = 'home';
let configReturnTab = 'home';
let draftConfig = null;
let selectedDay = dayKey(new Date());
let visibleMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let sceneController = null;
let sceneToken = 0;
let toastTimeout = null;
let deferredInstallPrompt = null;

function readDatabase() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (parsed && Array.isArray(parsed.users)) return parsed;
  } catch (error) {
    console.warn('Archivio locale non leggibile:', error);
  }
  return { version: 1, users: [], currentUserId: null };
}
function saveDatabase() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (error) {
    showToast('Spazio locale non disponibile: esporta i tuoi dati.');
    console.error(error);
  }
}
function uid() {
  return globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function formatDate(date, options = { day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Intl.DateTimeFormat('it-IT', options).format(date);
}
function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function money(value) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value || 0);
}
function formatTime(dateLike) {
  return new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(dateLike));
}
function getUser() {
  return db.users.find((user) => user.id === db.currentUserId) || null;
}
function getProfile() {
  return currentUser?.profile || {};
}
function getData() {
  return currentUser?.data || { logs: [], podHistory: [], activePod: null };
}
function defaultProfile() {
  return {
    deviceType: 'Kiwi Go', baseColor: 'Silver', taste: 'Mango Ice', customTaste: '',
    nicotine: 20, goal: 100, podPrice: 4.50, onboardingDone: false
  };
}
function defaultData(profile) {
  return {
    logs: [], podHistory: [],
    activePod: { id: uid(), taste: profile.taste || 'Mango Ice', puffs: 0, capacity: POD_CAPACITY, installedAt: new Date().toISOString() }
  };
}
function syncCurrentUser() {
  currentUser = getUser();
  if (!currentUser) {
    view = 'auth';
    return;
  }
  currentUser.profile ||= defaultProfile();
  currentUser.data ||= defaultData(currentUser.profile);
  currentUser.data.logs ||= [];
  currentUser.data.podHistory ||= [];
  if (!currentUser.data.activePod) currentUser.data.activePod = defaultData(currentUser.profile).activePod;
  view = currentUser.profile.onboardingDone ? 'app' : 'config';
  saveDatabase();
}

/* Password derivation with PBKDF2: no password in chiaro viene scritto nel localStorage.
   Resta comunque un accesso locale dimostrativo, non un sistema di account cloud. */
function bytesToBase64(bytes) {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}
function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
async function derivePassword(password, saltBase64) {
  if (!globalThis.crypto?.subtle) throw new Error('Per creare un profilo serve aprire l’app tramite HTTPS o localhost.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: base64ToBytes(saltBase64), iterations: 120000, hash: 'SHA-256' }, key, 256);
  return bytesToBase64(new Uint8Array(bits));
}
async function registerAccount({ username, email, password }) {
  const duplicate = db.users.some((u) => u.email.toLowerCase() === email.toLowerCase() || u.username.toLowerCase() === username.toLowerCase());
  if (duplicate) throw new Error('Esiste già un profilo con questa email o username.');
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const saltBase64 = bytesToBase64(salt);
  const passwordHash = await derivePassword(password, saltBase64);
  const profile = defaultProfile();
  const user = { id: uid(), username, email, salt: saltBase64, passwordHash, createdAt: new Date().toISOString(), profile, data: defaultData(profile) };
  db.users.push(user);
  db.currentUserId = user.id;
  saveDatabase();
  syncCurrentUser();
}
async function loginAccount({ identifier, password }) {
  const user = db.users.find((u) => u.email.toLowerCase() === identifier.toLowerCase() || u.username.toLowerCase() === identifier.toLowerCase());
  if (!user) throw new Error('Profilo non trovato. Controlla email o username.');
  const hash = await derivePassword(password, user.salt);
  if (hash !== user.passwordHash) throw new Error('Password non corretta.');
  db.currentUserId = user.id;
  saveDatabase();
  syncCurrentUser();
}

function setHeaderVisibility(visible) {
  $('#topbar').hidden = !visible;
  $('#bottomNav').hidden = !visible || view !== 'app';
  $('#headerSettings').hidden = !visible;
}
function render() {
  if (view === 'auth') {
    disposeScene();
    setHeaderVisibility(false);
    $('#appView').innerHTML = renderAuth();
  } else if (view === 'config') {
    $('#bottomNav').hidden = true;
    $('#topbar').hidden = true;
    $('#appView').innerHTML = renderConfigurator();
    mountScene();
  } else {
    disposeScene();
    setHeaderVisibility(true);
    $('#bottomNav').hidden = false;
    $('#appView').innerHTML = activeTab === 'home' ? renderHome() : activeTab === 'calendar' ? renderCalendar() : renderPods();
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.tab === activeTab));
  }
}

function renderAuth() {
  const registering = authMode === 'register';
  return `
    <div class="auth-screen">
      <div class="auth-hero">
        <div class="auth-logo" aria-hidden="true"><img src="icons/logo-mark.png" alt=""></div>
        <div class="eyebrow">UN PICCOLO PASSO ALLA VOLTA</div>
        <h1>Più consapevolezza.<br><span style="color:var(--mint)">Meno automatismi.</span></h1>
        <p>Un diario personale per osservare le tue abitudini, capire i momenti più frequenti e tenere traccia dei tuoi obiettivi.</p>
      </div>
      <div class="card auth-card">
        <div class="segment-switch" role="tablist" aria-label="Accesso o registrazione">
          <button type="button" data-action="auth-mode" data-mode="login" class="${registering ? '' : 'active'}">Accedi</button>
          <button type="button" data-action="auth-mode" data-mode="register" class="${registering ? 'active' : ''}">Registrati</button>
        </div>
        <form id="authForm" class="form-stack" novalidate>
          ${registering ? `<div class="field"><label for="authUsername">Username</label><input id="authUsername" name="username" autocomplete="username" placeholder="Come vuoi essere chiamato" required maxlength="28"></div>` : ''}
          <div class="field"><label for="authIdentifier">${registering ? 'Email' : 'Email o username'}</label><input id="authIdentifier" name="identifier" type="${registering ? 'email' : 'text'}" autocomplete="${registering ? 'email' : 'username'}" placeholder="${registering ? 'nome@email.com' : 'La tua email o username'}" required></div>
          <div class="field"><label for="authPassword">Password</label><input id="authPassword" name="password" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" placeholder="${registering ? 'Almeno 8 caratteri' : 'La tua password'}" minlength="8" required></div>
          <div id="authError" class="form-error" aria-live="polite"></div>
          <button class="btn primary full" id="authSubmit" type="submit">${registering ? 'Crea il mio profilo' : 'Accedi'} ${uiIcon('arrow-right', 17)}</button>
        </form>
      </div>
      <p class="auth-note">I dati restano su questo dispositivo. Non inserire informazioni personali che non desideri conservare in locale. Questo strumento non è un dispositivo medico né un servizio sanitario.</p>
    </div>`;
}

function getTasteName(config = getProfile()) {
  return config.taste === 'Altro' && config.customTaste?.trim() ? config.customTaste.trim() : config.taste;
}
function renderConfigurator() {
  const config = draftConfig || { ...defaultProfile(), ...getProfile() };
  const baseColor = BASE_COLORS[config.baseColor] || BASE_COLORS['Nero opaco'];
  const tasteColor = TASTES[config.taste] || TASTES.Altro;
  const firstTime = !getProfile().onboardingDone;
  return `
    <div class="config-header">
      <button class="back-button" type="button" data-action="config-back">${firstTime ? '' : `${uiIcon('arrow-left', 15)} Torna indietro`}</button>
      <span class="pill ${firstTime ? 'ok' : ''}">${firstTime ? 'CONFIGURAZIONE INIZIALE' : 'IL TUO DISPOSITIVO'}</span>
    </div>
    <div class="page-heading"><div><div class="eyebrow">${firstTime ? 'BENVENUTO' : 'PERSONALIZZA'}</div><h1>${firstTime ? 'Configuriamo il tuo device.' : 'Il tuo setup'}</h1><p class="subtitle">Ruota il modello con un dito e scegli i dettagli del dispositivo.</p></div></div>
    <div class="card stage-card">
      <div class="stage-head"><span class="card-title">${uiIcon('device', 16)} Anteprima Kiwi Go</span><span class="pill blue">${uiIcon('rotate-3d', 13)} 360° touch</span></div>
      <div class="stage" id="deviceStage">
        <canvas id="deviceCanvas" aria-label="Modello 3D interattivo del dispositivo"></canvas>
        <div class="model-fallback" id="modelFallback">
          <div class="fallback-device" id="fallbackDevice" style="--base-color:${baseColor};--pod-color:${tasteColor}">
            <div class="fallback-pod" id="fallbackPod"></div><div class="fallback-base" id="fallbackBase"><span class="fallback-indicator"></span><span class="fallback-brand-label">KIWI</span></div>
          </div>
        </div>
        <span class="stage-hint">${uiIcon('rotate-3d', 12)} Trascina per ruotare · pinch per zoom</span>
      </div>
    </div>
    <div class="config-section card">
      <div class="card-head"><span class="card-title config-section-title">${uiIcon('device')} <span>Dispositivo</span></span></div>
      <div class="field"><label for="deviceType">Modello</label><select id="deviceType"><option ${config.deviceType === 'Kiwi Go' ? 'selected' : ''}>Kiwi Go</option><option ${config.deviceType === 'Kiwi Go+' ? 'selected' : ''}>Kiwi Go+</option></select></div>
      <div class="field" style="margin-top:13px"><span class="field-label">Colore della base</span>
        <div class="color-options" role="group" aria-label="Colore base">
          ${Object.entries(BASE_COLORS).map(([name, color]) => `<button type="button" class="swatch" title="${name}" aria-label="${name}" aria-pressed="${config.baseColor === name}" data-action="base-color" data-value="${name}" style="background:${color}"></button>`).join('')}
        </div>
        <span class="field-help" id="baseColorLabel">${escapeHTML(config.baseColor)}</span>
      </div>
    </div>
    <div class="config-section card">
      <div class="card-head"><span class="card-title config-section-title">${uiIcon('droplet')} <span>Gusto / pod</span></span><span class="pill ok">Pod attiva</span></div>
      <div class="taste-options" role="group" aria-label="Seleziona gusto">
        ${Object.keys(TASTES).map((taste) => `<button type="button" class="taste-chip" aria-pressed="${config.taste === taste}" data-action="taste" data-value="${taste}">${taste}</button>`).join('')}
      </div>
      <div class="field" id="customTasteWrap" style="margin-top:12px;${config.taste === 'Altro' ? '' : 'display:none'}"><label for="customTaste">Nome del gusto</label><input id="customTaste" maxlength="35" placeholder="Inserisci il gusto" value="${escapeHTML(config.customTaste || '')}"></div>
      <p class="field-help" style="margin-top:10px">Il colore del segmento superiore cambia con il gusto selezionato. Il modello è una rappresentazione illustrativa, non una replica tecnica del dispositivo.</p>
    </div>
    <div class="config-section card">
      <div class="card-head"><span class="card-title config-section-title">${uiIcon('target')} <span>I tuoi obiettivi</span></span></div>
      <div class="form-grid">
        <div class="field"><label for="nicotine">Nicotina (mg/ml)</label><select id="nicotine">${[0,10,20].map((n) => `<option value="${n}" ${Number(config.nicotine) === n ? 'selected' : ''}>${n} mg/ml</option>`).join('')}</select></div>
        <div class="field"><label for="dailyGoal">Obiettivo al giorno</label><select id="dailyGoal">${[50,100,150].map((n) => `<option value="${n}" ${Number(config.goal) === n ? 'selected' : ''}>${n} tiri</option>`).join('')}<option value="200" ${Number(config.goal) === 200 ? 'selected' : ''}>200 tiri</option></select></div>
        <div class="field full-field"><label for="podPrice">Costo medio pod / dispositivo (€)</label><input id="podPrice" type="number" min="0" max="100" step="0.10" inputmode="decimal" value="${Number(config.podPrice || 4.5).toFixed(2)}"></div>
      </div>
      <p class="field-help" style="margin-top:10px">L’obiettivo è un riferimento personale: puoi modificarlo in qualsiasi momento e ridurlo gradualmente.</p>
    </div>
    <div class="config-footer"><button class="btn primary full" type="button" data-action="save-config">${firstTime ? 'Salva e continua' : 'Salva configurazione'} ${uiIcon('arrow-right', 17)}</button></div>
    ${firstTime ? '<p class="disclaimer">Puoi iniziare con un obiettivo realistico e rivederlo nel tempo. Il tracker non indica una quantità sicura di utilizzo.</p>' : ''}`;
}

function mountScene() {
  disposeScene();
  const myToken = ++sceneToken;
  const canvas = $('#deviceCanvas');
  const fallback = $('#modelFallback');
  if (!canvas || !fallback) return;
  fallback.hidden = false;
  applyFallbackStyles();
  // Three.js è caricato in modo lazy: se non raggiungibile, resta visibile il modello CSS 3D.
  import('./three-scene.js').then(async (module) => {
    if (myToken !== sceneToken || view !== 'config' || !$('#deviceCanvas')) return;
    sceneController = await module.mountDeviceScene(canvas, draftConfig || getProfile());
    if (sceneController && myToken === sceneToken) fallback.hidden = true;
    else if (!sceneController) enableFallbackRotation();
  }).catch((error) => {
    console.info('Anteprima Three.js non disponibile, uso il fallback CSS.', error);
    if (fallback) fallback.hidden = false;
    enableFallbackRotation();
  });
}
function enableFallbackRotation() {
  const stage = $('#deviceStage');
  const model = $('#fallbackDevice');
  if (!stage || !model || stage.dataset.fallbackReady === 'yes') return;
  stage.dataset.fallbackReady = 'yes';
  stage.style.touchAction = 'none';
  let pointer = null;
  let rotateX = -8;
  let rotateY = -16;
  let scale = 1;
  const paint = () => { model.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(${scale})`; };
  stage.addEventListener('pointerdown', (event) => { pointer = { x: event.clientX, y: event.clientY, rx: rotateX, ry: rotateY }; stage.setPointerCapture?.(event.pointerId); });
  stage.addEventListener('pointermove', (event) => {
    if (!pointer) return;
    rotateY = pointer.ry + (event.clientX - pointer.x) * .55;
    rotateX = Math.max(-35, Math.min(35, pointer.rx - (event.clientY - pointer.y) * .32));
    paint();
  });
  const release = () => { pointer = null; };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('wheel', (event) => { scale = Math.max(.82, Math.min(1.2, scale - Math.sign(event.deltaY) * .035)); paint(); }, { passive: true });
}
function disposeScene() {
  sceneToken += 1;
  if (sceneController) {
    try { sceneController.dispose(); } catch (error) { console.warn(error); }
    sceneController = null;
  }
}
function applyFallbackStyles() {
  const model = $('#fallbackDevice');
  if (!model || !draftConfig) return;
  model.style.setProperty('--base-color', BASE_COLORS[draftConfig.baseColor] || BASE_COLORS['Nero opaco']);
  model.style.setProperty('--pod-color', TASTES[draftConfig.taste] || TASTES.Altro);
  model.style.transform = 'rotate(-5deg) rotateY(-12deg)';
  model.style.setProperty('--pod-offset', draftConfig.deviceType === 'Kiwi Go+' ? '3px' : '0px');
  model.classList.toggle('is-go-plus', draftConfig.deviceType === 'Kiwi Go+');
}
function updateSceneFromDraft() {
  applyFallbackStyles();
  if (sceneController) sceneController.update(draftConfig);
}
function readConfigForm() {
  if (!draftConfig) draftConfig = { ...defaultProfile(), ...getProfile() };
  const deviceType = $('#deviceType')?.value || draftConfig.deviceType;
  const nicotine = Number($('#nicotine')?.value ?? draftConfig.nicotine);
  const goal = Number($('#dailyGoal')?.value ?? draftConfig.goal);
  const podPrice = Math.max(0, Number($('#podPrice')?.value ?? draftConfig.podPrice));
  const customTaste = $('#customTaste')?.value ?? draftConfig.customTaste;
  draftConfig = { ...draftConfig, deviceType, nicotine, goal, podPrice, customTaste };
  return draftConfig;
}
function saveConfiguration() {
  readConfigForm();
  const profile = currentUser.profile;
  const taste = draftConfig.taste === 'Altro' && !draftConfig.customTaste.trim() ? 'Altro' : draftConfig.taste;
  Object.assign(profile, {
    deviceType: draftConfig.deviceType, baseColor: draftConfig.baseColor, taste,
    customTaste: draftConfig.customTaste.trim(), nicotine: draftConfig.nicotine,
    goal: draftConfig.goal, podPrice: draftConfig.podPrice, onboardingDone: true
  });
  if (!currentUser.data.activePod) currentUser.data.activePod = defaultData(profile).activePod;
  currentUser.data.activePod.taste = getTasteName(profile);
  currentUser.data.activePod.color = TASTES[profile.taste] || TASTES.Altro;
  saveDatabase();
  view = 'app';
  activeTab = configReturnTab || 'home';
  render();
  showToast('Configurazione salvata.');
}

function getLogsForDay(key) {
  return getData().logs.filter((log) => dayKey(new Date(log.at)) === key).sort((a, b) => new Date(a.at) - new Date(b.at));
}
function countForDay(key) { return getLogsForDay(key).length; }
function getCluster(logs) {
  if (logs.length < 5) return null;
  const sorted = [...logs].sort((a, b) => new Date(a.at) - new Date(b.at));
  let best = null;
  for (let start = 0; start < sorted.length - 4; start++) {
    let end = start;
    while (end < sorted.length && new Date(sorted[end].at) - new Date(sorted[start].at) <= 10 * 60 * 1000) end++;
    const count = end - start;
    if (count >= 5) {
      const candidate = { start: sorted[start].at, end: sorted[end - 1].at, count };
      if (!best || new Date(candidate.end) > new Date(best.end)) best = candidate;
    }
  }
  return best;
}
function getActiveCooldown() {
  const cluster = getCluster(getLogsForDay(dayKey(new Date())));
  if (!cluster) return null;
  const until = new Date(cluster.end).getTime() + 5 * 60 * 1000;
  if (until <= Date.now()) return null;
  return { ...cluster, until };
}
function getDayStatus(key) {
  const logs = getLogsForDay(key);
  const count = logs.length;
  if (count === 0) return 'neutral';
  if (count > Number(getProfile().goal || 100)) return 'red';
  if (count >= Number(getProfile().goal || 100) * .85 || getCluster(logs)) return 'yellow';
  return 'green';
}
function currentStreak() {
  let streak = 0;
  const goal = Number(getProfile().goal || 100);
  const today = new Date();
  for (let offset = 0; offset < 370; offset++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    if (countForDay(dayKey(d)) > goal) break;
    streak++;
  }
  return streak;
}
function addQuickLog() {
  const now = new Date();
  getData().logs.push({ id: uid(), at: now.toISOString() });
  if (getData().activePod) getData().activePod.puffs = Number(getData().activePod.puffs || 0) + 1;
  saveDatabase();
  if (navigator.vibrate) navigator.vibrate(22);
  render();
  const count = countForDay(dayKey(now));
  const cluster = getCluster(getLogsForDay(dayKey(now)));
  if (cluster) showToast('Pausa consigliata: hai registrato 5+ tiri in 10 minuti.');
  else if (count > Number(getProfile().goal)) showToast('Hai superato il tuo obiettivo di oggi.');
  else showToast('+1 registrato.');
}
function replacePod() {
  const data = getData();
  const old = data.activePod;
  if (old) data.podHistory.unshift({ ...old, finishedAt: new Date().toISOString(), puffs: Number(old.puffs || 0), rating: 0 });
  data.activePod = { id: uid(), taste: getTasteName(), puffs: 0, capacity: POD_CAPACITY, installedAt: new Date().toISOString() };
  saveDatabase();
  render();
  showToast('Nuova pod registrata.');
}

function renderHome() {
  const profile = getProfile();
  const data = getData();
  const today = dayKey(new Date());
  const count = countForDay(today);
  const goal = Number(profile.goal || 100);
  const percent = Math.min(100, Math.round((count / Math.max(1, goal)) * 100));
  const status = getDayStatus(today);
  const statusText = status === 'red' ? 'Limite superato' : status === 'yellow' ? 'Vicino al limite' : 'In linea con il tuo obiettivo';
  const activePod = data.activePod || { puffs: 0, capacity: POD_CAPACITY, taste: getTasteName() };
  const podPercent = Math.min(100, Math.round((Number(activePod.puffs || 0) / (activePod.capacity || POD_CAPACITY)) * 100));
  const nicotineEstimate = count * Number(profile.nicotine || 0) * PUFF_LIQUID_ML_ESTIMATE;
  const cooldown = getActiveCooldown();
  return `
    <div class="page-heading"><div><div class="eyebrow">${formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()}</div><h1>Ciao, ${escapeHTML(currentUser.username)}.</h1><p class="subtitle">Osserva le abitudini, un passo alla volta.</p></div><span class="pill ${status === 'red' ? 'danger' : status === 'yellow' ? 'warn' : 'ok'}">${statusText}</span></div>
    <div class="card">
      <div class="card-head"><span class="card-title">${uiIcon('device', 16)} Dispositivo attivo</span><button class="text-button" type="button" data-action="configure">Configura ${uiIcon('arrow-right', 13)}</button></div>
      <div class="device-summary">
        <div class="mini-device" style="--pod-color:${TASTES[profile.taste] || TASTES.Altro};background:linear-gradient(90deg,${BASE_COLORS[profile.baseColor] || BASE_COLORS.Silver},#f8faf8 18%,#b5c0ba 48%,#ffffff 73%,${BASE_COLORS[profile.baseColor] || BASE_COLORS.Silver})"></div>
        <div class="device-meta"><strong>${escapeHTML(profile.deviceType || 'Kiwi Go')}</strong><p>${escapeHTML(getTasteName(profile))} · ${Number(profile.nicotine)} mg/ml</p><p>${escapeHTML(profile.baseColor || 'Nero opaco')}</p></div>
        <span class="pill ${podPercent >= 90 ? 'warn' : 'ok'}">${podPercent}%</span>
      </div>
      <div style="margin-top:14px"><div class="progress-track"><div class="progress-fill ${podPercent >= 90 ? 'warn' : ''}" style="width:${podPercent}%"></div></div><div class="progress-meta"><span>Durata stimata pod</span><strong>${Math.max(0, (activePod.capacity || POD_CAPACITY) - Number(activePod.puffs || 0))} tiri stimati rimanenti</strong></div></div>
      <div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="text-button" data-action="replace-pod">${uiIcon('recycle', 14)} Sostituisci pod / dispositivo</button></div>
    </div>
    <div class="card today-card section-gap">
      <div class="today-status"><span class="pill ${status === 'red' ? 'danger' : status === 'yellow' ? 'warn' : 'ok'}">${status === 'red' ? uiIcon('alert', 13) : status === 'yellow' ? uiIcon('clock', 13) : uiIcon('check', 13)} ${status === 'red' ? 'Oltre il limite' : status === 'yellow' ? 'Attenzione' : 'Buon andamento'}</span><span class="muted small">OBIETTIVO ${goal}</span></div>
      <div class="count-wrap"><div class="count-ring" style="--progress:${percent * 3.6}deg"><div class="count-inner"><div class="big-count">${count}<small> / ${goal}</small></div><div class="count-caption">registrate oggi</div></div></div></div>
      <div class="today-progress"><div class="progress-track"><div class="progress-fill ${status === 'red' ? 'danger' : status === 'yellow' ? 'warn' : ''}" style="width:${percent}%"></div></div><div class="progress-meta"><span>${percent}% del tuo obiettivo</span><strong>${Math.max(0, goal - count)} al limite impostato</strong></div></div>
      <div class="metric-row">
        <div class="metric"><strong>${uiIcon('flame', 15)} ${currentStreak()}</strong><span>giorni sotto il limite</span></div>
        <div class="metric"><strong>${uiIcon('droplet', 15)} ${nicotineEstimate.toFixed(2)}<small style="font-size:10px"> mg*</small></strong><span>stima teorica del liquido</span></div>
        <div class="metric"><strong>${uiIcon('target', 15)} ${Math.max(0, goal - count)}</strong><span>per restare nel tuo obiettivo</span></div>
      </div>
      ${cooldown ? `<div class="cooldown"><div class="cooldown-icon">${uiIcon('clock', 17)}</div><div><strong>Pausa consigliata · <span id="cooldownTimer">05:00</span></strong><p>${cooldown.count} tiri in 10 minuti. Prenditi qualche minuto prima di una nuova sessione.</p></div></div>` : ''}
    </div>
    <div class="quick-log-area"><button class="quick-log" type="button" data-action="quick-log" aria-label="Registra una svapata"><span class="plus">${uiIcon('plus', 30)}</span><span class="quick-label">QUICK LOG</span></button></div>
    <p class="disclaimer">* Stima puramente teorica basata su 0,001 ml di liquido per tiro × concentrazione indicata. Non misura la nicotina assorbita e può differire molto dall’esposizione reale. Non esiste un numero di tiri privo di rischio.</p>`;
}

function renderCalendar() {
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leading = (firstDay.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < leading; i++) cells.push('<div class="day-cell empty" aria-hidden="true"></div>');
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day);
    const key = dayKey(date);
    const status = getDayStatus(key);
    const selected = key === selectedDay;
    const today = key === dayKey(new Date());
    cells.push(`<button type="button" class="day-cell ${status} ${selected ? 'selected' : ''} ${today ? 'today' : ''}" data-action="select-day" data-day="${key}" aria-label="${formatDate(date)}: ${countForDay(key)} tiri">${day}</button>`);
  }
  const monthName = formatDate(visibleMonth, { month: 'long', year: 'numeric' });
  return `
    <div class="page-heading"><div><div class="eyebrow">IL TUO ANDAMENTO</div><h1>Analisi</h1><p class="subtitle">Osserva i tuoi ritmi senza giudicarti.</p></div><span class="pill blue">${getData().logs.length} log</span></div>
    <div class="card">
      <div class="card-head"><span class="card-title">${uiIcon('calendar-days', 16)} Calendario mensile</span><span class="pill">${Number(getProfile().goal)} / giorno</span></div>
      <div class="month-nav"><button type="button" data-action="month-prev" aria-label="Mese precedente">${uiIcon('chevron-left', 17)}</button><strong>${escapeHTML(monthName)}</strong><button type="button" data-action="month-next" aria-label="Mese successivo">${uiIcon('chevron-right', 17)}</button></div>
      <div class="calendar-grid">${['L','M','M','G','V','S','D'].map((day) => `<div class="weekday">${day}</div>`).join('')}${cells.join('')}</div>
      <div class="legend"><span><i></i>In linea</span><span><i class="y"></i>Vicino / cluster</span><span><i class="r"></i>Oltre il limite</span><span><i class="n"></i>Nessun dato</span></div>
    </div>
    ${renderDayDetail(selectedDay)}`;
}
function renderDayDetail(key) {
  const logs = getLogsForDay(key);
  const count = logs.length;
  const goal = Number(getProfile().goal || 100);
  const cluster = getCluster(logs);
  const status = getDayStatus(key);
  const hours = Array.from({ length: 24 }, () => 0);
  logs.forEach((log) => { hours[new Date(log.at).getHours()]++; });
  const maxHour = Math.max(1, ...hours);
  const heat = hours.map((amount, hour) => {
    const level = amount === 0 ? 0 : amount / maxHour < .26 ? 1 : amount / maxHour < .51 ? 2 : amount / maxHour < .76 ? 3 : 4;
    return `<div class="heat-cell" data-level="${level}" title="${String(hour).padStart(2,'0')}:00 · ${amount} tiri">${String(hour).padStart(2,'0')}</div>`;
  }).join('');
  const advice = buildAdvice(key, logs, cluster);
  const percentage = goal ? Math.round((count / goal) * 100) : 0;
  return `
    <div class="card section-gap">
      <div class="card-head"><div><div class="eyebrow">DETTAGLIO GIORNO</div><span class="card-title">${escapeHTML(formatDate(parseDay(key), { weekday:'long', day:'numeric', month:'long' }))}</span></div><span class="pill ${status === 'red' ? 'danger' : status === 'yellow' ? 'warn' : status === 'green' ? 'ok' : ''}">${status === 'red' ? 'Oltre limite' : status === 'yellow' ? 'Attenzione' : status === 'green' ? 'In linea' : 'Nessun dato'}</span></div>
      <div class="detail-stat-row"><div class="detail-stat"><strong>${count}</strong><span>tiri registrati</span></div><div class="detail-stat"><strong>${percentage}%</strong><span>del tuo obiettivo</span></div><div class="detail-stat"><strong>${cluster ? cluster.count : 0}</strong><span>tiri nel cluster rilevato</span></div></div>
      <div class="card-head" style="margin:17px 0 10px"><span class="card-title">${uiIcon('chart', 16)} Heatmap oraria</span><span class="muted small">00–23</span></div>
      <div class="heatmap">${heat}</div>
      <div class="advice"><span class="advice-icon">${uiIcon('sparkles', 18)}</span><p>${escapeHTML(advice)}</p></div>
      ${logs.length ? `<div style="margin-top:15px"><div class="card-title" style="margin-bottom:8px">Ultime registrazioni</div>${logs.slice(-5).reverse().map((log) => `<div class="history-item"><div class="history-main"><strong>${uiIcon('plus', 13)} 1 tiro</strong><span>${formatTime(log.at)}</span></div><span class="pill">${escapeHTML(formatDate(new Date(log.at), { hour:'2-digit', minute:'2-digit' }))}</span></div>`).join('')}</div>` : '<div class="empty-state">Nessun tiro registrato in questo giorno.<br>Quando aggiungi un Quick Log, qui vedrai il dettaglio.</div>'}
    </div>`;
}
function buildAdvice(key, logs, cluster) {
  const count = logs.length;
  const goal = Number(getProfile().goal || 100);
  if (cluster) return `Hai registrato ${cluster.count} tiri tra le ${formatTime(cluster.start)} e le ${formatTime(cluster.end)}: prova a distanziare le sessioni e a fare una pausa. Il dato è descrittivo, non una diagnosi.`;
  if (count > goal) return `Hai registrato ${count - goal} tiri oltre il tuo obiettivo impostato. Puoi provare a scegliere un piccolo passo di riduzione per domani, senza cercare di recuperare tutto in un solo giorno.`;
  const previous = new Date(parseDay(key).getFullYear(), parseDay(key).getMonth(), parseDay(key).getDate() - 1);
  const previousCount = countForDay(dayKey(previous));
  if (count > 0 && previousCount > 0 && count < previousCount && count <= goal) {
    const reduction = Math.round((1 - count / previousCount) * 100);
    return `Giornata sotto il limite e ${reduction}% in meno rispetto al giorno precedente. Riconosci il progresso, anche quando è piccolo.`;
  }
  if (count > 0 && count >= goal * .85) return `Sei vicino al limite che hai scelto. Nota in quali momenti arriva l'impulso e prova a inserire una pausa consapevole.`;
  if (count > 0) return `Oggi sei rimasto entro il tuo obiettivo. Continua a osservare gli orari e le situazioni, senza trasformare il numero in un giudizio.`;
  return 'Non ci sono registrazioni per questa data. Un giorno senza dati non è un successo né un fallimento: puoi semplicemente riprendere il monitoraggio quando vuoi.';
}

function getPuffsBetween(daysBack) {
  const from = new Date();
  from.setHours(0,0,0,0);
  from.setDate(from.getDate() - daysBack + 1);
  return getData().logs.filter((log) => new Date(log.at) >= from).length;
}
function renderPods() {
  const data = getData();
  const profile = getProfile();
  const price = Math.max(0, Number(profile.podPrice || 0));
  const weeklyPuffs = getPuffsBetween(7);
  const monthlyPuffs = getPuffsBetween(30);
  const weeklyCost = weeklyPuffs / POD_CAPACITY * price;
  const monthlyCost = monthlyPuffs / POD_CAPACITY * price;
  const saving = monthlyCost * .2;
  const active = data.activePod || { puffs: 0, installedAt: new Date().toISOString(), taste: getTasteName() };
  return `
    <div class="page-heading"><div><div class="eyebrow">POD, COSTI E PROFILO</div><h1>Il tuo riepilogo</h1><p class="subtitle">Tieni sotto controllo durata, spese e impostazioni.</p></div></div>
    <div class="card">
      <div class="card-head"><span class="card-title">${uiIcon('device', 16)} Pod / dispositivo attivo</span><span class="pill ok">In uso</span></div>
      <div class="device-summary"><div class="mini-device" style="--pod-color:${TASTES[profile.taste] || TASTES.Altro};background:linear-gradient(90deg,${BASE_COLORS[profile.baseColor] || BASE_COLORS.Silver},#f8faf8 18%,#b5c0ba 48%,#ffffff 73%,${BASE_COLORS[profile.baseColor] || BASE_COLORS.Silver})"></div><div class="device-meta"><strong>${escapeHTML(profile.deviceType)}</strong><p>${escapeHTML(active.taste || getTasteName())}</p><p>Inserita il ${escapeHTML(formatDate(new Date(active.installedAt), { day:'numeric', month:'short' }))}</p></div></div>
      <div style="margin-top:15px"><div class="progress-track"><div class="progress-fill ${active.puffs >= 900 ? 'warn' : ''}" style="width:${Math.min(100, active.puffs / POD_CAPACITY * 100)}%"></div></div><div class="progress-meta"><span>${Number(active.puffs || 0)} / ${POD_CAPACITY} tiri stimati</span><strong>${Math.max(0, POD_CAPACITY - Number(active.puffs || 0))} rimanenti</strong></div></div>
      <button class="btn full" type="button" style="margin-top:14px" data-action="replace-pod">${uiIcon('recycle', 16)} Registra sostituzione pod / dispositivo</button>
    </div>
    <div class="card section-gap">
      <div class="card-head"><span class="card-title">${uiIcon('wallet', 16)} Portafoglio stimato</span><span class="pill">€ EUR</span></div>
      <div class="cost-grid"><div class="cost-card"><span>Ultimi 7 giorni</span><strong>${money(weeklyCost)}</strong><span>${weeklyPuffs} tiri registrati</span></div><div class="cost-card"><span>Ultimi 30 giorni</span><strong>${money(monthlyCost)}</strong><span>${monthlyPuffs} tiri registrati</span></div></div>
      <div class="advice"><span class="advice-icon">${uiIcon('chart', 18)}</span><p>Con una riduzione del 20% dei tiri, il risparmio teorico su 30 giorni sarebbe circa <strong>${money(saving)}</strong>, mantenendo invariato il costo unitario stimato.</p></div>
      <p class="field-help" style="margin-top:10px">Stima semplificata: costo inserito ÷ 1.000 tiri × tiri registrati. Il consumo reale può variare e il costo effettivo non è necessariamente proporzionale.</p>
    </div>
    <div class="card section-gap">
      <div class="card-head"><span class="card-title">${uiIcon('clipboard-list', 16)} Storico pod</span><span class="pill">${data.podHistory.length} sostituzioni</span></div>
      ${data.podHistory.length ? data.podHistory.slice(0,15).map((pod) => `<div class="history-item"><div class="history-main"><strong>${escapeHTML(pod.taste || 'Gusto non indicato')}</strong><span>${formatDate(new Date(pod.finishedAt), { day:'numeric', month:'short', year:'numeric' })} · ${Number(pod.puffs || 0)} tiri</span></div><div class="stars" aria-label="Voto gusto da 1 a 5">${[1,2,3,4,5].map((rating) => `<button class="star ${Number(pod.rating) >= rating ? 'active' : ''}" type="button" data-action="rate-pod" data-id="${pod.id}" data-rating="${rating}" aria-label="Vota ${rating} stelle">★</button>`).join('')}</div></div>`).join('') : '<div class="empty-state">Non hai ancora registrato sostituzioni.<br>Quando cambi pod o dispositivo, lo storico apparirà qui.</div>'}
    </div>
    <div class="card section-gap">
      <div class="card-head"><span class="card-title">${uiIcon('settings', 16)} Impostazioni</span><span class="pill blue">Profilo locale</span></div>
      <div class="settings-row"><div><strong>Configuratore dispositivo</strong><span>Modello, colore, gusto, nicotina e obiettivo.</span></div><button class="btn small-btn" type="button" data-action="configure">Apri ${uiIcon('arrow-right', 13)}</button></div>
      <div class="settings-row"><div><strong>Obiettivo giornaliero</strong><span>Attualmente ${Number(profile.goal)} tiri · ${Number(profile.nicotine)} mg/ml</span></div><button class="btn small-btn" type="button" data-action="configure">Modifica</button></div>
      <div class="settings-row"><div><strong>Esporta i tuoi dati</strong><span>Scarica una copia JSON di log, pod e configurazione.</span></div><button class="btn small-btn" type="button" data-action="export">${uiIcon('download', 13)} Esporta</button></div>
      <div class="settings-row"><div><strong>Esci dal profilo</strong><span>I dati restano salvati su questo dispositivo.</span></div><button class="btn small-btn" type="button" data-action="logout">${uiIcon('log-out', 13)} Esci</button></div>
      <div class="settings-row"><div><strong>Elimina il profilo locale</strong><span>Cancella in modo permanente dati e credenziali da questo browser.</span></div><button class="btn small-btn danger" type="button" data-action="delete-account">${uiIcon('trash', 13)} Elimina</button></div>
    </div>
    <p class="disclaimer">Le stime della pod, del costo e della nicotina sono approssimative e dipendono dai valori inseriti. Il tracker non misura l'esposizione reale, non fornisce indicazioni cliniche e non sostituisce un professionista sanitario.</p>`;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('show'), 2400);
}
function updateCooldownClock() {
  const element = $('#cooldownTimer');
  if (!element) return;
  const cooldown = getActiveCooldown();
  if (!cooldown) {
    element.textContent = '00:00';
    return;
  }
  const seconds = Math.max(0, Math.ceil((cooldown.until - Date.now()) / 1000));
  element.textContent = `${String(Math.floor(seconds / 60)).padStart(2,'0')}:${String(seconds % 60).padStart(2,'0')}`;
}
function exportUserData() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Kiwi Go Tracker',
    note: 'Esportazione locale; stime non cliniche.',
    profile: currentUser.profile,
    data: currentUser.data
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `kiwi-tracker-backup-${dayKey(new Date())}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Backup JSON scaricato.');
}
function openConfigurator() {
  configReturnTab = activeTab;
  draftConfig = { ...defaultProfile(), ...getProfile() };
  view = 'config';
  render();
}
function logout() {
  db.currentUserId = null;
  saveDatabase();
  currentUser = null;
  view = 'auth';
  authMode = 'login';
  render();
  showToast('Sei uscito dal profilo.');
}
function deleteAccount() {
  const confirmed = window.confirm('Eliminare il profilo e tutti i dati salvati in questo browser? Questa operazione non può essere annullata.');
  if (!confirmed) return;
  db.users = db.users.filter((user) => user.id !== currentUser.id);
  db.currentUserId = null;
  saveDatabase();
  currentUser = null;
  view = 'auth';
  render();
  showToast('Profilo locale eliminato.');
}

/* Event delegation: i controlli restano funzionanti anche dopo il re-render della schermata. */
document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.tab) {
    activeTab = button.dataset.tab;
    render();
    return;
  }
  const action = button.dataset.action;
  if (!action) return;
  switch (action) {
    case 'auth-mode':
      authMode = button.dataset.mode;
      render();
      break;
    case 'config-back':
      if (!getProfile().onboardingDone) return;
      view = 'app';
      render();
      break;
    case 'base-color':
      readConfigForm();
      draftConfig.baseColor = button.dataset.value;
      $$('[data-action="base-color"]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      $('#baseColorLabel').textContent = draftConfig.baseColor;
      updateSceneFromDraft();
      break;
    case 'taste':
      readConfigForm();
      draftConfig.taste = button.dataset.value;
      $$('[data-action="taste"]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      $('#customTasteWrap').style.display = draftConfig.taste === 'Altro' ? 'flex' : 'none';
      updateSceneFromDraft();
      break;
    case 'save-config': saveConfiguration(); break;
    case 'configure': openConfigurator(); break;
    case 'quick-log': addQuickLog(); break;
    case 'replace-pod': replacePod(); break;
    case 'month-prev':
      visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
      selectedDay = dayKey(visibleMonth);
      render();
      break;
    case 'month-next':
      visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
      selectedDay = dayKey(visibleMonth);
      render();
      break;
    case 'select-day':
      selectedDay = button.dataset.day;
      render();
      break;
    case 'rate-pod': {
      const pod = getData().podHistory.find((item) => item.id === button.dataset.id);
      if (pod) {
        pod.rating = Number(button.dataset.rating);
        saveDatabase();
        render();
        showToast('Voto salvato.');
      }
      break;
    }
    case 'export': exportUserData(); break;
    case 'logout': logout(); break;
    case 'delete-account': deleteAccount(); break;
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'customTaste') {
    readConfigForm();
  }
});
document.addEventListener('change', (event) => {
  if (['deviceType','nicotine','dailyGoal','podPrice','customTaste'].includes(event.target.id)) {
    readConfigForm();
    updateSceneFromDraft();
  }
});
document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'authForm') return;
  event.preventDefault();
  const form = event.target;
  const errorBox = $('#authError');
  const submit = $('#authSubmit');
  errorBox.textContent = '';
  submit.disabled = true;
  submit.textContent = 'Un momento…';
  const identifier = $('#authIdentifier').value.trim();
  const password = $('#authPassword').value;
  try {
    if (authMode === 'register') {
      const username = $('#authUsername').value.trim();
      if (username.length < 2) throw new Error('Lo username deve contenere almeno 2 caratteri.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) throw new Error('Inserisci un indirizzo email valido.');
      if (password.length < 8) throw new Error('La password deve contenere almeno 8 caratteri.');
      await registerAccount({ username, email: identifier, password });
      draftConfig = { ...defaultProfile() };
      view = 'config';
    } else {
      if (!identifier || !password) throw new Error('Inserisci email/username e password.');
      await loginAccount({ identifier, password });
      draftConfig = { ...defaultProfile(), ...getProfile() };
    }
    render();
  } catch (error) {
    errorBox.textContent = error.message || 'Non è stato possibile completare l’operazione.';
    submit.disabled = false;
    submit.innerHTML = `${authMode === 'register' ? 'Crea il mio profilo' : 'Accedi'} ${uiIcon('arrow-right', 17)}`;
  }
});

$('#headerSettings').addEventListener('click', openConfigurator);
$('#installButton').addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('#installButton').hidden = true;
});
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  $('#installButton').hidden = false;
});
window.addEventListener('appinstalled', () => {
  $('#installButton').hidden = true;
  showToast('App installata.');
});

/* Il service worker gestisce la shell locale; Three.js viene caricato solo quando serve il configuratore. */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch((error) => console.warn('Service worker non registrato:', error)));
}

syncCurrentUser();
render();
setInterval(updateCooldownClock, 1000);
