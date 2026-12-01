// Keycube typewriter – behaviour (typing, drawing, recording)

// ---------- Elements ----------
const input    = document.getElementById('input');
const speed    = document.getElementById('speed');
const recordCb = document.getElementById('record');
const statusEl = document.getElementById('status');
const canvas   = document.getElementById('output');
const ctx      = canvas.getContext('2d');

// ---------- Canvas layout (fixed size = video resolution) ----------
let W = canvas.width, H = canvas.height;
const PAD = 96;
let FONT_SIZE = 80;   // changed by the "Text size" slider

// Switch between 1920x1080 and 1080x1920
document.getElementById('size').addEventListener('change', e => {
  stopRecording(true);
  [W, H] = e.target.value.split('x').map(Number);
  canvas.width = W;
  canvas.height = H;
});
let LINE_H = FONT_SIZE * 1.2;
let FONT = `900 ${FONT_SIZE}px "Inter Tight", system-ui, sans-serif`;   // heavy, tight, modern

let typed = '';          // text shown so far
let fullText = '';       // the complete text being typed (used to place words on their final line)
let lastTypeTime = 0;    // keeps cursor solid while typing
let timer = null;
let runId = 0;           // cancels an old run when a new one starts

// Keep the text size slider and number box in sync
const sizeSlider = document.getElementById('textsize');
const sizeNumber = document.getElementById('textsizeNum');
sizeSlider.addEventListener('input', () => { sizeNumber.value = sizeSlider.value; });
sizeNumber.addEventListener('input', () => { sizeSlider.value = sizeNumber.value; });

// The Green/Blue screen menu is a shortcut: it sets the background color picker
document.getElementById('bg').addEventListener('change', e => {
  document.getElementById('bgColor').value = e.target.value.toLowerCase();
});

// ---------- Drawing ----------
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Split text into lines that fit the canvas width (wraps on words, breaks very long words)
function wrap(text, maxW) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {          // keep the trailing space on each word
      if (ctx.measureText((line + word).trimEnd()).width <= maxW) { line += word; continue; }
      if (line) { lines.push(line); line = ''; }
      for (const ch of Array.from(word)) {                 // word longer than a full line
        if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ''; }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Lay out the FULL text, then keep only the letters typed so far.
// This way a long word starts directly on the line where it will end up.
function layout(full, count, maxW) {
  const chars = Array.from(full);
  const shown = [];
  let pos = 0;
  for (const line of wrap(full, maxW)) {
    const len = Array.from(line).length;
    const take = Math.min(count, len);
    shown.push(Array.from(line).slice(0, take).join(''));
    count -= take;
    pos += len;
    if (count <= 0) break;
    if (chars[pos] === '\n') { pos++; count--; }   // the line break itself counts as a typed character
  }
  return shown;
}

// "keycube" cursor: a small 3D cube with 6 little keys on its front face.
// (left, bottom) = bottom-left corner of the front face.
function drawKeycube(left, bottom) {
  const s = FONT_SIZE * 0.6;      // size of the front face
  const d = s * 0.3;              // depth of the cube (top and side faces)
  const top = bottom - s;

  // Front face
  ctx.fillRect(left, top, s, s);

  // Top and right faces, then darkened a little for a 3D shading effect
  // (kept fully opaque so the green screen removal doesn't eat them)
  ctx.beginPath();
  ctx.moveTo(left, top); ctx.lineTo(left + d, top - d); ctx.lineTo(left + s + d, top - d); ctx.lineTo(left + s, top);
  ctx.moveTo(left + s, top); ctx.lineTo(left + s + d, top - d); ctx.lineTo(left + s + d, bottom - d); ctx.lineTo(left + s, bottom);
  ctx.fill();
  const textColor = ctx.fillStyle;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fill();

  // 6 little keys (3 columns x 2 rows), drawn in the background color
  ctx.fillStyle = document.getElementById('bgColor').value;
  const gap = s * 0.1;
  const key = (s - 4 * gap) / 3;
  const startY = top + (s - 2 * key - gap) / 2;   // center the 2 rows vertically
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillRect(left + gap + col * (key + gap), startY + row * (key + gap), key, key);
    }
  }
  ctx.fillStyle = textColor;
}

// The font chosen in the "Font" menu, as a canvas font string, e.g. '900 80px "Inter Tight"'
function currentFont(size) {
  const option = document.getElementById('font').selectedOptions[0];
  return `${option.dataset.weight} ${size}px "${option.value}", system-ui, sans-serif`;
}

// Fonts only download when first used, so load the chosen one right away
document.getElementById('font').addEventListener('change', () => {
  document.fonts.load(currentFont(40)).catch(() => {});
});

function draw() {
  // Read the text size slider
  FONT_SIZE = Number(document.getElementById('textsizeNum').value) || 80;   // the number box (kept in sync with the slider)
  LINE_H = FONT_SIZE * 1.2;
  FONT = currentFont(FONT_SIZE);

  ctx.fillStyle = document.getElementById('bgColor').value;   // background color (picker)
  ctx.fillRect(0, 0, W, H);

  ctx.font = FONT;
  ctx.letterSpacing = '-1px';   // tight letters like the reference
  ctx.textBaseline = 'top';
  ctx.fillStyle = document.getElementById('color').value;   // text and cursor color (picker)

  // Only show the last lines that fit (text scrolls up when it gets long)
  const maxLines = Math.floor((H - 2 * PAD) / LINE_H);
  const lines = layout(fullText, Array.from(typed).length, W - 2 * PAD).slice(-maxLines);
  const offset = (LINE_H - FONT_SIZE) / 2;
  lines.forEach((line, i) => ctx.fillText(line, PAD, PAD + i * LINE_H + offset));

  // Blinking cursor after the last character
  const now = performance.now();
  const solid = now - lastTypeTime < 500;
  if (solid || Math.floor(now / 500) % 2 === 0) {
    const last = lines[lines.length - 1] || '';
    const x = PAD + ctx.measureText(last).width;
    const y = PAD + (lines.length - 1) * LINE_H + offset;
    const style = document.getElementById('cursor').value;   // chosen in the "Cursor" menu
    if (style === 'bar')        ctx.fillRect(x + 8, y, FONT_SIZE * 0.12, FONT_SIZE);                        // |
    if (style === 'underscore') ctx.fillRect(x + 6, y + FONT_SIZE * 0.9, FONT_SIZE * 0.55, FONT_SIZE * 0.1); // _
    if (style === 'block')      ctx.fillRect(x + 6, y + FONT_SIZE * 0.2, FONT_SIZE * 0.55, FONT_SIZE * 0.7); // ■
    if (style === 'keycube')    drawKeycube(x + 10, y + FONT_SIZE * 0.9);                                 // little 3D cube
    // 'none' draws nothing
  }
}

// Redraw every frame (also keeps the video stream fed with frames)
(function loop() { draw(); requestAnimationFrame(loop); })();

// ---------- Recording ----------
let recorder = null;
let chunks = [];
let discard = false;

function pickMimeType() {
  const options = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return options.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
}

function startRecording() {
  const mimeType = pickMimeType();
  if (!window.MediaRecorder || !canvas.captureStream) {
    statusEl.textContent = 'Recording is not supported in this browser.';
    return false;
  }
  chunks = [];
  discard = false;
  recorder = new MediaRecorder(canvas.captureStream(30), mimeType ? { mimeType } : undefined);
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    statusEl.classList.remove('rec');
    if (discard) { statusEl.textContent = ''; return; }
    const type = recorder.mimeType || mimeType || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const url = URL.createObjectURL(new Blob(chunks, { type }));
    document.getElementById('preview').src = url;
    const link = document.getElementById('download');
    link.href = url;
    link.download = `typewriter.${ext}`;
    link.textContent = `Download video (.${ext})`;
    document.getElementById('result').style.display = 'block';
    statusEl.textContent = 'Recording ready.';
  };
  recorder.start();
  statusEl.textContent = 'Recording…';
  statusEl.classList.add('rec');
  return true;
}

function stopRecording(throwAway) {
  if (recorder && recorder.state !== 'inactive') {
    discard = throwAway;
    recorder.stop();
  }
}

// ---------- Typing ----------
// Time between two letters, in milliseconds, read from the number box
function delay() {
  return Number(speedNum.value) || 150;
}

// Keep the speed slider and number box in sync.
// Slider right = fast (small delay), so: delay = 210 - slider value
const speedNum = document.getElementById('speedNum');
speed.addEventListener('input', () => { speedNum.value = 210 - speed.value; });
speedNum.addEventListener('input', () => { speed.value = 210 - speedNum.value; });

// Read a number box in seconds ("before" or "after") and return milliseconds
function seconds(id) {
  return (Number(document.getElementById(id).value) || 0) * 1000;
}

async function typeOut() {
  clearTimeout(timer);
  stopRecording(true);                 // drop any unfinished recording
  const id = ++runId;

  // Make sure the typewriter font is ready before drawing/recording
  try { await document.fonts.load(FONT); } catch (e) {}
  if (id !== runId) return;

  fullText = input.value;
  const chars = Array.from(fullText);   // handles emoji correctly
  typed = '';
  const recording = recordCb.checked && chars.length > 0 && startRecording();

  let i = 0;
  function next() {
    if (id !== runId) return;
    if (i >= chars.length) {
      // Let the cursor blink for a moment at the end, then stop
      // Keep recording for the "After" time (seconds) once the text is finished
      if (recording) timer = setTimeout(() => stopRecording(false), seconds('after'));
      return;
    }
    const ch = chars[i++];
    typed += ch;
    lastTypeTime = performance.now();
    const extra = /[.,!?;:\n]/.test(ch) ? delay() * 3 : 0;   // pause after punctuation
    timer = setTimeout(next, delay() + extra + Math.random() * 30);
  }

  // Wait the "Before" time before the first letter when recording (empty box at the start of the video)
  timer = setTimeout(next, recording ? seconds('before') : 0);
}

document.getElementById('go').addEventListener('click', typeOut);
document.getElementById('clear').addEventListener('click', () => {
  runId++;
  clearTimeout(timer);
  stopRecording(true);
  statusEl.textContent = '';
  input.value = '';
  typed = '';
  fullText = '';
  input.focus();
});
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); typeOut(); }
});
