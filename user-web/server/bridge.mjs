import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_ROOT = path.resolve(__dirname, '..', 'uploads');
const DEBUG_ROOT = path.join(UPLOADS_ROOT, 'debug');
const DEBUG_BIN_DIR = path.join(DEBUG_ROOT, '.bin');
const AR_MP4_SWIFT_PATH = path.join(__dirname, 'arMp4Writer.swift');
const AR_MP4_BIN_PATH = path.join(DEBUG_BIN_DIR, 'ar_mp4_writer');
fs.mkdirSync(DEBUG_BIN_DIR, { recursive: true });

const PORT = Number(process.env.BRIDGE_PORT || 8787);
const MAX_UPLOAD_BYTES = 160 * 1024 * 1024;
const POLL_STALE_TIMEOUT_MS = 12000;
const DEBUG_FRAME_STALE_MS = 4500;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const VIRTUAL_IFACE_PREFIX = /^(utun|tun|tap|vmnet|vboxnet|docker|veth|bridge|lo|awdl|llw)/i;
const PHYSICAL_IFACE_PREFIX = /^(en|wlan|eth|wl)/i;
const VIDEO_MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
};

class PayloadTooLargeError extends Error {
  constructor(maxBytes) {
    super(`Payload exceeds ${maxBytes} bytes`);
  }
}

class BadRequestError extends Error {}

function generatePairingToken() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

const state = {
  pairingToken: generatePairingToken(),
  paired: false,
  deviceId: '',
  batteryPct: 0,
  deviceLabel: '',
  lastPollMs: 0,
  uploadInFlight: false,
  activeTaskId: null,
  reworkSubmissionId: null,
  pendingPairTaskId: null,
  pendingReworkSubmissionId: null,
  recording: null,
  catalog: [],
  boostedTaskIds: new Set(),
  submissions: [],
  submissionsInitialized: false,
  lastServerUrl: '',
  debugEnabled: false,
  debugRecording: false,
  debugFrame: null,
  debugSeq: 0,
  debugUpdatedMs: 0,
};

let activeDebugRecorder = null;
const renderDemo = promisify(execFile);

function ensureArMp4WriterBinary() {
  const srcStat = fs.statSync(AR_MP4_SWIFT_PATH);
  const binExists = fs.existsSync(AR_MP4_BIN_PATH);
  if (!binExists || fs.statSync(AR_MP4_BIN_PATH).mtimeMs < srcStat.mtimeMs) {
    execFileSync(
      '/usr/bin/swiftc',
      ['-O', '-target', 'arm64-apple-macosx14.0', AR_MP4_SWIFT_PATH, '-o', AR_MP4_BIN_PATH],
      { stdio: 'inherit' }
    );
  }
}

function listDebugClips() {
  const entries = fs.readdirSync(DEBUG_ROOT, { withFileTypes: true });
  const clips = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.mp4')) continue;
    if (activeDebugRecorder && activeDebugRecorder.filename === entry.name) continue;
    const fullPath = path.join(DEBUG_ROOT, entry.name);
    const stat = fs.statSync(fullPath);
    if (stat.size <= 0) continue;
    clips.push({
      filename: entry.name,
      url: `/uploads/debug/${entry.name}`,
      bytes: stat.size,
      createdAtMs: Math.round(stat.mtimeMs),
    });
  }
  clips.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return clips.slice(0, 20);
}

function activeDebugSeq() {
  return state.debugFrame && Date.now() - state.debugUpdatedMs <= DEBUG_FRAME_STALE_MS
    ? state.debugSeq
    : 0;
}

// A demo is a single continuous camera file plus a time-stamped HUD. Mirror
// JPEGs are for the live monitor only and can never become the saved movie.
const demoKeyFile = path.join(DEBUG_ROOT, '.link-key');
if (!fs.existsSync(demoKeyFile)) {
  fs.writeFileSync(demoKeyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
}
const demoKey = fs.readFileSync(demoKeyFile, 'utf8').trim();
const demoSessions = new Map();
let demoError = '';

function verifyDemoLink(res, proof, message) {
  const supplied = Buffer.from(typeof proof === 'string' ? proof : '', 'base64');
  const expected = crypto.createHmac('sha256', demoKey).update(message).digest();
  if (supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected)) return true;
  sendJson(res, 403, { error: 'Link Rokid Bounty Dev to this computer before recording' });
  return false;
}

function armDemo() {
  const id = crypto.randomBytes(16).toString('hex');
  const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19);
  const name = `ar_debug_${stamp}_${id.slice(0, 8)}`;
  activeDebugRecorder = {
    id, filename: name + '.mp4', folder: path.join(DEBUG_ROOT, '.sources', name),
    requestedMs: Date.now(), frameCount: 0, startedMs: 0, lastSeen: 0, receiving: false, hudReady: false,
  };
  demoError = '';
  state.debugRecording = true;
  demoSessions.set(id, activeDebugRecorder);
}

function stopDemo() {
  const rec = activeDebugRecorder;
  if (!rec) return;
  activeDebugRecorder = null;
  state.debugRecording = false;
  if (!rec.lastSeen) demoSessions.delete(rec.id);
}

function publishDemo() {
  broadcastSse({ type: 'debug_state', debug: getDebugSnapshot() });
}

function activeDebugClipSummary() {
  const rec = activeDebugRecorder;
  if (!rec?.frameCount) return null;
  return {
    filename: rec.filename,
    frameCount: rec.frameCount,
    elapsedSec: Math.round((rec.lastSeen - rec.startedMs) / 1000),
  };
}

function getDebugSnapshot() {
  return {
    enabled: state.debugEnabled,
    recording: state.debugRecording,
    seq: activeDebugSeq(),
    activeClip: activeDebugClipSummary(),
    saving: demoSessions.size > (activeDebugRecorder ? 1 : 0),
    error: demoError,
    clips: listDebugClips(),
  };
}

async function renderRecording(rec) {
  const destination = path.join(DEBUG_ROOT, rec.filename);
  const partial = destination + '.partial';
  try {
    ensureArMp4WriterBinary();
    const { stdout } = await renderDemo(AR_MP4_BIN_PATH, [rec.folder, partial]);
    fs.chmodSync(partial, 0o600);
    fs.renameSync(partial, destination);
    console.log('[demo]', rec.filename, stdout.trim());
  } catch (err) {
    fs.rmSync(partial, { force: true });
    demoError = 'Export failed. Camera and HUD files are saved on this Mac.';
    console.error('[demo] Export failed', rec.folder, err);
  } finally {
    demoSessions.delete(rec.id);
    publishDemo();
  }
}

async function receiveDemoFile(req, res, name) {
  const rec = demoSessions.get(req.headers['x-demo-id']);
  const size = Number(req.headers['content-length']);
  const start = Number(req.headers['x-start-ms']);
  if (!verifyDemoLink(res, req.headers['x-demo-proof'],
    `file|${req.headers['x-demo-id']}|${start}|${name}|${size}`)) return;
  const hud = name === 'hud.bin';
  if (!rec || rec.receiving || rec.hudReady === hud || rec.rendering) {
    sendJson(res, 409, { error: 'No matching demo transfer' });
    return;
  }
  if (!Number.isSafeInteger(size) || size < 1 || size > (hud ? 256 : 8192) * 1024 * 1024 ||
      !Number.isSafeInteger(start) || start <= 0 || (!hud && start !== rec.start)) {
    sendJson(res, 400, { error: 'Invalid demo media size or clock' });
    return;
  }
  req.setTimeout(60_000, () => req.destroy());
  rec.receiving = true;
  rec.lastSeen = Date.now();
  if (activeDebugRecorder === rec) {
    stopDemo();
    state.debugEnabled = false;
    state.debugFrame = null;
  }
  publishDemo();
  try {
    fs.mkdirSync(rec.folder, { recursive: true, mode: 0o700 });
    const dest = path.join(rec.folder, name);
    await pipeline(req, fs.createWriteStream(dest + '.part', { flags: 'wx', mode: 0o600 }));
    if (fs.statSync(dest + '.part').size !== size) throw new BadRequestError('Truncated demo file');
    fs.renameSync(dest + '.part', dest);
    if (hud) {
      rec.start = start;
      fs.writeFileSync(path.join(rec.folder, 'startMs'), String(start), { mode: 0o600 });
      rec.hudReady = true;
    } else {
      rec.rendering = true;
      void renderRecording(rec);
    }
    sendJson(res, 200, { ok: true });
  } catch (error) {
    demoSessions.delete(rec.id);
    demoError = 'Demo transfer failed. Check the local files on the glasses.';
    publishDemo();
    throw error;
  } finally {
    rec.receiving = false;
    rec.lastSeen = Date.now();
  }
}

function readDebugLayers(buffer, headers) {
  const size = Number(headers['x-camera-bytes']);
  if (!Number.isSafeInteger(size) || size < 64 || size + 24 > buffer.length ||
      buffer.readUInt16BE(0) !== 0xffd8 || buffer.readUInt32BE(size) !== 0x89504e47 ||
      buffer.readUInt32BE(size + 16) !== 900 || buffer.readUInt32BE(size + 20) !== 1200) {
    throw new BadRequestError('Expected camera JPEG and 900x1200 HUD PNG');
  }
  return { jpeg: buffer.subarray(0, size), hud: buffer.subarray(size) };
}

// A single image response keeps the live camera and HUD from different ticks from mixing.
function livePreview({ jpeg, hud }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">
    <filter id="green" color-interpolation-filters="sRGB">
      <feColorMatrix values="0 0 0 0 .251  0 0 0 0 1  0 0 0 0 .369  0 1 0 0 0"/>
      <feDropShadow dx="0" dy="0" stdDeviation="2" flood-opacity=".95"/>
    </filter>
    <image width="1080" height="1440" href="data:image/jpeg;base64,${jpeg.toString('base64')}"/>
    <rect x="90" y="120" width="900" height="1200" fill="black" opacity=".32"/>
    <image x="90" y="120" width="900" height="1200" filter="url(#green)" href="data:image/png;base64,${hud.toString('base64')}"/>
  </svg>`;
}

const sseClients = new Map();

function isPrivateLanIpv4(addr) {
  if (addr.startsWith('192.168.') || addr.startsWith('10.')) return true;
  const m = /^172\.(\d+)\./.exec(addr);
  if (!m) return false;
  const second = Number(m[1]);
  return second >= 16 && second <= 31;
}

function detectLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [name, entries] of Object.entries(nets)) {
    if (!entries || VIRTUAL_IFACE_PREFIX.test(name)) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({
          name,
          address: net.address,
          isPhysical: PHYSICAL_IFACE_PREFIX.test(name),
          isPrivate: isPrivateLanIpv4(net.address),
        });
      }
    }
  }
  const preferred =
    candidates.find((c) => c.isPhysical && c.address.startsWith('192.168.')) ||
    candidates.find((c) => c.isPhysical && c.isPrivate) ||
    candidates.find((c) => c.isPrivate) ||
    candidates.find((c) => c.isPhysical) ||
    candidates[0];
  return preferred ? preferred.address : null;
}

function currentServerUrl() {
  const lanIp = detectLanIp();
  return lanIp ? `http://${lanIp}:${PORT}` : '';
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, statusCode, payload) {
  if (res.headersSent) return;
  setCors(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function writeEvent(res, local, event) {
  if (!local && event.type.startsWith('debug_')) return;
  if (!local && event.type === 'sync') {
    event = { ...event, debug: { enabled: false, recording: false, seq: 0, activeClip: null, saving: false, error: '', clips: [] } };
  }
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function broadcastSse(event) {
  for (const [res, local] of sseClients) {
    writeEvent(res, local, event);
  }
}

function findTask(taskId) {
  return state.catalog.find((t) => t.id === taskId) || null;
}

function isValidToken(token) {
  return typeof token === 'string' && token.trim().length > 0 && token === state.pairingToken;
}

function stripServerOnlyTaskFields(task) {
  const { stationLabel: _stationLabel, ...bountyTask } = task;
  return bountyTask;
}

const SCENE_ENV_PHRASE = {
  home: 'a kitchen environment',
  dining: 'a counter environment',
  retail: 'a retail environment',
  factory: 'a workbench environment',
  warehouse: 'a warehouse environment',
  wetlab: 'a lab bench environment',
};

function isAcronymToken(word) {
  return word === word.toUpperCase() && /^(?:[A-Z]{2,}|[A-Z]\d+)$/.test(word);
}

function chooseIndefiniteArticle(firstWord) {
  if (isAcronymToken(firstWord)) {
    return /^[AEFHILMNORSX]/.test(firstWord) ? 'An' : 'A';
  }
  if (/^(?:uni|use|user|one)/i.test(firstWord)) {
    return 'A';
  }
  return /^[aeiou]/i.test(firstWord) ? 'An' : 'A';
}

function formatChecklistProp(rawProp) {
  const tokens = String(rawProp).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('Empty requiredProps entry in task definition');
  }
  const normalized = tokens.map((tok) => (isAcronymToken(tok) ? tok : tok.toLowerCase()));
  const lastLower = normalized[normalized.length - 1].toLowerCase();
  const isPlural =
    lastLower.length > 2 &&
    lastLower.endsWith('s') &&
    !lastLower.endsWith('ss') &&
    !lastLower.endsWith('us') &&
    !lastLower.endsWith('is');

  if (isPlural) {
    const first = normalized[0];
    const head = isAcronymToken(first) ? first : first.charAt(0).toUpperCase() + first.slice(1);
    return [head, ...normalized.slice(1)].join(' ');
  }

  const article = chooseIndefiniteArticle(normalized[0]);
  return `${article} ${normalized.join(' ')}`;
}

function clearPairedSessionState() {
  state.pairingToken = generatePairingToken();
  state.paired = false;
  state.deviceId = '';
  state.batteryPct = 0;
  state.deviceLabel = '';
  state.lastPollMs = 0;
  state.activeTaskId = null;
  state.reworkSubmissionId = null;
  state.recording = null;
}

function resetPairedStateAndRotateToken() {
  clearPairedSessionState();
  state.pendingPairTaskId = null;
  state.pendingReworkSubmissionId = null;
  broadcastSse({
    type: 'unpaired',
    pairingToken: state.pairingToken,
  });
}

function snapshotForWeb() {
  const serverUrl = currentServerUrl();
  state.lastServerUrl = serverUrl;
  return {
    serverUrl,
    pairingToken: state.pairingToken,
    paired: state.paired,
    deviceLabel: state.deviceLabel,
    activeTaskId: state.activeTaskId,
    reworkSubmissionId: state.reworkSubmissionId,
    recording: state.recording,
    debug: getDebugSnapshot(),
    catalog: state.catalog.map(stripServerOnlyTaskFields),
    boostedTaskIds: Array.from(state.boostedTaskIds),
    submissions: state.submissions,
  };
}

function snapshotForGlasses() {
  const activeTask = state.activeTaskId ? findTask(state.activeTaskId) : null;
  return {
    paired: state.paired,
    activeTask: activeTask ? toHudTask(activeTask) : null,
  };
}

function toHudTask(task) {
  const environmentPhrase = SCENE_ENV_PHRASE[task.sceneId];
  if (!environmentPhrase) {
    throw new Error(`Unknown sceneId "${task.sceneId}" on task "${task.id}"`);
  }
  return {
    id: task.id,
    title: task.title,
    environmentPhrase,
    checklistItems: task.requiredProps.map(formatChecklistProp),
    steps: task.hudSteps.map((raw) => raw.replace(/^\d+\s+/, '').trim()),
  };
}

function readBodyBuffer(req, maxBytes = 2 * 1024 * 1024) {
  const declaredLen = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    req.resume();
    return Promise.reject(new PayloadTooLargeError(maxBytes));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let overflowed = false;
    req.on('data', (chunk) => {
      if (overflowed) return;
      total += chunk.length;
      if (total > maxBytes) {
        overflowed = true;
        chunks.length = 0;
        reject(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!overflowed) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!overflowed) reject(err);
    });
  });
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf-8'));
  } catch {
    throw new BadRequestError('Invalid JSON payload');
  }
}

function parseMultipart(bodyBuf, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!match) throw new BadRequestError('Missing multipart boundary');
  const boundary = match[1] || match[2].trim();
  const delim = Buffer.from(`--${boundary}`);
  const crlf2 = Buffer.from('\r\n\r\n');

  const fields = {};
  const files = {};

  let pos = bodyBuf.indexOf(delim);
  while (pos !== -1) {
    const partStart = pos + delim.length;
    if (bodyBuf.subarray(partStart, partStart + 2).equals(Buffer.from('--'))) {
      break;
    }
    const headerStart =
      bodyBuf[partStart] === 0x0d && bodyBuf[partStart + 1] === 0x0a
        ? partStart + 2
        : partStart;
    const nextPos = bodyBuf.indexOf(delim, headerStart);
    if (nextPos === -1) break;

    const headerEnd = bodyBuf.indexOf(crlf2, headerStart);
    if (headerEnd !== -1 && headerEnd < nextPos) {
      const rawHeaders = bodyBuf.subarray(headerStart, headerEnd).toString('utf-8');
      let dataEnd = nextPos;
      if (bodyBuf[dataEnd - 2] === 0x0d && bodyBuf[dataEnd - 1] === 0x0a) {
        dataEnd -= 2;
      }
      const content = bodyBuf.subarray(headerEnd + 4, dataEnd);
      const nameMatch = /name="([^"]+)"/i.exec(rawHeaders);
      const fileMatch = /filename="([^"]*)"/i.exec(rawHeaders);
      if (nameMatch) {
        const fieldName = nameMatch[1];
        if (fileMatch) {
          files[fieldName] = { filename: fileMatch[1], data: content };
        } else {
          fields[fieldName] = content.toString('utf-8');
        }
      }
    }
    pos = nextPos;
  }

  return { fields, files };
}

function analyzeImuJsonl(imuText) {
  const lines = imuText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let validSamples = 0;
  let gyroSqSum = 0;
  let gyroCount = 0;
  let gravNormSum = 0;
  let gravCount = 0;

  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new BadRequestError('Malformed JSONL line in IMU telemetry stream');
    }
    if (!row || typeof row !== 'object' || !Array.isArray(row.v)) {
      throw new BadRequestError('Invalid IMU sample schema');
    }
    validSamples += 1;
    const v = row.v;
    if (row.kind === 'gyro' && v.length >= 3) {
      gyroSqSum += v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      gyroCount += 1;
    } else if (row.kind === 'grav' && v.length >= 3) {
      gravNormSum += Math.hypot(v[0], v[1], v[2]);
      gravCount += 1;
    }
  }

  return {
    totalSamples: validSamples,
    gyroCount,
    gravCount,
    gyroRms: gyroCount > 0 ? Math.sqrt(gyroSqSum / gyroCount) : null,
    gravMean: gravCount > 0 ? gravNormSum / gravCount : null,
  };
}

function resolveVideoExtension(filename, requireImu) {
  if (requireImu) return '.mp4';
  const ext = path.extname(filename || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(VIDEO_MIME_BY_EXT, ext)) {
    throw new BadRequestError(
      `Unsupported video container "${ext || 'unknown'}" — use .mp4, .webm, .mov, or .m4v`
    );
  }
  return ext;
}

// This local demo has a single contributor. The qualifying task earns the new rate.
const TIERS = [
  { name: 'Bronze', required: 0, bonus: 0 },
  { name: 'Silver', required: 2, bonus: 5 },
  { name: 'Gold', required: 4, bonus: 10 },
  { name: 'Platinum', required: 8, bonus: 15 },
  { name: 'Diamond', required: 16, bonus: 20 },
];

function settleTask(basePrice, completed) {
  const tierIndex = TIERS.findLastIndex((tier) => completed >= tier.required);
  const baseCents = Math.round(basePrice * 100);
  const bonusCents = Math.round(baseCents * TIERS[tierIndex].bonus / 100);
  return {
    payout: (baseCents + bonusCents) / 100,
    receipt: { baseCents, bonusCents, completed, tierIndex, tiers: TIERS },
  };
}

function evaluateCapture({ task, durationMs, videoBytes, requireImu, imuStats }) {
  const durationSec = durationMs / 1000;
  const passLabels = task.evalSpec.passChecks;

  if (videoBytes < 16 * 1024 || durationSec < 2.8) {
    const stepChecks = passLabels.map((label, idx) => ({
      label,
      passed: idx === 0 && durationSec >= 1.2,
    }));
    return {
      passed: false,
      score: Math.max(38, Math.round(40 + durationSec * 8)),
      stepChecks,
      note: `Clip too brief (${durationSec.toFixed(1)}s) — complete all 3 steps smoothly before stopping.`,
    };
  }

  const mb = (videoBytes / (1024 * 1024)).toFixed(1);
  if (!requireImu) {
    return {
      passed: true,
      score: 94,
      stepChecks: passLabels.map((label) => ({ label, passed: true })),
      note: `Uploaded video clip (${durationSec.toFixed(1)}s · ${mb} MB)`,
    };
  }

  if (imuStats.totalSamples === 0 || imuStats.gyroRms === null) {
    return {
      passed: false,
      score: 45,
      stepChecks: passLabels.map((label) => ({ label, passed: false })),
      note: 'Hardware IMU telemetry missing or incomplete — please re-record on Rokid Glasses.',
    };
  }

  if (imuStats.gyroCount > 10 && imuStats.gyroRms > 3.4) {
    const stepChecks = passLabels.map((label, idx) => ({
      label,
      passed: idx !== 1,
    }));
    return {
      passed: false,
      score: 62,
      stepChecks,
      note: `High head-motion blur (${imuStats.gyroRms.toFixed(2)} rad/s IMU gyro RMS) — keep your gaze steady on the workspace.`,
    };
  }

  const steadinessBonus = Math.max(0, Math.min(6, Math.round((1.6 - imuStats.gyroRms) * 4)));
  const score = Math.min(99, 92 + steadinessBonus);
  const gravSuffix =
    imuStats.gravMean !== null ? ` (g=${imuStats.gravMean.toFixed(2)} m/s²)` : '';
  return {
    passed: true,
    score,
    stepChecks: passLabels.map((label) => ({ label, passed: true })),
    note: `Rokid Glasses 1080p POV (${durationSec.toFixed(1)}s · ${mb} MB) · ${imuStats.gyroCount} sync 100Hz IMU frames${gravSuffix}`,
  };
}

async function handleClipUpload(req, res, { requireImu }) {
  // Both upload buttons settle the same active claim. Keep it stable until the verdict.
  if (state.uploadInFlight) {
    sendJson(res, 409, { error: 'This task is already being checked' });
    return;
  }
  state.uploadInFlight = true;
  try {
    const rawBuf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
    const { fields, files } = parseMultipart(rawBuf, req.headers['content-type']);
    if (requireImu) {
      if (!isValidToken(fields.pairingToken)) {
        sendJson(res, 403, { error: 'Invalid or expired pairing token' });
        return;
      }
      if (!state.paired) {
        sendJson(res, 409, { error: 'Rokid Glasses is not paired' });
        return;
      }
      state.lastPollMs = Date.now();
    }

    const taskId = (fields.taskId || '').trim();
    if (!taskId) {
      sendJson(res, 400, { error: 'Missing taskId field in upload' });
      return;
    }
    const task = findTask(taskId);
    if (!task) {
      sendJson(res, 404, { error: `Task catalog not initialized or unknown taskId: ${taskId}` });
      return;
    }
    if (requireImu && state.activeTaskId !== task.id) {
      sendJson(res, 409, { error: 'This task has no active claim' });
      return;
    }
    const replacedReworkId = state.activeTaskId === task.id ? state.reworkSubmissionId : null;
    if (task.slotsLeft <= 0 && !replacedReworkId) {
      sendJson(res, 409, { error: `Task "${task.title}" has no remaining bounty slots` });
      return;
    }

    const durationMs = Number(fields.durationMs);
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      sendJson(res, 400, { error: 'Valid non-negative durationMs is required' });
      return;
    }

    const videoPart = files.video;
    const imuPart = files.imu;
    if (!videoPart || videoPart.data.length === 0) {
      sendJson(res, 400, { error: 'Missing recorded video payload' });
      return;
    }
    if (requireImu && (!imuPart || imuPart.data.length === 0)) {
      sendJson(res, 400, { error: 'Missing required 100Hz hardware IMU stream' });
      return;
    }

    const videoExt = resolveVideoExtension(videoPart.filename, requireImu);
    const imuText = requireImu ? imuPart.data.toString('utf-8') : '';
    const imuStats = requireImu
      ? analyzeImuJsonl(imuText)
      : { totalSamples: 0, gyroCount: 0, gravCount: 0, gyroRms: null, gravMean: null };

    const capturedAtMs = Date.now();
    const submissionId = `rkd-${capturedAtMs.toString(36)}`;
    const dir = path.join(UPLOADS_ROOT, submissionId);
    fs.mkdirSync(dir, { recursive: true });

    const videoFilename = `video${videoExt}`;
    fs.writeFileSync(path.join(dir, videoFilename), videoPart.data);
    if (requireImu) {
      fs.writeFileSync(path.join(dir, 'imu.jsonl'), imuText, 'utf-8');
    }

    const replacedSub = replacedReworkId
      ? state.submissions.find((s) => s.id === replacedReworkId) ?? null
      : null;
    const lockedPayout =
      replacedSub && typeof replacedSub.lockedPayout === 'number'
        ? replacedSub.lockedPayout
        : task.payout;
    if (state.recording?.taskId === task.id) {
      state.recording = null;
    }

    const videoUrl = `/uploads/${submissionId}/${videoFilename}`;
    const videoDurationS = Math.max(1, Math.round(durationMs / 1000));
    const placeholderSubmission = {
      id: submissionId,
      taskId: task.id,
      sceneId: task.sceneId,
      stationLabel: task.stationLabel,
      title: task.title,
      submittedAt: requireImu ? 'Just now · Rokid Glasses' : 'Just now · File Upload',
      lockedPayout,
      payout: 0,
      dataStatus: 'CHECKING',
      score: null,
      stepChecks: [],
      note: 'Checking hands & counter framing…',
      thumbnail: task.thumbnail,
      lerobotStatus: 'HELD',
      isLiveCapture: true,
      capturedAtMs,
      videoUrl,
      videoDurationS,
    };

    broadcastSse({
      type: 'upload_stage',
      stage: 'framing',
      hasImuStream: requireImu,
      submissionId,
      replacedReworkId,
      placeholderSubmission,
    });

    const evaluation = evaluateCapture({
      task,
      durationMs,
      videoBytes: videoPart.data.length,
      requireImu,
      imuStats,
    });

    await new Promise((r) => setTimeout(r, 420));
    broadcastSse({
      type: 'upload_stage',
      stage: 'steps',
      hasImuStream: requireImu,
      submissionId,
    });

    await new Promise((r) => setTimeout(r, 480));
    const settlement = evaluation.passed
      ? settleTask(lockedPayout, state.submissions.filter((s) => s.dataStatus === 'READY').length + 1)
      : { payout: 0 };
    const verdict = { ...evaluation, ...settlement };
    const finalSubmission = {
      ...placeholderSubmission,
      payout: verdict.payout,
      dataStatus: verdict.passed ? 'READY' : 'NEEDS_REWORK',
      score: verdict.score,
      stepChecks: verdict.stepChecks,
      note: verdict.note,
      lerobotStatus: verdict.passed ? 'EXPORTED' : 'HELD',
    };

    fs.writeFileSync(
      path.join(dir, 'meta.json'),
      JSON.stringify({ submission: finalSubmission, verdict, imuStats, durationMs }, null, 2)
    );

    if (verdict.passed) {
      task.slotsLeft = Math.max(0, task.slotsLeft - 1);
    }
    if (state.activeTaskId === task.id) {
      if (verdict.passed) clearPairedSessionState();
      else state.reworkSubmissionId = submissionId;
    }
    state.submissions = [
      finalSubmission,
      ...state.submissions.filter((s) => s.id !== replacedReworkId && s.id !== submissionId),
    ];

    broadcastSse({
      type: 'upload_complete',
      submissionId,
      replacedReworkId,
      paired: state.paired,
      deviceLabel: state.deviceLabel,
      pairingToken: state.pairingToken,
      activeTaskId: state.activeTaskId,
      reworkSubmissionId: state.reworkSubmissionId,
      catalog: state.catalog.map(stripServerOnlyTaskFields),
      submissions: state.submissions,
      verdict: {
        passed: verdict.passed,
        score: verdict.score,
        payout: verdict.payout,
      },
    });

    sendJson(res, 200, { ok: true, verdict });
  } finally {
    state.uploadInFlight = false;
  }
}

function serveUploadFile(req, res, pathname) {
  const rel = pathname.replace(/^\/uploads\//, '');
  if (rel.split('/').some((seg) => seg.startsWith('.'))) {
    sendJson(res, 404, { error: 'File not found' });
    return;
  }
  const safePath = path.resolve(UPLOADS_ROOT, rel);
  if (!safePath.startsWith(UPLOADS_ROOT + path.sep) || !fs.existsSync(safePath)) {
    sendJson(res, 404, { error: 'File not found' });
    return;
  }

  const stat = fs.statSync(safePath);
  if (!stat.isFile()) {
    sendJson(res, 404, { error: 'File not found' });
    return;
  }

  const ext = path.extname(safePath).toLowerCase();
  const isVideo = Object.prototype.hasOwnProperty.call(VIDEO_MIME_BY_EXT, ext);
  const contentType = isVideo
    ? VIDEO_MIME_BY_EXT[ext]
    : ext === '.jsonl'
      ? 'application/x-ndjson; charset=utf-8'
      : 'application/json; charset=utf-8';

  setCors(res);
  res.setHeader('Accept-Ranges', 'bytes');

  const range = req.headers.range;
  if (range && isVideo) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': end - start + 1,
      'Content-Type': contentType,
    });
    const stream = fs.createReadStream(safePath, { start, end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': contentType,
  });
  const stream = fs.createReadStream(safePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// Continuous originals may exceed the standard five-minute request window over Wi-Fi.
const server = http.createServer({ requestTimeout: 30 * 60_000 }, async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const { pathname } = urlObj;
    const local = LOOPBACK.has(req.socket.remoteAddress) &&
      (!req.headers['x-forwarded-for'] || LOOPBACK.has(req.headers['x-forwarded-for'])) &&
      (!req.headers.origin || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.origin));
    if (!local && (pathname === '/api/glasses/debug.svg' || pathname.toLowerCase().startsWith('/uploads/debug/') ||
        (pathname === '/api/debug/state' && req.method === 'POST'))) {
      sendJson(res, 403, { error: 'Use the local Mac to control or view the demo' });
      return;
    }

    if (req.method === 'OPTIONS') {
      setCors(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
      serveUploadFile(req, res, pathname);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/glasses/debug.svg') {
      if (!state.debugFrame || Date.now() - state.debugUpdatedMs > DEBUG_FRAME_STALE_MS) {
        sendJson(res, 404, { error: 'No active AR debug frame' });
        return;
      }
      setCors(res);
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'no-store',
      });
      res.end(livePreview(state.debugFrame));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/debug_frame') {
      if (!verifyDemoLink(res, req.headers['x-demo-proof'],
        `preview|${req.headers['x-camera-bytes']}|${req.headers['content-length']}`)) return;
      const buffer = await readBodyBuffer(req, 2 * 1024 * 1024);
      if (!state.debugEnabled) {
        sendJson(res, 200, { ok: true, seq: 0, debugEnabled: false });
        return;
      }
      const nowMs = Date.now();
      const frame = readDebugLayers(buffer, req.headers);
      state.debugFrame = frame;
      state.debugSeq += 1;
      state.debugUpdatedMs = nowMs;
      broadcastSse({
        type: 'debug_frame',
        seq: state.debugSeq,
        activeClip: activeDebugClipSummary(),
      });
      sendJson(res, 200, {
        ok: true,
        seq: state.debugSeq,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/debug/state') {
      sendJson(res, 200, local ? getDebugSnapshot() : { enabled: state.debugEnabled });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/demo_state') {
      const { id = '', frames = 0, nonce, proof: requestProof } = await readJsonBody(req);
      if (!verifyDemoLink(res, requestProof, `control|${nonce}|${id}|${frames}`)) return;
      const rec = activeDebugRecorder;
      if (rec && id === rec.id && Number.isSafeInteger(frames) && frames >= 0) {
        if (frames > rec.frameCount || !rec.lastSeen) rec.lastSeen = Date.now();
        if (frames && !rec.startedMs) rec.startedMs = rec.lastSeen;
        if (Date.now() - rec.lastSeen > 5000) {
          stopDemo();
          state.debugEnabled = false;
          demoError = 'Camera stopped delivering frames. Check the glasses.';
          publishDemo();
        }
        rec.frameCount = frames;
        broadcastSse({ type: 'debug_frame', seq: activeDebugSeq(), activeClip: activeDebugClipSummary() });
      }
      const host = local ? `http://127.0.0.1:${PORT}` : currentServerUrl();
      const enabled = state.debugEnabled;
      const session = activeDebugRecorder?.id ?? '';
      const proof = crypto.createHmac('sha256', demoKey)
        .update(`${nonce}|${host}|${enabled}|${session}`).digest('base64');
      sendJson(res, 200, { enabled, id: session, proof });
      return;
    }

    if (req.method === 'POST' && (pathname === '/api/glasses/demo/camera.mp4' ||
        pathname === '/api/glasses/demo/hud.bin')) {
      await receiveDemoFile(req, res, path.basename(pathname));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/debug/state') {
      const body = await readJsonBody(req);
      if (typeof body.enabled === 'boolean') state.debugEnabled = body.enabled;
      if (!state.debugEnabled) {
        state.debugFrame = null;
        state.debugUpdatedMs = 0;
      }
      const record = state.debugEnabled && (body.recording ?? state.debugRecording);
      if (!record || body.splitNow) stopDemo();
      if (record && !state.debugRecording) armDemo();
      publishDemo();
      sendJson(res, 200, getDebugSnapshot());
      return;
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      setCors(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      writeEvent(res, local, { type: 'sync', ...snapshotForWeb() });
      sseClients.set(res, local);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/tasks/init') {
      const body = await readJsonBody(req);
      let updated = false;
      if (state.catalog.length === 0 && Array.isArray(body.tasks) && body.tasks.length > 0) {
        state.catalog = body.tasks;
        updated = true;
      }
      if (!state.submissionsInitialized && Array.isArray(body.submissions)) {
        state.submissions = body.submissions;
        state.submissionsInitialized = true;
        updated = true;
      }
      if (updated) {
        broadcastSse({
          type: 'sync',
          ...snapshotForWeb(),
        });
      }
      sendJson(res, 200, {
        catalog: state.catalog.map(stripServerOnlyTaskFields),
        boostedTaskIds: Array.from(state.boostedTaskIds),
        submissions: state.submissions,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/workspace/reset') {
      if (state.uploadInFlight) {
        sendJson(res, 409, { error: 'Wait for the upload to finish before resetting' });
        return;
      }
      const body = await readJsonBody(req);
      if (!Array.isArray(body.tasks) || body.tasks.length === 0 || !Array.isArray(body.submissions)) {
        sendJson(res, 400, { error: 'Non-empty tasks array and submissions array are required' });
        return;
      }
      clearPairedSessionState();
      state.pendingPairTaskId = null;
      state.pendingReworkSubmissionId = null;
      state.recording = null;
      state.boostedTaskIds.clear();
      state.catalog = body.tasks;
      state.submissions = body.submissions;
      state.submissionsInitialized = true;
      state.pairingToken = generatePairingToken();
      broadcastSse({
        type: 'sync',
        ...snapshotForWeb(),
      });
      sendJson(res, 200, { ok: true, pairingToken: state.pairingToken });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/tasks/boost') {
      const body = await readJsonBody(req);
      const task = findTask(body.taskId);
      if (!task) {
        sendJson(res, 404, { error: `Unknown taskId: ${body.taskId}` });
        return;
      }
      const wasBoosted = state.boostedTaskIds.has(task.id);
      if (wasBoosted) {
        state.boostedTaskIds.delete(task.id);
        task.payout = Number((task.payout - 1).toFixed(2));
      } else {
        state.boostedTaskIds.add(task.id);
        task.payout = Number((task.payout + 1).toFixed(2));
      }
      const catalog = state.catalog.map(stripServerOnlyTaskFields);
      const boostedTaskIds = Array.from(state.boostedTaskIds);
      broadcastSse({
        type: 'catalog_updated',
        catalog,
        boostedTaskIds,
      });
      sendJson(res, 200, {
        boosted: !wasBoosted,
        payout: task.payout,
        catalog,
        boostedTaskIds,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/session/prepare_claim') {
      const body = await readJsonBody(req);
      const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
      const task = findTask(taskId);
      if (!task) {
        sendJson(res, 404, { error: `Unknown taskId: ${taskId}` });
        return;
      }
      const reworkSubmissionId =
        typeof body.reworkSubmissionId === 'string' && body.reworkSubmissionId.trim()
          ? body.reworkSubmissionId.trim()
          : null;
      if (reworkSubmissionId && !state.submissions.some((s) =>
        s.id === reworkSubmissionId && s.taskId === task.id && s.dataStatus === 'NEEDS_REWORK'
      )) {
        sendJson(res, 409, { error: 'This submission is no longer awaiting rework' });
        return;
      }
      if (task.slotsLeft <= 0 && !reworkSubmissionId) {
        sendJson(res, 409, { error: `Task "${task.title}" has no remaining bounty slots` });
        return;
      }
      if (state.recording !== null || state.uploadInFlight) {
        sendJson(res, 409, {
          error: 'Finish or cancel the active recording on Rokid Glasses before claiming another task',
        });
        return;
      }

      clearPairedSessionState();
      state.pendingPairTaskId = task.id;
      state.pendingReworkSubmissionId = reworkSubmissionId;

      broadcastSse({
        type: 'unpaired',
        pairingToken: state.pairingToken,
      });

      const serverUrl = currentServerUrl();
      state.lastServerUrl = serverUrl;
      sendJson(res, 200, {
        serverUrl,
        pairingToken: state.pairingToken,
        taskId: task.id,
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/session/cancel_claim') {
      state.pendingPairTaskId = null;
      state.pendingReworkSubmissionId = null;
      if (!state.paired) {
        state.pairingToken = generatePairingToken();
        broadcastSse({
          type: 'unpaired',
          pairingToken: state.pairingToken,
        });
      }
      sendJson(res, 200, { ok: true, pairingToken: state.pairingToken });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/pair') {
      const body = await readJsonBody(req);
      if (!isValidToken(body.pairingToken)) {
        sendJson(res, 403, { error: 'Invalid or expired claim QR code' });
        return;
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      const batteryPct = Number(body.batteryPct);
      if (!deviceId || !Number.isFinite(batteryPct) || batteryPct < 0 || batteryPct > 100) {
        sendJson(res, 400, { error: 'Valid deviceId and batteryPct (0-100) are required' });
        return;
      }

      const pendingTask = state.pendingPairTaskId ? findTask(state.pendingPairTaskId) : null;
      if (!pendingTask) {
        sendJson(res, 409, {
          error: 'No pending task claim — open a task QR code on the web dashboard first',
        });
        return;
      }
      if (pendingTask.slotsLeft <= 0 && state.pendingReworkSubmissionId === null) {
        sendJson(res, 409, { error: `Task "${pendingTask.title}" has no remaining bounty slots` });
        return;
      }

      state.paired = true;
      state.deviceId = deviceId;
      state.batteryPct = Math.round(batteryPct);
      state.deviceLabel = `${state.deviceId} · ${state.batteryPct}%`;
      state.lastPollMs = Date.now();
      state.recording = null;
      state.activeTaskId = pendingTask.id;
      state.reworkSubmissionId = state.pendingReworkSubmissionId;
      state.pendingPairTaskId = null;
      state.pendingReworkSubmissionId = null;

      broadcastSse({
        type: 'paired',
        deviceLabel: state.deviceLabel,
        activeTaskId: state.activeTaskId,
        reworkSubmissionId: state.reworkSubmissionId,
      });
      broadcastSse({
        type: 'recording_state',
        recording: null,
      });

      sendJson(res, 200, snapshotForGlasses());
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/unpair') {
      const body = await readJsonBody(req);
      if (state.uploadInFlight) {
        sendJson(res, 409, { error: 'Wait for the upload to finish before unpairing' });
        return;
      }
      if (!isValidToken(body.pairingToken)) {
        sendJson(res, 403, { error: 'Invalid or expired pairing token' });
        return;
      }
      resetPairedStateAndRotateToken();
      sendJson(res, 200, { ok: true, pairingToken: state.pairingToken });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/glasses/poll') {
      const token = urlObj.searchParams.get('token') || '';
      if (!isValidToken(token)) {
        sendJson(res, 403, { error: 'Invalid or expired pairing token' });
        return;
      }
      const bat = Number(urlObj.searchParams.get('battery'));
      const dev = (urlObj.searchParams.get('device') || '').trim();
      const recParam = urlObj.searchParams.get('rec');
      if (state.paired) {
        state.lastPollMs = Date.now();
        let changed = false;
        if (dev && dev !== state.deviceId) {
          state.deviceId = dev;
          changed = true;
        }
        if (Number.isFinite(bat) && bat >= 0 && bat <= 100 && Math.round(bat) !== state.batteryPct) {
          state.batteryPct = Math.round(bat);
          changed = true;
        }
        if (changed) {
          state.deviceLabel = `${state.deviceId} · ${state.batteryPct}%`;
          broadcastSse({
            type: 'device_telemetry',
            deviceLabel: state.deviceLabel,
          });
        }
        if (recParam === '0' && state.recording !== null) {
          state.recording = null;
          broadcastSse({
            type: 'recording_state',
            recording: null,
          });
        }
      }
      sendJson(res, 200, snapshotForGlasses());
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/recording_state') {
      const body = await readJsonBody(req);
      if (!isValidToken(body.pairingToken)) {
        sendJson(res, 403, { error: 'Invalid or expired pairing token' });
        return;
      }
      if (!state.paired) {
        sendJson(res, 409, { error: 'Rokid Glasses is not paired' });
        return;
      }
      if (typeof body.recording !== 'boolean') {
        sendJson(res, 400, { error: 'Boolean recording flag is required' });
        return;
      }
      state.lastPollMs = Date.now();
      if (body.recording) {
        const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
        const elapsedSec = Number(body.elapsedSec);
        if (!taskId || !Number.isFinite(elapsedSec) || elapsedSec < 0) {
          sendJson(res, 400, { error: 'Valid taskId and non-negative elapsedSec are required' });
          return;
        }
        state.recording = { taskId, elapsedSec: Math.round(elapsedSec) };
      } else {
        state.recording = null;
      }
      broadcastSse({
        type: 'recording_state',
        recording: state.recording,
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/glasses/upload') {
      await handleClipUpload(req, res, { requireImu: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/web/upload') {
      await handleClipUpload(req, res, { requireImu: false });
      return;
    }

    sendJson(res, 404, { error: `Not found: ${req.method} ${pathname}` });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, { error: err.message });
      return;
    }
    if (err instanceof BadRequestError) {
      sendJson(res, 400, { error: err.message });
      return;
    }
    console.error('[bridge error]', err);
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

setInterval(() => {
  if (
    state.paired &&
    !state.uploadInFlight &&
    state.lastPollMs > 0 &&
    Date.now() - state.lastPollMs > POLL_STALE_TIMEOUT_MS
  ) {
    resetPairedStateAndRotateToken();
  }
  if (
    state.debugFrame !== null &&
    Date.now() - state.debugUpdatedMs > DEBUG_FRAME_STALE_MS
  ) {
    state.debugFrame = null;
    state.debugUpdatedMs = 0;
    broadcastSse({
      type: 'debug_frame',
      seq: 0,
      activeClip: activeDebugClipSummary(),
    });
  }
  if (activeDebugRecorder && !activeDebugRecorder.lastSeen &&
      Date.now() - activeDebugRecorder.requestedMs > 90000) {
    stopDemo();
    state.debugEnabled = false;
    state.debugFrame = null;
    demoError = 'No response from glasses. Open the Dev app and start again.';
    publishDemo();
  }
  for (const rec of demoSessions.values()) {
    if (!rec.lastSeen || rec.rendering || rec.receiving || Date.now() - rec.lastSeen < 60000) continue;
    if (activeDebugRecorder === rec) {
      stopDemo();
      state.debugEnabled = false;
    }
    demoSessions.delete(rec.id);
    demoError = 'No demo transfer received. Check the glasses for local files.';
    publishDemo();
  }
  const nextUrl = currentServerUrl();
  if (nextUrl !== state.lastServerUrl) {
    state.lastServerUrl = nextUrl;
    broadcastSse({
      type: 'server_url',
      serverUrl: nextUrl,
    });
  }
}, 2500).unref();

setInterval(() => {
  for (const res of sseClients.keys()) {
    res.write(': keepalive\n\n');
  }
}, 15000).unref();

const udpDiscovery = dgram.createSocket({ type: 'udp4', reuseAddr: true });
udpDiscovery.on('message', (msg, rinfo) => {
  const text = msg.toString('utf-8').trim();
  if (text !== 'ROKID_BOUNTY_DISCOVER') return;
  const url = currentServerUrl();
  if (!url) return;
  const reply = Buffer.from(url, 'utf-8');
  udpDiscovery.send(reply, rinfo.port, rinfo.address);
});
udpDiscovery.on('error', (err) => {
  console.error('[bridge udp error]', err);
});
udpDiscovery.bind(PORT, '0.0.0.0');

function gracefulShutdown() {
  state.debugEnabled = false;
  stopDemo();
  server.close();
  server.closeIdleConnections();
  udpDiscovery.close();
  for (const res of sseClients.keys()) res.end();
  process.exitCode = 0;
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

server.listen(PORT, '0.0.0.0', () => {
  const url = currentServerUrl();
  state.lastServerUrl = url;
  console.log(`[rokid-bridge] listening on http://0.0.0.0:${PORT} + udp:${PORT} (LAN QR target: ${url || 'NO_LAN_IP'})`);
});
