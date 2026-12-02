// Spot the Human: GBDA 414 Group 1, A3
// 1 SPOT: visitor and AI judge the same photos (COCO-SSD).
// 2 BECOME: visitor tries to make the AI stop seeing them and fills a photo wall (COCO-SSD + ml5 bodyPose).
// 3 CONTRIBUTE: with consent, each photo on the wall becomes a future question.
// The A2 version is kept in /a2/.

// ---------- Tunable settings ----------
// Game
const PHOTOS_PER_ROUND = 10;
const HUMANS_PER_ROUND = 5; // the rest are no-human photos
const VISITOR_PER_ROUND = 2; // newest visitor photos per round (at most)
const AI_WRONG_SLOTS = 4; // photos the AI got wrong before, per round (at most, if others are available)
const CLEAR_MS = 5000; // blurred -> clear
const AI_DELAY = 1500; // AI "thinking" time
const AI_HUMAN = 0.5; // person score at or above this -> AI says HUMAN
const RIGHT_POINTS = 100;
const WRONG_POINTS = -50;
const SPEED_BONUS = 100; // for an instant answer, falling to 0 at CLEAR_MS
const REVEAL_MS = 8000; // next photo by itself after this
const IDLE_MS = 30000; // no input -> start screen
const BECOME_MS = 60000; // time limit in front of the webcam
const WALL_MAX = 6; // photos per visitor
const COOLDOWN_MS = 2000; // pause between captures
const FLASH_MS = 350; // white flash after a capture
const WALL_MS = 5000; // how long the finished wall is shown
const NOT_YET_MS = 1500; // how long the "Not yet" hint stays after SPACE while not green
const BG_PHOTO_MS = 10000; // start screen: time per background photo
const BG_PHOTO_ALPHA = 0.14; // start screen: background photo opacity
const PHOTO_MAX = 1400; // photos are scaled down to this many pixels in memory

// SPOT reveal colours (BECOME keeps its own red / amber / green)
const SPOT_COLORS = {
  human: [47, 227, 140], // #2fe38c
  nohuman: [59, 155, 255], // #3b9bff
};

// Webcam detection (same as A2)
const HIGH = 0.7; // score at or above this -> DETECTED (red)
const LOW = 0.3; // score below this -> UNDETECTED (green)
const MARGIN = 0.05; // hysteresis: score must move back this far to leave a state
const SMOOTHING = 0.5; // 0..1, higher = faster score changes
const KP_MIN = 0.3; // keypoint confidence that counts as "seen"
const POSE_EVERY = 2; // run bodyPose once every N COCO detections
const DETECT_GAP = 30; // ms pause between detections so drawing stays smooth
const SHOW_SKELETON = true; // draw the bodyPose skeleton over the video
const THINKS_MIN = 0.15; // lowest score listed under "AI thinks you are"

const DEFINITION = [
  "HUMAN = a real human body, or part of one, in the photo, even if covered or hidden.",
  "Not human: reflections, shadows, screens, statues, skeletons, mannequins.",
];

const PARTS = [
  {
    label: "Face",
    names: ["nose", "left_eye", "right_eye", "left_ear", "right_ear"],
  },
  { label: "Hands", names: ["left_wrist", "right_wrist"] },
  {
    label: "Body",
    names: ["left_shoulder", "right_shoulder", "left_hip", "right_hip"],
  },
  {
    label: "Legs",
    names: ["left_knee", "right_knee", "left_ankle", "right_ankle"],
  },
];

const STATES = {
  LOADING: { label: "LOADING MODELS", accent: [150, 150, 160] },
  DETECTED: { label: "HUMAN DETECTED", accent: [255, 59, 59] }, // #ff3b3b
  UNSURE: { label: "UNSURE", accent: [255, 176, 32] }, // #ffb020
  UNDETECTED: { label: "UNDETECTED", accent: [47, 227, 140] }, // #2fe38c
};

// Same rule, shorter, for the start screen
const DEFINITION_SHORT = [
  "Human = a real body, or part of one, even hidden.",
  "Not reflections, shadows, screens, statues, skeletons, mannequins.",
];

// ---------- Visual style ----------
const BG = [11, 11, 13]; // #0b0b0d
const HEAD = '"Space Grotesk", sans-serif';
const MONO = '"JetBrains Mono", monospace';
const FADE_MS = 100; // colour fade time constant (~300 ms to settle)
const SCAN_MS = 5000; // time for the scan line to cross the video

const SKELETON = [
  ["left_shoulder", "right_shoulder"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"],
  ["left_hip", "right_hip"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
];

// ---------- State ----------
let video, cocoModel, bodyPose;
let people = []; // COCO "person" boxes {x, y, w, h, score} in video pixels
let thinks = []; // everything COCO sees in the webcam {name, score}, best first
let keypoints = []; // MoveNet keypoints {x, y, confidence, name} in video pixels
let topScore = 0; // smoothed best person score
let state = "LOADING";
let tick = 0;
let accent = STATES.LOADING.accent.slice(); // current (fading) state colour
let shownScore = 0; // eased score for the confidence bar
let view; // where the video or photo sits on screen: {x, y, w, h, s}

let stage = "START"; // START, SPOT, RESULT, BECOME, WALL, CONSENT, LABEL, SAVING, MESSAGE, TEST
let stageStart = 0;
let lastInput = 0;
let loadError = "";
let message = { big: "", small: "", ms: 0 };
let toast = { text: "", until: 0 };
let pending = { key: "", until: 0 }; // D, R and X wait for a second press

let library = []; // photos from images/manifest.json
let visitorPhotos = []; // photos from IndexedDB, newest first
let backdrop = { now: null, before: null, since: 0, next: 0 }; // start screen photo
let game = null; // current SPOT round
let seenOnce = false; // BECOME: the AI has seen the visitor at least once
let notYetUntil = 0;
let lastCapture = -Infinity;
let wall = []; // captured canvases, in memory only; null once reviewed
let reviewAt = 0; // CONTRIBUTE: index of the photo being reviewed
let savedCount = 0;
let failedCount = 0;

// ---------- Browser storage ----------
let totals = readStore("spot-totals", { humans: 0, ai: 0 });
let stats = readStore("spot-stats", {}); // photo id -> {shown, visitorCorrect, aiCorrect}
let aiCache = readStore("spot-ai", {}); // photo id -> COCO-SSD person score

function readStore(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem(name)) || fallback;
  } catch (err) {
    return fallback;
  }
}

function writeStore(name, value) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch (err) {
    console.warn(err);
  }
}

// Visitor photos live in IndexedDB: {id, blob, answer, created}
let dbPromise = null;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("spot-the-human", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("photos", {
        keyPath: "id",
        autoIncrement: true,
      });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Runs one request and resolves once the transaction is really finished
async function dbRun(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const req = fn(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

async function loadVisitorPhotos() {
  const rows = await dbRun("readonly", (s) => s.getAll());
  visitorPhotos = rows
    .map((r) => ({ ...r, dbId: r.id, id: "visitor:" + r.id }))
    .sort((a, b) => b.dbId - a.dbId);
}

async function loadLibrary() {
  const res = await fetch("images/manifest.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("images/manifest.json not found");
  library = (await res.json()).map((p) => ({ ...p, id: p.file }));
}

// ---------- Setup ----------
function setup() {
  createCanvas(windowWidth, windowHeight);
  video = createCapture({ video: { width: 640, height: 480 }, audio: false });
  video.hide();
  // Match the element size to the real camera size so both models use the same pixel space
  video.elt.addEventListener("loadedmetadata", () => {
    video.size(video.elt.videoWidth, video.elt.videoHeight);
  });

  // Canvas text doesn't trigger web font downloads on its own
  for (const f of [
    `300 20px ${HEAD}`,
    `500 20px ${HEAD}`,
    `300 20px ${MONO}`,
    `400 20px ${MONO}`,
    `500 20px ${MONO}`,
  ]) {
    document.fonts.load(f);
  }

  window.addEventListener("keydown", onKey);
  // Ask the browser not to clear the visitor photos when disk space is low
  navigator.storage?.persist?.().catch(() => {});

  // WebGL is the steadiest backend for COCO-SSD (on WebGPU its box filtering blocks the page)
  tf.setBackend("webgl")
    .then(() =>
      Promise.all([
        cocoSsd.load(),
        new Promise((resolve) => {
          bodyPose = ml5.bodyPose(
            "MoveNet",
            { modelType: "SINGLEPOSE_LIGHTNING" },
            resolve,
          );
        }),
        loadLibrary().catch((err) => {
          console.warn(err);
          loadError = "PHOTO LIBRARY NOT FOUND (images/manifest.json)";
        }),
        loadVisitorPhotos().catch((err) => console.warn(err)),
      ]),
    )
    .then(([m]) => {
      cocoModel = m;
      state = "UNDETECTED";
      detectLoop();
    })
    .catch((err) => {
      console.warn(err);
      loadError = "AI MODELS FAILED TO LOAD. CHECK THE INTERNET, THEN RELOAD.";
    });
}

// ---------- Webcam detection (runs only during BECOME) ----------
// One loop runs both models in turn so they never compete for the GPU
async function detectLoop() {
  if (stage === "BECOME" && video.elt.readyState >= 2) {
    try {
      const preds = await cocoModel.detect(video.elt, 20, 0.05);
      people = preds
        .filter((p) => p.class === "person")
        .map((p) => ({
          x: p.bbox[0],
          y: p.bbox[1],
          w: p.bbox[2],
          h: p.bbox[3],
          score: p.score,
        }));
      const bestOf = {};
      for (const p of preds)
        bestOf[p.class] = max(bestOf[p.class] || 0, p.score);
      thinks = Object.entries(bestOf)
        .map(([name, score]) => ({ name, score }))
        .filter((t) => t.score >= THINKS_MIN)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      const best = people.reduce((m, p) => max(m, p.score), 0);
      topScore = lerp(topScore, best, SMOOTHING);
      state = nextState(state, topScore);

      if (tick++ % POSE_EVERY === 0) {
        const poses = await bodyPose.detect(video);
        keypoints = poses.length ? poses[0].keypoints : [];
      }
    } catch (err) {
      console.warn(err);
    }
  }
  setTimeout(detectLoop, DETECT_GAP);
}

// Thresholds with hysteresis: entering a state uses HIGH/LOW, leaving it needs an extra MARGIN
function nextState(current, s) {
  if (current === "DETECTED" && s >= HIGH - MARGIN) return "DETECTED";
  if (current === "UNDETECTED" && s < LOW + MARGIN) return "UNDETECTED";
  if (s >= HIGH) return "DETECTED";
  if (s < LOW) return "UNDETECTED";
  return "UNSURE";
}

// ---------- Photos and AI answers ----------
// Loads a photo into a scaled-down canvas
async function loadPhoto(p) {
  if (p.canvas) return;
  const img = new Image();
  const url = p.blob
    ? URL.createObjectURL(p.blob)
    : "images/" + encodeURIComponent(p.file);
  img.src = url;
  try {
    await img.decode();
    const s = min(1, PHOTO_MAX / max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = round(img.naturalWidth * s);
    c.height = round(img.naturalHeight * s);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    p.canvas = c;
  } finally {
    if (p.blob) URL.revokeObjectURL(url);
  }
}

// COCO-SSD person score for a photo, cached so each photo is only judged once
async function judgePhoto(p, fresh = false) {
  if (!fresh && aiCache[p.id] !== undefined) return aiCache[p.id];
  await loadPhoto(p);
  const preds = await cocoModel.detect(p.canvas, 20, 0.05);
  const score = preds
    .filter((d) => d.class === "person")
    .reduce((m, d) => max(m, d.score), 0);
  aiCache[p.id] = score;
  writeStore("spot-ai", aiCache);
  return score;
}

function aiAnswer(score) {
  return score >= AI_HUMAN ? "human" : "nohuman";
}

function says(answer) {
  return answer === "human" ? "HUMAN" : "NO HUMAN";
}

function statOf(p) {
  stats[p.id] ??= { shown: 0, visitorCorrect: 0, aiCorrect: null };
  return stats[p.id];
}

// Newest visitor photos, then photos the AI got wrong, then the least shown ones
function pickRound() {
  const aiWrong = (p) => stats[p.id]?.aiCorrect === false;
  const chosen = visitorPhotos.slice(0, VISITOR_PER_ROUND);
  const need = {
    human: HUMANS_PER_ROUND,
    nohuman: PHOTOS_PER_ROUND - HUMANS_PER_ROUND,
  };
  for (const p of chosen) need[p.answer]--;
  let wrongLeft = AI_WRONG_SLOTS - chosen.filter(aiWrong).length;

  const pool = shuffle(library).sort(
    (a, b) => (stats[a.id]?.shown || 0) - (stats[b.id]?.shown || 0),
  );
  const take = (p) => {
    chosen.push(p);
    need[p.answer]--;
  };
  for (const p of pool)
    if (aiWrong(p) && wrongLeft > 0 && need[p.answer] > 0) {
      take(p);
      wrongLeft--;
    }
  for (const p of pool)
    if (!chosen.includes(p) && !aiWrong(p) && need[p.answer] > 0) take(p);
  // Not enough of one kind: fill up with the rest, keeping the balance if possible
  for (const p of pool)
    if (!chosen.includes(p) && need[p.answer] > 0) take(p);
  for (const p of pool)
    if (!chosen.includes(p) && chosen.length < PHOTOS_PER_ROUND) take(p);
  return shuffle(chosen);
}

// ---------- Stage changes ----------
function go(next) {
  stage = next;
  stageStart = millis();
}

// Back to the start screen; unreviewed photos are thrown away
function goStart() {
  for (const p of [...library, ...visitorPhotos]) p.canvas = null; // free memory
  game = null;
  wall = [];
  go("START");
}

function showMessage(big, small = "", ms = 4500) {
  message = { big, small, ms };
  go("MESSAGE");
}

function showToast(text, ms = 4000) {
  toast = { text, until: millis() + ms };
}

function startRound() {
  const photos = pickRound();
  if (!photos.length) return showToast("No photos in the library");
  game = { photos, index: -1, you: 0, ai: 0, results: [], q: null };
  go("SPOT");
  nextQuestion();
  preloadRound(game);
}

async function preloadRound(g) {
  for (const p of g.photos) {
    if (game !== g) return;
    try {
      await loadPhoto(p);
      await judgePhoto(p);
    } catch (err) {
      console.warn(err); // nextQuestion skips photos that can't load
    }
  }
}

async function nextQuestion() {
  const g = game;
  g.index++;
  if (g.index >= g.photos.length) return finishRound();
  const q = { photo: g.photos[g.index], phase: "load" };
  g.q = q;
  try {
    await loadPhoto(q.photo);
    q.score = await judgePhoto(q.photo);
  } catch (err) {
    console.warn("Skipped photo", q.photo.id, err);
    if (game === g && g.q === q) nextQuestion();
    return;
  }
  if (game !== g) return; // the visitor left meanwhile
  q.start = millis();
  q.phase = "ask";
}

function answerQuestion(answer) {
  const q = game.q;
  q.answer = answer;
  q.time = millis() - q.start;
  q.phase = "wait"; // until the AI has had its thinking time
}

function revealQuestion() {
  const g = game;
  const q = g.q;
  q.phase = "reveal";
  q.revealAt = millis();
  q.ai = aiAnswer(q.score);
  q.youRight = q.answer === q.photo.answer;
  q.aiRight = q.ai === q.photo.answer;
  q.points = q.youRight
    ? RIGHT_POINTS + round(SPEED_BONUS * max(0, 1 - q.time / CLEAR_MS))
    : WRONG_POINTS;
  g.you += q.points;
  g.ai += q.aiRight ? RIGHT_POINTS : WRONG_POINTS;
  g.results.push(q);

  const s = statOf(q.photo);
  s.shown++;
  if (q.youRight) s.visitorCorrect++;
  s.aiCorrect = q.aiRight;
  writeStore("spot-stats", stats);
}

function reaction(q) {
  if (q.youRight && q.aiRight) return "You both got it.";
  if (!q.youRight && !q.aiRight) return "You were both fooled.";
  if (!q.youRight) return "You were fooled, AI wasn't.";
  return q.photo.answer === "human"
    ? "AI missed the human!"
    : "AI saw a human that isn't there!";
}

// Only finished rounds count towards the running total
function finishRound() {
  if (!game.results.length) {
    goStart();
    return showToast("The photos could not be loaded");
  }
  totals.humans += game.you;
  totals.ai += game.ai;
  writeStore("spot-totals", totals);
  go("RESULT");
}

function startBecome() {
  people = [];
  thinks = [];
  keypoints = [];
  topScore = 0;
  state = "UNDETECTED";
  seenOnce = false;
  notYetUntil = 0;
  lastCapture = -Infinity;
  wall = [];
  go("BECOME");
}

// Copies the clean webcam frame, mirrored like the screen
function snapFrame() {
  const v = video.elt;
  const c = document.createElement("canvas");
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  const ctx = c.getContext("2d");
  ctx.translate(c.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(v, 0, 0);
  return c;
}

// Green right now, and seen before (so an empty zone doesn't count as fooling the AI)
function isFooled() {
  return seenOnce && state === "UNDETECTED";
}

// Adds the current webcam frame to the photo wall, only while green
function capturePhoto() {
  const now = millis();
  if (wall.length >= WALL_MAX || now - lastCapture < COOLDOWN_MS) return;
  if (!isFooled()) {
    notYetUntil = now + NOT_YET_MS;
    return;
  }
  wall.push(snapFrame());
  lastCapture = now;
}

function endBecome() {
  if (!wall.length) return showMessage("Thank you for playing!");
  lastInput = millis(); // posing without keys must not count as idle
  reviewAt = savedCount = failedCount = 0;
  go("WALL");
}

// Drops the reviewed photo from memory and moves on to the next one
function nextReview() {
  wall[reviewAt++] = null;
  if (reviewAt < wall.length) return go("CONSENT");
  const n = savedCount;
  showMessage(
    n
      ? `${n} photo${n > 1 ? "s" : ""} added to the archive.`
      : "No photos were added to the archive.",
    failedCount
      ? `Sorry, ${failedCount} could not be saved.`
      : "Thank you for playing!",
  );
}

async function saveContribution(answer) {
  const current = wall;
  go("SAVING");
  let ok = false;
  try {
    const blob = await new Promise((r) =>
      current[reviewAt].toBlob(r, "image/jpeg", 0.92),
    );
    await dbRun("readwrite", (s) =>
      s.add({ blob, answer, created: new Date().toISOString() }),
    );
    ok = true;
    await loadVisitorPhotos();
  } catch (err) {
    console.warn(err);
  }
  if (wall !== current) return; // timed out meanwhile
  if (ok) savedCount++;
  else failedCount++;
  nextReview();
}

// ---------- Keyboard ----------
function onKey(e) {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; // leaves Cmd+R etc. alone
  if (["Shift", "CapsLock", "Tab", "Fn"].includes(e.key)) return;
  const k = e.key.toLowerCase();
  if (k === " ") e.preventDefault();
  lastInput = millis();

  if (stage === "TEST") {
    if (k === "t" || k === "escape") closeTest();
    return;
  }
  if (millis() - stageStart < 600) return; // ignore key mashing right after a screen change

  if (stage === "START") {
    if (state === "LOADING") return;
    if ("tedrx".includes(k)) adminKey(k);
    else startRound();
  } else if (stage === "SPOT") {
    const q = game.q;
    if (q.phase === "ask" && k === "h") answerQuestion("human");
    else if (q.phase === "ask" && k === "n") answerQuestion("nohuman");
    else if (q.phase === "reveal" && k === " ") nextQuestion();
  } else if (stage === "RESULT") {
    startBecome();
  } else if (stage === "BECOME") {
    if (k === " ") capturePhoto();
    else if (k === "enter") endBecome();
  } else if (stage === "CONSENT") {
    if (k === "y") go("LABEL");
    else if (k === "n") nextReview();
  } else if (stage === "LABEL") {
    if (k === "h") saveContribution("human");
    else if (k === "n") saveContribution("nohuman");
  }
}

// ---------- Hidden admin keys (start screen only) ----------
function adminKey(k) {
  if (k === "t") return runTest();
  if (k === "e") return exportPhotos();
  // D, R and X destroy data, and visitors press "any key" here: ask for a second press
  if (pending.key !== k || millis() > pending.until) {
    const ms = k === "x" ? 3000 : 4000;
    pending = { key: k, until: millis() + ms };
    const ask = {
      d: "Delete the newest visitor photo? Press D again",
      r: "Reset all scores and stats? Press R again",
      x: "Delete ALL visitor photos? Press X again",
    };
    return showToast(ask[k], ms);
  }
  pending = { key: "", until: 0 };
  if (k === "d") deleteNewest();
  else if (k === "x") clearArchive();
  else {
    totals = { humans: 0, ai: 0 };
    stats = {};
    writeStore("spot-totals", totals);
    writeStore("spot-stats", stats);
    showToast("Scores and stats reset");
  }
}

async function deleteNewest() {
  const p = visitorPhotos[0];
  if (!p) return showToast("No visitor photos");
  try {
    await dbRun("readwrite", (s) => s.delete(p.dbId));
    visitorPhotos = visitorPhotos.filter((v) => v !== p);
    delete stats[p.id];
    delete aiCache[p.id];
    writeStore("spot-stats", stats);
    writeStore("spot-ai", aiCache);
    showToast("Newest visitor photo deleted");
  } catch (err) {
    console.warn(err);
    showToast("Delete failed");
  }
}

// Deletes every visitor photo with its stats and cached AI result; library photos stay
async function clearArchive() {
  try {
    await dbRun("readwrite", (s) => s.clear());
    visitorPhotos = [];
    for (const data of [stats, aiCache])
      for (const id of Object.keys(data))
        if (id.startsWith("visitor:")) delete data[id];
    writeStore("spot-stats", stats);
    writeStore("spot-ai", aiCache);
    showToast("Archive cleared");
  } catch (err) {
    console.warn(err);
    showToast("Archive could not be cleared");
  }
}

// Zip of all visitor photos (named like the library photos) plus labels.json
async function exportPhotos() {
  if (!visitorPhotos.length) return showToast("No visitor photos to export");
  try {
    const zip = new JSZip();
    const labels = [];
    for (const p of visitorPhotos) {
      const file = `visitor${nf(p.dbId, 3)}_${p.answer}.jpg`;
      zip.file(file, p.blob);
      labels.push({
        file,
        answer: p.answer,
        created: p.created,
        aiScore: aiCache[p.id] ?? null,
        ...(stats[p.id] || {}),
      });
    }
    zip.file("labels.json", JSON.stringify(labels, null, 2));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
    a.download = "spot-the-human-visitor-photos.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    showToast(`Exported ${labels.length} visitor photos`);
  } catch (err) {
    console.warn(err);
    showToast("Export failed");
  }
}

// Test mode: judge every library photo again and list the results
async function runTest() {
  go("TEST");
  const box = document.createElement("div");
  box.id = "test";
  box.innerHTML =
    "<h1>Test mode</h1><div class='sum'></div><div>T or Esc = close</div>" +
    "<table><tr><th>File</th><th>Correct</th><th>AI</th><th>Confidence</th><th>Result</th></tr></table>";
  document.body.append(box);
  let done = 0;
  let right = 0;
  let failed = 0;
  for (const p of library) {
    let cells;
    try {
      const score = await judgePhoto(p, true);
      if (!box.isConnected) break;
      const ok = aiAnswer(score) === p.answer;
      statOf(p).aiCorrect = ok;
      done++;
      if (ok) right++;
      cells = [
        says(p.answer),
        says(aiAnswer(score)),
        floor(score * 100) + "%", // rounded down so 49.9% never reads as 50%
        ok ? "AI CORRECT" : "AI FOOLED",
      ];
    } catch (err) {
      console.warn(p.file, err);
      failed++;
      cells = [says(p.answer), "-", "-", "COULD NOT LOAD"];
    }
    p.canvas = null; // free memory
    const row = box.querySelector("table").insertRow();
    for (const text of [p.file, ...cells]) row.insertCell().textContent = text;
    box.querySelector(".sum").textContent =
      `${done + failed} / ${library.length} photos. AI accuracy: ${right} / ${done}` +
      ` (${done ? round((right / done) * 100) : 0}%). AI fooled by ${done - right}.`;
  }
  writeStore("spot-stats", stats);
}

function closeTest() {
  document.getElementById("test")?.remove();
  goStart();
}

// ---------- Main loop ----------
function draw() {
  const u = min(width, (height * 16) / 9) / 100; // 1% of the largest 16:9 area that fits
  const now = millis();
  const k = 1 - exp(-deltaTime / FADE_MS);
  const target = targetAccent();
  accent = accent.map((c, i) => c + (target[i] - c) * k);
  shownScore += (topScore - shownScore) * k;

  updateStage(now);
  drawBackdrop();
  if (stage === "START") drawStart(u, now);
  else if (stage === "SPOT") drawSpot(u, now);
  else if (stage === "RESULT") drawResult(u);
  else if (stage === "BECOME") drawBecome(u, now);
  else if (stage === "WALL") drawWallReview(u);
  else if (stage === "CONSENT") drawConsent(u);
  else if (stage === "LABEL") drawLabel(u);
  else if (stage === "SAVING") heading("Saving...", 0.45, 5, u, { weight: 500 });
  else if (stage === "MESSAGE") drawMessage(u);
}

// Timers: idle return, reveal, webcam time limit
function updateStage(now) {
  if (stage === "MESSAGE") {
    if (now - stageStart > message.ms) goStart();
    return;
  }
  if (stage === "START" || stage === "TEST") return;

  // Once the AI has seen the visitor they get the full time, even if they hide without pressing keys
  if (stage === "BECOME" && seenOnce) lastInput = now;
  if (now - lastInput > IDLE_MS) return goStart();

  if (stage === "SPOT") {
    const q = game.q;
    if (q.phase === "wait" && now - q.start >= AI_DELAY) revealQuestion();
    else if (q.phase === "reveal" && now - q.revealAt > REVEAL_MS) nextQuestion();
  } else if (stage === "BECOME") {
    if (now - stageStart > BECOME_MS) return endBecome();
    if (state !== "UNDETECTED") seenOnce = true;
  } else if (stage === "WALL") {
    if (now - stageStart > WALL_MS) go("CONSENT");
  }
}

// BECOME: red / amber / green. SPOT reveal: green = human, blue = no human.
// Grey elsewhere. Always shown with a text label.
function targetAccent() {
  if (stage === "BECOME") return STATES[state].accent;
  if (stage === "SPOT" && game.q.phase === "reveal")
    return SPOT_COLORS[game.q.photo.answer];
  return STATES.LOADING.accent;
}

// ---------- Screens ----------
function heading(str, y, size, u, opts = {}) {
  const o = { font: HEAD, weight: 300, align: "center", ...opts };
  type(str, width / 2, y * height, {
    ...o,
    size: fitType(str, size * u, width * 0.92, o),
  });
}

function stageTag(str, u) {
  type(str, 3 * u, height * 0.05, {
    size: 1.8 * u,
    spacing: 0.2 * u,
    color: "rgba(255,255,255,0.75)",
  });
}

// Row of key caps with labels, centred on cx
function drawKeys(keys, cx, y, u, size = 2.2) {
  const capO = { size: size * u, weight: 500 };
  const labO = { size: size * u, weight: 400, spacing: 0.1 * u };
  const widths = keys.map(([cap, label]) => [
    typeWidth(cap, capO) + 2 * u,
    typeWidth(label, labO),
  ]);
  const gap = 4 * u;
  const total =
    widths.reduce((s, [a, b]) => s + a + 1.2 * u + b, 0) + gap * (keys.length - 1);
  let x = cx - total / 2;
  const h = size * 1.8 * u;
  keys.forEach(([cap, label], i) => {
    const [cw, lw] = widths[i];
    noFill();
    stroke(255, 220);
    strokeWeight(max(1.5, 0.18 * u));
    rect(x, y - h / 2, cw, h, 0.5 * u);
    type(cap, x + cw / 2, y, { ...capO, align: "center" });
    type(label, x + cw + 1.2 * u, y, labO);
    x += cw + 1.2 * u + lw + gap;
  });
}

function drawDefinition(y, u) {
  DEFINITION.forEach((str, i) =>
    heading(str, y + i * 0.055, 2.1, u, { color: "rgba(255,255,255,0.85)" }),
  );
}

// Largest rectangle with the given proportions, centred in a box (no cropping or stretching)
function fitBox(w, h, cx, cy, maxW, maxH) {
  const s = min(maxW / w, maxH / h);
  return { x: cx - (w * s) / 2, y: cy - (h * s) / 2, w: w * s, h: h * s, s };
}

// Draws a photo canvas in `view`; amount 1 = fully blurred, 0 = clear
function drawPhoto(c, amount) {
  const { x, y, w, h } = view;
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const px = amount * max(w, h) * 0.06;
  if (px < 0.5) {
    ctx.drawImage(c, x, y, w, h);
  } else if ("filter" in ctx) {
    ctx.filter = `blur(${px * pixelDensity()}px)`;
    ctx.drawImage(c, x, y, w, h);
  } else {
    // Browsers without canvas blur: shrink, then enlarge smoothly
    const t = document.createElement("canvas");
    t.width = max(2, round(w / px));
    t.height = max(2, round(h / px));
    t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
    ctx.drawImage(t, x, y, w, h);
  }
  ctx.restore();
}

function drawStart(u, now) {
  drawBackdropPhoto(now);
  view = { x: 0, y: 0, w: width, h: height, s: 1 };
  drawScanLine(u);
  stroke(255, 120);
  strokeWeight(max(1.5, 0.2 * u));
  drawBrackets(2 * u, 2 * u, width - 4 * u, height - 4 * u, 5 * u);

  heading("SPOT THE HUMAN", 0.2, 1.7, u, {
    font: MONO,
    weight: 400,
    spacing: 1.2 * u,
    color: "rgba(255,255,255,0.65)",
  });
  // The only big element
  heading("Can you spot a human faster than AI?", 0.33, 4.5, u, {
    weight: 500,
    glow: 1.5 * u,
  });
  heading(
    `${PHOTOS_PER_ROUND} photos. You vs AI. Be fast, be right.`,
    0.43,
    2.3,
    u,
    { color: "rgba(255,255,255,0.85)" },
  );
  drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.525, u, 1.9);
  DEFINITION_SHORT.forEach((l, i) =>
    heading(l, 0.605 + i * 0.042, 1.7, u, { color: "rgba(255,255,255,0.7)" }),
  );

  drawScoreboard(u);

  const ready = state !== "LOADING";
  const info = now < toast.until ? toast.text : loadError || (ready ? "" : "LOADING MODELS...");
  heading(info || "PRESS ANY KEY TO START", 0.925, 2.4, u, {
    font: MONO,
    weight: 500,
    spacing: info ? 0 : 0.3 * u,
    color: `rgba(255,255,255,${info ? 1 : 0.7 + 0.3 * sin(now / 600)})`,
  });
}

// Running total: label on top, HUMANS left (green), AI right (grey)
function drawScoreboard(u) {
  const cx = width / 2;
  heading("ALL VISITORS VS AI", 0.755, 1.6, u, {
    font: MONO,
    weight: 400,
    spacing: 0.5 * u,
    color: "rgba(255,255,255,0.65)",
  });
  const y = height * 0.82;
  const gap = 2.4 * u;
  const name = { size: 1.8 * u, weight: 400, spacing: 0.2 * u };
  const num = { size: 3.2 * u, weight: 500 };
  stroke(255, 80);
  strokeWeight(max(1, 0.1 * u));
  line(cx, y - 1.9 * u, cx, y + 1.9 * u);

  const left = str(totals.humans);
  type(left, cx - gap, y, { ...num, align: "right", color: css(SPOT_COLORS.human) });
  type("HUMANS", cx - gap - typeWidth(left, num) - 1.4 * u, y, { ...name, align: "right" });
  const grey = "rgba(255,255,255,0.75)";
  const w = type(str(totals.ai), cx + gap, y, { ...num, color: grey });
  type("AI", cx + gap + w + 1.4 * u, y, { ...name, color: grey });
}

// Faint blurred library photo behind the start screen, crossfading to the next one
function drawBackdropPhoto(now) {
  if (state !== "LOADING" && library.length && now > backdrop.next) {
    backdrop.next = now + BG_PHOTO_MS;
    loadBackdropPhoto();
  }
  const t = constrain((now - backdrop.since) / 2500, 0, 1); // crossfade
  const ctx = drawingContext;
  for (const [c, a] of [[backdrop.before, 1 - t], [backdrop.now, t]]) {
    if (!c || a <= 0) continue;
    const s = max(width / c.width, height / c.height);
    ctx.save();
    ctx.globalAlpha = a * BG_PHOTO_ALPHA;
    ctx.drawImage(c, (width - c.width * s) / 2, (height - c.height * s) / 2, c.width * s, c.height * s);
    ctx.restore();
  }
}

async function loadBackdropPhoto() {
  try {
    const p = { file: random(library).file }; // a copy, so the game's photos are untouched
    await loadPhoto(p);
    // Blur once into a small canvas; drawing it full screen keeps it soft
    const c = document.createElement("canvas");
    const s = 320 / max(p.canvas.width, p.canvas.height);
    c.width = round(p.canvas.width * s);
    c.height = round(p.canvas.height * s);
    const ctx = c.getContext("2d");
    if ("filter" in ctx) ctx.filter = "blur(9px)";
    ctx.drawImage(p.canvas, 0, 0, c.width, c.height);
    backdrop.before = backdrop.now;
    backdrop.now = c;
    backdrop.since = millis();
  } catch (err) {
    console.warn(err);
  }
}

function drawSpot(u, now) {
  const q = game.q;
  const shown = q.phase === "reveal";
  stageTag("1/3 SPOT", u);
  type(`PHOTO ${game.index + 1}/${game.photos.length}`, width - 3 * u, height * 0.05, {
    size: 1.8 * u,
    spacing: 0.2 * u,
    align: "right",
    color: "rgba(255,255,255,0.75)",
  });
  heading(
    shown ? reaction(q) : "Is there a human in this photo?",
    0.09,
    shown ? 4.2 : 3.4,
    u,
    shown ? { weight: 500 } : {},
  );

  const c = q.photo.canvas;
  if (q.phase === "load" || !c) {
    heading("LOADING PHOTO...", 0.45, 2.4, u, { font: MONO });
    view = fitBox(4, 3, width / 2, height * 0.46, 44 * u, height * 0.6);
  } else {
    view = fitBox(c.width, c.height, width / 2, height * 0.46, 44 * u, height * 0.6);
    drawPhoto(c, shown ? 0 : max(0, 1 - (now - q.start) / CLEAR_MS));
    drawScanLine(u);
  }
  drawFrame(u);

  // You (left)
  const cols = { w: 22 * u, y: height * 0.46 };
  const wrong = WRONG_POINTS;
  drawPlayer("YOU", 3 * u, cols, game.you, u, [
    q.answer ? says(q.answer) : "YOUR TURN",
    q.answer ? (q.time / 1000).toFixed(1) + " SEC" : "",
    shown ? (q.youRight ? "CORRECT +" + q.points : "WRONG " + wrong) : "",
  ]);
  // AI (right): locked in after its thinking time, but shown only once the visitor has answered
  const thinking = q.phase === "load" || now - q.start < AI_DELAY;
  drawPlayer("AI", width - 3 * u - cols.w, cols, game.ai, u, [
    shown ? says(q.ai) : thinking ? "THINKING..." : "LOCKED IN",
    shown ? floor(q.score * 100) + "% HUMAN" : "",
    shown ? (q.aiRight ? "CORRECT +" + RIGHT_POINTS : "WRONG " + wrong) : "",
  ]);

  if (shown) {
    heading(`CORRECT ANSWER: ${says(q.photo.answer)}`, 0.83, 3.4, u, {
      weight: 500,
      color: css(accent),
      glow: 1.5 * u,
    });
    drawKeys([["SPACE", "Next photo"]], width / 2, height * 0.93, u);
  } else {
    drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.9, u, 2.8);
  }
}

// One side column in SPOT: name, score and up to three lines about the current photo
function drawPlayer(name, x, { w, y }, score, u, lines) {
  type(name, x, y - 13 * u, { font: HEAD, weight: 500, size: 3.4 * u });
  type(str(score), x, y - 7.5 * u, {
    weight: 300,
    size: fitType(str(score), 6.5 * u, w, { weight: 300 }),
  });
  type("POINTS", x, y - 3 * u, {
    size: 1.8 * u,
    spacing: 0.3 * u,
    color: "rgba(255,255,255,0.75)",
  });
  lines.forEach((l, i) => {
    const o = { weight: i === 1 ? 400 : 500 };
    type(l, x, y + (3 + i * 4) * u, {
      ...o,
      size: fitType(l || " ", 2.8 * u, w, o),
    });
  });
}

function drawResult(u) {
  stageTag("1/3 SPOT", u);
  heading(`YOU ${game.you} : AI ${game.ai}`, 0.15, 6.5, u, {
    font: MONO,
    weight: 500,
    glow: u,
  });
  const groups = [
    ["YOU WON", game.results.filter((q) => q.youRight && !q.aiRight)],
    ["AI WON", game.results.filter((q) => q.aiRight && !q.youRight)],
    ["TIE", game.results.filter((q) => q.youRight === q.aiRight)],
  ];
  const colW = 28 * u;
  const gap = 4 * u;
  const x0 = (width - colW * 3 - gap * 2) / 2;
  groups.forEach(([label, list], i) => {
    const x = x0 + i * (colW + gap);
    type(`${label}: ${list.length}`, x, height * 0.3, {
      size: 2.4 * u,
      weight: 500,
    });
    // Up to 10 whole photos in a 5 x 2 grid
    const cell = colW / 5;
    list.forEach((q, j) => {
      const b = fitBox(
        q.photo.canvas.width,
        q.photo.canvas.height,
        x + ((j % 5) + 0.5) * cell,
        height * 0.36 + (floor(j / 5) + 0.5) * cell * 1.35,
        cell * 0.92,
        cell * 1.25,
      );
      drawingContext.drawImage(q.photo.canvas, b.x, b.y, b.w, b.h);
    });
    if (!list.length)
      type("NONE", x, height * 0.38, {
        size: 2 * u,
        color: "rgba(255,255,255,0.7)",
      });
  });
  heading("Now it's your turn to be seen. Step into the zone.", 0.8, 3.4, u, {
    weight: 500,
  });
  drawKeys([["ANY KEY", "Continue"]], width / 2, height * 0.91, u, 2.4);
}

function drawBecome(u, now) {
  // Video area: centred, keeps the camera's aspect ratio
  const camW = video.elt.videoWidth || 640;
  const camH = video.elt.videoHeight || 480;
  view = fitBox(camW, camH, width / 2, height * 0.495, width * 0.58, height * 0.56);
  const camOn = video.elt.readyState >= 2;

  drawVideo();
  if (SHOW_SKELETON) drawSkeleton(u);
  drawPeople(u);
  drawScanLine(u);
  drawFrame(u);

  // Flash after a capture
  const flash = 1 - (now - lastCapture) / FLASH_MS;
  if (flash > 0) {
    noStroke();
    fill(255, 230 * flash);
    rect(view.x, view.y, view.w, view.h);
  }

  stageTag("2/3 BECOME", u);
  const left = max(0, ceil((BECOME_MS - (now - stageStart)) / 1000));
  type(`TIME ${left}`, width - 3 * u, height * 0.07, {
    size: 4 * u,
    weight: 500,
    align: "right",
  });
  heading("Make the AI stop seeing you.", 0.065, 3, u);
  heading(STATES[state].label, 0.145, 4.4, u, {
    weight: 500,
    spacing: 0.6 * u,
    color: css(accent),
    glow: 2 * u,
  });

  drawStats(u);
  drawFigurePanel(u);

  // Prompt over the lower part of the video
  const full = wall.length >= WALL_MAX;
  const cooling = now - lastCapture < COOLDOWN_MS;
  let lines = null;
  if (!camOn) lines = ["CAMERA NOT AVAILABLE", "Allow camera access"];
  else if (cooling) lines = ["Photo saved to your wall!"];
  else if (full) lines = ["Your wall is full. Press ENTER."];
  else if (isFooled()) lines = ["You fooled the AI!", "Press SPACE to save this moment."];
  else if (now < notYetUntil) lines = ["Not yet: get green first."];
  else if (!seenOnce) lines = ["Step into the zone."];
  if (lines) {
    const lh = 4.2 * u;
    const bh = lh * lines.length + 2 * u;
    const by = view.y + view.h - bh;
    noStroke();
    fill(...BG, 225);
    rect(view.x, by, view.w, bh);
    lines.forEach((l, i) => {
      const o = { font: HEAD, weight: 500 };
      type(l, width / 2, by + u + lh * (i + 0.5), {
        ...o,
        size: fitType(l, 3 * u, view.w * 0.94, o),
        align: "center",
      });
    });
  }
  drawBecomeKeys(u, isFooled() && !cooling && !full, now);
  drawWallStrip(u, now);
}

// Right panel, under "AI thinks you are": SPACE (dimmed, or pulsing green when the visitor
// can save) above ENTER. One row would be wider than the panel.
function drawBecomeKeys(u, canSave, now) {
  const keys = [
    [
      "SPACE",
      ["Save when", "green"],
      canSave
        ? css(STATES.UNDETECTED.accent, 0.8 + 0.2 * sin(now / 300))
        : "rgba(255,255,255,0.4)",
    ],
    ["ENTER", ["Finish"], "rgba(255,255,255,0.86)"],
  ];
  // Same column as drawStats
  const x = view.x + view.w + 5 * u;
  const colW = min(view.x - 8 * u, 22 * u);

  // Widths for a given unit: box, gap, longest label line
  const boxW = (k) => typeWidth("SPACE", { size: 1.7 * k, weight: 500 }) + 1.6 * k;
  const rowW = (k, str) => boxW(k) + k + typeWidth(str, { size: 1.7 * k });
  // One-line label; in narrow panels it wraps so the text stays large
  let k = u * min(1, colW / rowW(u, "Save when green"));
  const wrap = k < 0.8 * u;
  if (wrap) k = u * min(1, colW / rowW(u, "Save when"));

  const size = 1.7 * k;
  const boxH = 2.6 * k;
  // Centre the capital letters on the box, not the font's line box
  const ctx = drawingContext;
  ctx.save();
  ctx.font = `500 ${size}px ${MONO}`;
  ctx.textBaseline = "middle";
  const m = ctx.measureText("H");
  ctx.restore();
  const dy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;

  let y = view.y + view.h / 2 + 16.4 * u;
  for (const [cap, parts, color] of keys) {
    const lines = wrap ? parts : [parts.join(" ")];
    noFill();
    stroke(color);
    strokeWeight(max(1.5, 0.18 * u));
    rect(x, y - boxH / 2, boxW(k), boxH, 0.5 * k);
    type(cap, x + 0.8 * k, y + dy, { size, weight: 500, color });
    lines.forEach((l, i) =>
      type(l, x + boxW(k) + k, y + dy + (i - (lines.length - 1) / 2) * 2 * k, {
        size,
        color,
      }),
    );
    y += (wrap ? 4.4 : 3.6) * k;
  }
}

// Photo wall at the bottom left: one slot per photo, newest highlighted
function drawWallStrip(u, now) {
  const x0 = 3 * u;
  type(`Photos: ${wall.length}/${WALL_MAX}`, x0, height * 0.765, {
    size: 2.4 * u,
    weight: 500,
  });
  const w = 5.8 * u;
  const h = 4.35 * u;
  for (let i = 0; i < WALL_MAX; i++) {
    const x = x0 + (i % 3) * (w + 0.6 * u);
    const y = height * 0.805 + floor(i / 3) * (h + 0.6 * u);
    if (wall[i]) {
      const b = fitBox(wall[i].width, wall[i].height, x + w / 2, y + h / 2, w, h);
      drawingContext.drawImage(wall[i], b.x, b.y, b.w, b.h);
    }
    const fresh = i === wall.length - 1 && now - lastCapture < COOLDOWN_MS;
    noFill();
    stroke(255, fresh ? 255 : wall[i] ? 150 : 60);
    strokeWeight((fresh ? 0.35 : 0.12) * u);
    rect(x, y, w, h);
  }
}

// CONTRIBUTE: all captured photos together, before they are reviewed one by one
function drawWallReview(u) {
  stageTag("3/3 CONTRIBUTE", u);
  heading("Here are the moments you fooled the AI.", 0.14, 4, u, { weight: 500 });
  const cols = min(3, wall.length);
  const rows = ceil(wall.length / 3);
  const cw = 28 * u;
  const ch = (height * 0.68) / rows;
  wall.forEach((c, i) => {
    const row = floor(i / 3);
    const inRow = min(cols, wall.length - row * 3);
    const cx = width / 2 + ((i % 3) - (inRow - 1) / 2) * cw;
    const b = fitBox(
      c.width,
      c.height,
      cx,
      height * 0.23 + (row + 0.5) * ch,
      cw * 0.92,
      ch * 0.92,
    );
    drawingContext.drawImage(c, b.x, b.y, b.w, b.h);
    noFill();
    stroke(255, 150);
    strokeWeight(0.15 * u);
    rect(b.x, b.y, b.w, b.h);
  });
}

function drawCaptured(u, y, maxH) {
  const c = wall[reviewAt];
  view = fitBox(c.width, c.height, width / 2, height * y, 60 * u, height * maxH);
  drawingContext.drawImage(c, view.x, view.y, view.w, view.h);
  drawFrame(u);
  type(`PHOTO ${reviewAt + 1}/${wall.length}`, width - 3 * u, height * 0.05, {
    size: 1.8 * u,
    spacing: 0.2 * u,
    align: "right",
    color: "rgba(255,255,255,0.75)",
  });
}

function drawConsent(u) {
  stageTag("3/3 CONTRIBUTE", u);
  drawCaptured(u, 0.42, 0.52);
  heading("Add this photo to the archive?", 0.76, 3.6, u, { weight: 500 });
  heading("Future visitors will see it as a question.", 0.83, 2.6, u);
  drawKeys(
    [["Y", "Yes, add it"], ["N", "No, discard it"]],
    width / 2,
    height * 0.92,
    u,
    2.6,
  );
}

function drawLabel(u) {
  stageTag("3/3 CONTRIBUTE", u);
  heading("Is there a human in this photo?", 0.13, 3.6, u, {
    weight: 500,
  });
  drawCaptured(u, 0.45, 0.46);
  drawDefinition(0.76, u);
  drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.92, u, 2.6);
}

function drawMessage(u) {
  heading(message.big, 0.45, 5, u, { weight: 500, glow: 1.5 * u });
  if (message.small) heading(message.small, 0.56, 2.8, u);
}

// ---------- Drawing pieces (from A2) ----------
// Near-black with a faint radial wash of the state colour behind the video
function drawBackdrop() {
  background(...BG);
  const ctx = drawingContext;
  const g = ctx.createRadialGradient(
    width / 2,
    height * 0.5,
    0,
    width / 2,
    height * 0.5,
    max(width, height) * 0.7,
  );
  g.addColorStop(0, css(accent, 0.14));
  g.addColorStop(1, css(accent, 0.05));
  ctx.save(); // keeps p5's cached fill colour in sync with the canvas
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

// Canvas glow, set directly because p5 1.x has no shadow API. Not wrapped in
// save/restore: that would undo p5's stroke/fill without p5 noticing.
function glow(col, blur) {
  drawingContext.shadowColor = col;
  drawingContext.shadowBlur = blur;
}

function drawVideo() {
  const { x, y, w, h } = view;
  push();
  translate(x + w, y);
  scale(-1, 1);
  image(video, 0, 0, w, h);
  pop();
  noStroke();
  fill(...BG, 40);
  rect(x, y, w, h);
}

function drawFrame(u) {
  const { x, y, w, h } = view;
  const f = 0.7 * u;
  glow(css(accent, 0.9), 3 * u);
  noFill();
  stroke(...accent);
  strokeWeight(0.35 * u);
  rect(x - f, y - f, w + 2 * f, h + 2 * f);
  glow("transparent", 0);
}

// Faint horizontal line sweeping down the video with a short fading trail
function drawScanLine(u) {
  const { x, y, w, h } = view;
  const sy = y + ((millis() % SCAN_MS) / SCAN_MS) * h;
  strokeWeight(1);
  for (let i = 0; i < 30; i++) {
    const ly = sy - i * 0.25 * u;
    if (ly < y) break;
    stroke(...accent, 28 * (1 - i / 30));
    line(x, ly, x + w, ly);
  }
  stroke(...accent, 70);
  line(x, sy, x + w, sy);
}

// Video pixels -> mirrored screen position
function toScreen(px, py) {
  return [view.x + view.w - px * view.s, view.y + py * view.s];
}

// Four corner brackets (uses the current stroke)
function drawBrackets(x, y, w, h, len) {
  noFill();
  for (const [cx, cy, dx, dy] of [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ]) {
    line(cx, cy, cx + dx * len, cy);
    line(cx, cy, cx, cy + dy * len);
  }
}

// Corner brackets around every person; the most confident one gets the state colour
function drawPeople(u) {
  const shown = people.filter((p) => p.score >= LOW);
  const top = shown.reduce((b, p) => (!b || p.score > b.score ? p : b), null);
  for (const p of shown) {
    const [x1, y1] = toScreen(p.x + p.w, p.y);
    const bw = p.w * view.s;
    const bh = p.h * view.s;
    const col = p === top ? css(accent) : "rgba(255,255,255,0.5)";
    const len = min(bw, bh) * 0.18;

    stroke(col);
    strokeWeight(max(1.5, 0.16 * u));
    drawBrackets(x1, y1, bw, bh, len);

    const tag = "HUMAN " + round(p.score * 100) + "%";
    const opts = { size: 1.8 * u, weight: 500, spacing: 0.15 * u };
    const th = 3 * u;
    const tw = typeWidth(tag, opts) + 1.6 * u;
    // Above the box; if the box touches the top of the video, inside at the bottom so it doesn't cover the face
    const ty =
      y1 - th - 0.6 * u >= view.y ? y1 - th - 0.6 * u : y1 + bh - th - 0.6 * u;
    noStroke();
    fill(...BG, 180);
    rect(x1, ty, tw, th, th / 2);
    type(tag, x1 + 0.8 * u, ty + th / 2, { ...opts, color: col });
  }
}

// Thin skeleton with small rings on joints and crosshairs on the face
function drawSkeleton(u) {
  const kp = {};
  for (const k of keypoints)
    if (k.confidence >= KP_MIN) kp[k.name] = toScreen(k.x, k.y);
  const col = [...accent, 180];

  stroke(...col);
  strokeWeight(1.5);
  noFill();
  for (const [a, b] of SKELETON) {
    if (kp[a] && kp[b]) line(...kp[a], ...kp[b]);
  }
  const r = 0.75 * u;
  for (const name of [
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
  ]) {
    if (kp[name]) circle(...kp[name], r);
  }

  // Face: crosshairs on eyes and nose, rings on ears, dashed outline when both eyes are seen
  strokeWeight(1);
  for (const name of ["left_eye", "right_eye", "nose"]) {
    if (!kp[name]) continue;
    const [x, y] = kp[name];
    const a = 0.55 * u;
    const g = 0.18 * u;
    line(x - a, y, x - g, y);
    line(x + g, y, x + a, y);
    line(x, y - a, x, y - g);
    line(x, y + g, x, y + a);
  }
  for (const name of ["left_ear", "right_ear"])
    if (kp[name]) circle(...kp[name], r * 0.8);
  if (kp.left_eye && kp.right_eye) {
    const eyeGap = dist(...kp.left_eye, ...kp.right_eye);
    const [cx, cy] = kp.nose || [
      (kp.left_eye[0] + kp.right_eye[0]) / 2,
      (kp.left_eye[1] + kp.right_eye[1]) / 2,
    ];
    drawingContext.setLineDash([3, 4]);
    stroke(...accent, 110);
    ellipse(cx, cy - eyeGap * 0.2, eyeGap * 2.6, eyeGap * 3.3);
    drawingContext.setLineDash([]);
  }
}

// Left: confidence number and bar. Right: humans count and what the AI thinks it sees.
function drawStats(u) {
  const { x, y, w, h } = view;
  const gap = 5 * u;
  const colW = min(x - gap - 3 * u, 22 * u);
  if (colW < 10 * u) return; // window too narrow for side panels
  const cy = y + h / 2;
  const labelOpts = {
    weight: 400,
    spacing: 0.2 * u,
    color: "rgba(255,255,255,0.8)",
  };
  const label = (str, lx, ly) =>
    type(str, lx, ly, { ...labelOpts, size: fitType(str, 1.8 * u, colW, labelOpts) });
  const numOpts = { size: 8.5 * u, weight: 300, color: "#fff" };

  // Confidence
  const lx = x - gap - colW;
  label("HUMAN CONFIDENCE", lx, cy - 6.5 * u);
  const nw = type(str(round(topScore * 100)), lx - 0.4 * u, cy, numOpts);
  type("%", lx + nw, cy + 1.5 * u, { ...numOpts, size: 3.4 * u });

  const by = cy + 6 * u;
  noStroke();
  fill(255, 30);
  rect(lx, by, colW, 0.3 * u);
  fill(...accent);
  rect(lx, by, colW * constrain(shownScore, 0, 1), 0.3 * u);
  fill(255, 90);
  for (const t of [LOW, HIGH])
    rect(lx + colW * t - 0.5, by - 0.6 * u, 1, 1.5 * u);
  label("0", lx, by + 2.2 * u);
  type("100", lx + colW, by + 2.2 * u, {
    ...labelOpts,
    size: 1.8 * u,
    align: "right",
  });

  // Humans count
  const rx = x + w + gap;
  const count = people.filter((p) => p.score >= LOW).length;
  label("HUMANS DETECTED", rx, cy - 13.5 * u);
  type(str(count), rx - 0.4 * u, cy - 8 * u, numOpts);

  // One segment per detected human, matching the confidence bar
  const segs = max(6, count);
  const segGap = 0.5 * u;
  const segW = (colW - segGap * (segs - 1)) / segs;
  noStroke();
  for (let i = 0; i < segs; i++) {
    if (i < count) fill(...accent);
    else fill(255, 30);
    rect(rx + i * (segW + segGap), cy - 3 * u, segW, 0.3 * u);
  }

  // AI thinks you are
  label("AI THINKS YOU ARE", rx, cy + 1.5 * u);
  const rows = thinks.length
    ? thinks.map((t) => `${t.name.toUpperCase()} ${round(t.score * 100)}%`)
    : ["NOTHING"];
  rows.forEach((row, i) => {
    const o = { weight: i ? 400 : 500 };
    type(row, rx, cy + (5.2 + i * 3.5) * u, {
      ...o,
      size: fitType(row, (i ? 2 : 2.6) * u, colW, o),
    });
  });
}

// Small human outline: each region lights up in the state colour when bodyPose sees it
function drawFigurePanel(u) {
  const seen = {};
  for (const k of keypoints) if (k.confidence >= KP_MIN) seen[k.name] = true;
  const lit = {};
  for (const part of PARTS)
    lit[part.label] = part.names.some((n) => seen[n]);

  const H = min(height * 0.16, 9 * u);
  const textOpts = { size: 1.8 * u, weight: 400, spacing: 0.2 * u };
  const col1 = typeWidth("HANDS", textOpts) + 2.5 * u;
  const listW = col1 + 1.6 * u + typeWidth("HIDDEN", textOpts);
  const figW = H * 0.55;
  const gap = 5 * u;
  const x0 = (width - (figW + gap + listW)) / 2;
  const fx = x0 + figW / 2;
  const fy = height * 0.965 - H;

  drawFigure(fx, fy, H, lit, u);

  // Status list
  const rowH = H / 4;
  const ly = fy + H / 2 - rowH * 1.5;
  const lx = x0 + figW + gap;
  PARTS.forEach((part, i) => {
    const y = ly + i * rowH;
    const on = lit[part.label];
    const c = on ? css(accent) : "rgba(255,255,255,0.75)";
    type(part.label.toUpperCase(), lx, y, { ...textOpts, color: c });
    const mx = lx + col1 + 0.45 * u;
    if (on) {
      noStroke();
      fill(...accent);
    } else {
      noFill();
      stroke(255, 90);
      strokeWeight(1);
    }
    circle(mx, y, 0.9 * u);
    type(on ? "SEEN" : "HIDDEN", mx + 1.15 * u, y, { ...textOpts, color: c });
  });
}

function drawFigure(cx, top, H, lit, u) {
  const sw = max(1.5, 0.12 * u);
  const region = (isLit, drawFn) => {
    if (isLit) {
      glow(css(accent, 0.8), 1.2 * u);
      stroke(...accent);
      fill(...accent, 45);
      strokeWeight(sw * 1.3);
    } else {
      stroke(255, 70);
      noFill();
      strokeWeight(sw);
    }
    drawFn();
    glow("transparent", 0);
  };
  const X = (f) => cx + f * H;
  const Y = (f) => top + f * H;

  // Arms are not a region: always a neutral outline
  stroke(255, 70);
  strokeWeight(sw);
  noFill();
  for (const d of [-1, 1]) {
    line(X(d * 0.14), Y(0.25), X(d * 0.21), Y(0.4));
    line(X(d * 0.21), Y(0.4), X(d * 0.24), Y(0.52));
  }

  region(lit.Face, () => circle(X(0), Y(0.09), 0.17 * H));
  region(lit.Body, () => {
    line(X(0), Y(0.175), X(0), Y(0.22));
    beginShape();
    vertex(X(-0.14), Y(0.22));
    vertex(X(0.14), Y(0.22));
    vertex(X(0.1), Y(0.55));
    vertex(X(-0.1), Y(0.55));
    endShape(CLOSE);
  });
  region(lit.Hands, () => {
    circle(X(-0.245), Y(0.56), 0.075 * H);
    circle(X(0.245), Y(0.56), 0.075 * H);
  });
  region(lit.Legs, () => {
    noFill();
    for (const d of [-1, 1]) {
      line(X(d * 0.06), Y(0.55), X(d * 0.09), Y(0.77));
      line(X(d * 0.09), Y(0.77), X(d * 0.1), Y(0.98));
    }
  });
}

// ---------- Text helpers (p5 1.x can't set font weight or letter spacing) ----------
function css(c, alpha = 1) {
  return `rgba(${round(c[0])},${round(c[1])},${round(c[2])},${alpha})`;
}

function typeWidth(str, { font = MONO, size, weight = 400, spacing = 0 }) {
  drawingContext.font = `${weight} ${size}px ${font}`;
  if (!spacing) return drawingContext.measureText(str).width;
  let w = 0;
  for (const ch of str) w += drawingContext.measureText(ch).width;
  return w + spacing * (str.length - 1);
}

// Shrinks a size so the string fits in maxW pixels
function fitType(str, size, maxW, opts) {
  const w = typeWidth(str, { ...opts, size });
  return w > maxW ? (size * maxW) / w : size;
}

// Draws text and returns its width
function type(str, x, y, opts) {
  const {
    font = MONO,
    size,
    weight = 400,
    spacing = 0,
    align = "left",
    color = "#fff",
    glow = 0,
  } = opts;
  const ctx = drawingContext;
  const w = typeWidth(str, opts);
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = color;
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  let cx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  if (!spacing) {
    ctx.fillText(str, cx, y);
  } else {
    for (const ch of str) {
      ctx.fillText(ch, cx, y);
      cx += ctx.measureText(ch).width + spacing;
    }
  }
  ctx.restore();
  return w;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
