// Spot the Human: GBDA 414 Group 1, A3
// 1 SPOT: visitor and AI judge the same photos (COCO-SSD).
// 2 BECOME: visitor stays in view (checked by ml5 bodyPose) and tries to make COCO-SSD stop seeing them, filling a photo wall.
// 3 CONTRIBUTE: with consent, each photo on the wall becomes a future question.
// The A2 version is kept in /a2/.

// ---------- Tunable settings ----------
// Game
const PHOTOS_PER_ROUND = 10;
const HUMANS_PER_ROUND = 5; // the rest are no-human photos
const VISITOR_PER_ROUND = 2; // newest visitor photos per round (at most)
const AI_WRONG_SLOTS = 4; // photos the AI got wrong before, per round (at most, if others are available)
const CLEAR_MS = 5000; // blurred -> clear
const BECOME_INTRO_MS = 10000; // BECOME rules + countdown before the camera game
const COUNTDOWN_MS = 5000; // H / N instructions + 5, 4, 3, 2, 1 before the first photo
const AI_HUMAN = 0.5; // person score at or above this -> AI says HUMAN
// The AI watches the same photo the visitor sees, going from blurred to clear over CLEAR_MS.
// It looks once every AI_STEP_MS: as soon as it sees a human it answers HUMAN; if it never
// does, it answers NO HUMAN once the photo is fully clear.
const AI_STEP_MS = 500;
// One rule for both players. Right: RIGHT_POINTS plus a speed bonus (SPEED_BONUS for an instant
// answer, falling to 0 at CLEAR_MS). Wrong: WRONG_POINTS. Time = visitor's key press /
// AI's measured COCO-SSD run time.
const RIGHT_POINTS = 100;
const SPEED_BONUS = 100;
const WRONG_POINTS = -50;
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

// One colour rule for the whole game: green = you did well, red = you didn't, grey = neutral.
// SPOT reveal: green = the visitor was right, red = wrong. BECOME: see STATES below.
const GOOD = [47, 227, 140]; // #2fe38c
const BAD = [255, 59, 59]; // #ff3b3b

// Webcam detection (same as A2)
const HIGH = 0.7; // score at or above this -> DETECTED (red)
const LOW = 0.3; // score below this -> UNDETECTED (green)
const MARGIN = 0.05; // hysteresis: score must move back this far to leave a state
const SMOOTHING = 0.5; // 0..1, higher = faster score changes
const KP_MIN = 0.3; // keypoint confidence that counts as "seen"
// BECOME: stepping out of the camera is not fooling the AI, so the visitor must still be there.
// Two checks, either one is enough:
// 1. The pose model sees at least PRESENT_KP keypoints at PRESENT_CONF or above.
// 2. Not AI: the camera image differs from a saved photo of the EMPTY zone (admin key B, twice).
//    This still works when the visitor hides their face and body from the pose model.
const PRESENT_KP = 2;
const PRESENT_CONF = 0.3;
const ROOM_W = 64; // the empty-zone comparison uses a tiny grey copy of the camera image
const ROOM_H = 48;
const ROOM_PIXEL_DIFF = 35; // grey levels (0-255) a pixel must change by to count as changed
const ROOM_CHANGED = 0.12; // share of changed pixels that means someone is in the zone
const POSE_EVERY = 2; // run bodyPose once every N COCO detections
const DETECT_GAP = 30; // ms pause between detections so drawing stays smooth
const SHOW_SKELETON = true; // draw the bodyPose skeleton over the video
const THINKS_MIN = 0.15; // lowest score listed under "AI thinks you are"

const DEFINITION = [
  "Human = a real human body, or part of one, in the photo, even if covered or hidden.",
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
  LOADING: { label: "Loading models", accent: [150, 150, 160] },
  DETECTED: { label: "Human detected", accent: BAD },
  UNSURE: { label: "Unsure", accent: [255, 176, 32] }, // #ffb020
  UNDETECTED: { label: "Undetected", accent: GOOD },
};

// Same rule, shorter, for the start screen
const DEFINITION_SHORT = [
  "Before you start: a human counts as a real body, or part of one, even hidden.",
  "Not reflections, shadows, screens, statues, skeletons, mannequins.",
];

// ---------- Visual style ----------
const BG = [11, 11, 13]; // #0b0b0d
// Type scale: one typeface (Figtree), three sizes, two weights. Every text uses these.
// Sizes are in u (1u = 1% of the largest 16:9 area). At 1440 x 810: L 63px, M 35px, S 23px.
const T = { L: 4.4, M: 2.4, S: 1.6 };
const REGULAR = 400;
const BOLD = 600;
// Text colour levels: primary, secondary, tertiary
const TEXT = { primary: "#fff", secondary: "rgba(255,255,255,0.75)", tertiary: "rgba(255,255,255,0.55)" };
// One typeface everywhere (Figtree). HEAD and MONO are kept as names for the two roles.
const HEAD = '"Figtree", sans-serif';
const MONO = HEAD;
const FADE_MS = 100; // colour fade time constant (~300 ms to settle)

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

let stage = "START"; // START, COUNTDOWN, SPOT, RESULT, BECOME_INTRO, BECOME, WALL, CONSENT, LABEL, SAVING, MESSAGE, TEST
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
let wallIsMock = false; // designer mode filled the wall with library photos: never archive them
let reviewAt = 0; // CONTRIBUTE: index of the photo being reviewed
let savedCount = 0;
let failedCount = 0;

// ---------- Browser storage ----------
let totals = readStore("spot-totals-v3", { humans: 0, ai: 0, photos: 0 }); // points / photos
let stats = readStore("spot-stats", {}); // photo id -> {shown, visitorCorrect, aiCorrect}
// v2: judged on the same blurred-to-clear photo as the visitor (v1 saw only the clear photo)
let emptyRoom = readStore("spot-empty-room", null); // grey pixels of the empty zone, or null
let roomChanged = 0; // share of pixels that differ from the empty zone right now
let aiCache = readStore("spot-ai-v2", {}); // photo id -> COCO-SSD person score when it answered
let aiTime = readStore("spot-ai-ms-v2", {}); // photo id -> ms from photo shown to AI answer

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
    `400 20px ${HEAD}`,
    `500 20px ${HEAD}`,
    `600 20px ${HEAD}`,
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
          loadError = "Photo library not found (images/manifest.json)";
        }),
        loadVisitorPhotos().catch((err) => console.warn(err)),
      ]),
    )
    .then(async ([m]) => {
      cocoModel = m;
      // The first run compiles GPU shaders; do it now so it isn't counted as the AI's answer time
      const warm = document.createElement("canvas");
      warm.width = warm.height = 300;
      await m.detect(warm).catch(() => {});
      state = "UNDETECTED";
      detectLoop();
    })
    .catch((err) => {
      console.warn(err);
      loadError = "AI models failed to load. Check the internet, then reload.";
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

      if (emptyRoom) roomChanged = changedShare(greyFrame(), emptyRoom);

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

// Tiny grey copy of the camera image. Each pixel is stored relative to the image's average
// brightness, so the camera adjusting its exposure doesn't count as a change.
let roomCanvas = null;
function greyFrame() {
  roomCanvas ??= Object.assign(document.createElement("canvas"), { width: ROOM_W, height: ROOM_H });
  const ctx = roomCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video.elt, 0, 0, ROOM_W, ROOM_H);
  const d = ctx.getImageData(0, 0, ROOM_W, ROOM_H).data;
  const grey = [];
  for (let i = 0; i < d.length; i += 4)
    grey.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  const mean = grey.reduce((a, b) => a + b, 0) / grey.length;
  return grey.map((g) => round(g - mean));
}

function changedShare(now, empty) {
  if (now.length !== empty.length) return 0;
  let n = 0;
  for (let i = 0; i < now.length; i++) if (abs(now[i] - empty[i]) > ROOM_PIXEL_DIFF) n++;
  return n / now.length;
}

// Admin: photograph the empty zone (camera fixed, nobody in view)
function saveEmptyRoom() {
  if (video.elt.readyState < 2) return showToast("Camera not ready");
  emptyRoom = greyFrame();
  writeStore("spot-empty-room", emptyRoom);
  showToast("Empty zone saved");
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

// The AI's answer for a photo: person score when it answered, and the time from the photo
// appearing to its answer. Cached so each photo is only judged once; a photo already being
// judged (by the preloader) is not judged twice at the same time.
const judging = {};
function judgePhoto(p, fresh = false) {
  if (!fresh && aiCache[p.id] !== undefined && aiTime[p.id] !== undefined)
    return Promise.resolve({ score: aiCache[p.id], ms: aiTime[p.id] });
  if (!fresh && judging[p.id]) return judging[p.id];
  const job = watchPhoto(p).finally(() => delete judging[p.id]);
  judging[p.id] = job;
  return job;
}

// Plays the visitor's blurred-to-clear photo to the AI, one look every AI_STEP_MS.
// Answer time = when it looked + how long that detection really took.
async function watchPhoto(p) {
  await loadPhoto(p);
  let score = 0;
  let ms = 0;
  for (let t = 0; t <= CLEAR_MS; t += AI_STEP_MS) {
    const input = blurredCopy(p.canvas, blurAt(t));
    const t0 = performance.now();
    const preds = await cocoModel.detect(input, 20, 0.05);
    ms = t + (performance.now() - t0);
    score = preds
      .filter((d) => d.class === "person")
      .reduce((m, d) => max(m, d.score), 0);
    if (score >= AI_HUMAN) break; // sees a human: answers now
  }
  aiCache[p.id] = score;
  aiTime[p.id] = ms;
  writeStore("spot-ai-v2", aiCache);
  writeStore("spot-ai-ms-v2", aiTime);
  return { score, ms };
}

function secs(ms) {
  return (ms / 1000).toFixed(2) + " sec";
}

function aiAnswer(score) {
  return score >= AI_HUMAN ? "human" : "nohuman";
}

function says(answer) {
  return answer === "human" ? "Human" : "No human";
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
  go("COUNTDOWN");
  preloadRound(game); // the AI gets the photos ready during the countdown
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
    const judged = await judgePhoto(q.photo);
    q.score = judged.score;
    q.aiMs = judged.ms;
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
  q.phase = "wait"; // until the AI has answered too
}

function revealQuestion() {
  const g = game;
  const q = g.q;
  q.phase = "reveal";
  q.revealAt = millis();
  q.ai = aiAnswer(q.score);
  q.youRight = q.answer === q.photo.answer;
  q.aiRight = q.ai === q.photo.answer;
  // Same rule for both players
  // Same rule for both players
  q.you = scoreAnswer(q.youRight, q.time);
  q.aiPts = scoreAnswer(q.aiRight, q.aiMs);
  g.you += q.you.total;
  g.ai += q.aiPts.total;
  g.results.push(q);

  const s = statOf(q.photo);
  s.shown++;
  if (q.youRight) s.visitorCorrect++;
  s.aiCorrect = q.aiRight;
  writeStore("spot-stats", stats);
}

function scoreAnswer(right, ms) {
  if (!right) return { total: WRONG_POINTS, bonus: 0 };
  const bonus = round(SPEED_BONUS * max(0, 1 - ms / CLEAR_MS));
  return { total: RIGHT_POINTS + bonus, bonus };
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
  if (!game.mock) {
    // A round that started from designer mode has made-up points in it: not counted
    totals.humans += game.you;
    totals.ai += game.ai;
    totals.photos += game.results.length;
    writeStore("spot-totals-v3", totals);
  }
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
  wallIsMock = false;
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

// Is the visitor still in front of the camera? Checked by a second model (MoveNet pose),
// independent of the COCO-SSD person detector the visitor is trying to fool.
function inFrame() {
  if (designer.on && designer.force) return FORCED[designer.force].here;
  const poseSeesYou =
    keypoints.filter((k) => k.confidence >= PRESENT_CONF).length >= PRESENT_KP;
  const zoneNotEmpty = emptyRoom !== null && roomChanged >= ROOM_CHANGED;
  return poseSeesYou || zoneNotEmpty;
}

// Fooled = the visitor is visibly in the frame, yet the person detector says no human.
// An empty frame is the AI being right, not fooled.
function isFooled() {
  return inFrame() && state === "UNDETECTED";
}

// Undetected only because nobody is there
function emptyFrame() {
  return state === "UNDETECTED" && !inFrame();
}

function becomeLabel() {
  if (emptyFrame()) return "Nobody in frame";
  return STATES[state].label;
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
  if (wallIsMock) {
    // Designer-mode placeholder: go through the flow without saving anything
    await new Promise((r) => setTimeout(r, 400));
    if (wall === current) {
      savedCount++;
      nextReview();
    }
    return;
  }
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
  // The backquote key by position, so it works with any keyboard layout or input method
  const k = e.code === "Backquote" ? "`" : e.key.toLowerCase();
  if (k === " " || k.startsWith("arrow")) e.preventDefault();
  lastInput = millis();

  // Designer mode comes first, on every screen
  if (k === "`" && !designer.on) {
    designer.on = true;
    designer.menu = true;
    designer.pick = designer.page;
    return;
  }
  if (designer.on) return designerKey(k);

  if (stage === "TEST") {
    if (k === "t" || k === "escape") closeTest();
    return;
  }
  if (millis() - stageStart < 600) return; // ignore key mashing right after a screen change

  if (stage === "START") {
    if (state === "LOADING") return;
    if ("tedrxb".includes(k)) adminKey(k);
    else startRound();
  } else if (stage === "SPOT") {
    const q = game.q;
    if (q.phase === "ask" && k === "h") answerQuestion("human");
    else if (q.phase === "ask" && k === "n") answerQuestion("nohuman");
    else if (q.phase === "reveal" && k === " ") nextQuestion();
  } else if (stage === "RESULT") {
    go("BECOME_INTRO");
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
  // D, R, X and B change saved data, and visitors press "any key" here: ask for a second press
  if (pending.key !== k || millis() > pending.until) {
    const ms = k === "x" ? 3000 : k === "b" ? 10000 : 4000; // B: time to walk out of view
    pending = { key: k, until: millis() + ms };
    const ask = {
      d: "Delete the newest visitor photo? Press D again",
      r: "Reset all scores and stats? Press R again",
      x: "Delete all visitor photos? Press X again",
      b: "Step out of the camera view, then press B again to save the empty zone",
    };
    return showToast(ask[k], ms);
  }
  pending = { key: "", until: 0 };
  if (k === "b") saveEmptyRoom();
  else if (k === "d") deleteNewest();
  else if (k === "x") clearArchive();
  else {
    totals = { humans: 0, ai: 0, photos: 0 };
    stats = {};
    writeStore("spot-totals-v3", totals);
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
    delete aiTime[p.id];
    writeStore("spot-stats", stats);
    writeStore("spot-ai-v2", aiCache);
    writeStore("spot-ai-ms-v2", aiTime);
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
    for (const data of [stats, aiCache, aiTime])
      for (const id of Object.keys(data))
        if (id.startsWith("visitor:")) delete data[id];
    writeStore("spot-stats", stats);
    writeStore("spot-ai-v2", aiCache);
    writeStore("spot-ai-ms-v2", aiTime);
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
        aiMs: aiTime[p.id] ?? null,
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
      const { score } = await judgePhoto(p, true);
      if (!box.isConnected) break;
      const ok = aiAnswer(score) === p.answer;
      statOf(p).aiCorrect = ok;
      done++;
      if (ok) right++;
      cells = [
        says(p.answer),
        says(aiAnswer(score)),
        floor(score * 100) + "%", // rounded down so 49.9% never reads as 50%
        ok ? "AI correct" : "AI fooled",
      ];
    } catch (err) {
      console.warn(p.file, err);
      failed++;
      cells = [says(p.answer), "-", "-", "Could not load"];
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

// ---------- Designer mode ----------
// Press ` (backquote, top-left key) on any screen. Jump to any page with fake data, without
// playing. Timers are frozen and game keys are off while it is on.
//   ` menu on / off    up / down + Enter: open a page    left / right: previous / next page
//   Esc: leave designer mode and keep playing from the page on screen
// Fake data never reaches the saved scores or the archive (game.mock, wallIsMock).
let designer = { on: false, menu: false, page: 0, pick: 0, force: null };

// BECOME looks the designer can force without a camera: state, confidence, in view or not
const FORCED = {
  seen: { state: "DETECTED", score: 0.86, here: true, thinks: [["person", 0.86]] },
  unsure: { state: "UNSURE", score: 0.52, here: true, thinks: [["person", 0.52], ["chair", 0.21]] },
  fooled: { state: "UNDETECTED", score: 0.12, here: true, thinks: [["teddy bear", 0.34], ["person", 0.12]] },
  empty: { state: "UNDETECTED", score: 0.02, here: false, thinks: [] },
};

const PAGES = [
  ["Start screen", () => goStart()],
  ["Spot: countdown", async () => { await mockGame(); go("COUNTDOWN"); }],
  ["Spot: question (blurred)", async () => { await mockGame(); mockAsk("ask"); }],
  ["Spot: waiting for the AI", async () => { await mockGame(); mockAsk("wait"); }],
  ["Spot: reveal, you right", async () => { await mockGame(); mockReveal(true, false); }],
  ["Spot: reveal, you wrong", async () => { await mockGame(); mockReveal(false, true); }],
  ["Spot: round result", async () => { await mockGame(); mockResult(); }],
  ["Become: intro", () => go("BECOME_INTRO")],
  ["Become: live camera", () => mockBecome(null)],
  ["Become: AI sees you", () => mockBecome("seen")],
  ["Become: unsure", () => mockBecome("unsure")],
  ["Become: fooled", () => mockBecome("fooled")],
  ["Become: nobody in frame", () => mockBecome("empty")],
  ["Contribute: photo wall", async () => { await mockWall(); go("WALL"); }],
  ["Contribute: consent", async () => { await mockWall(); go("CONSENT"); }],
  ["Contribute: label", async () => { await mockWall(); go("LABEL"); }],
  ["End message", () => showMessage("3 photos added to the archive.", "Thank you for playing!")],
];

async function openPage(i) {
  designer.page = (i + PAGES.length) % PAGES.length;
  designer.pick = designer.page;
  designer.menu = false;
  designer.force = null;
  // Esc while a page is still loading waits for it (see leaveDesigner)
  designer.opening = Promise.resolve(PAGES[designer.page][1]()).catch((err) => {
    console.warn(err);
    showToast("This page needs the photo library");
  });
  await designer.opening;
}

function designerKey(k) {
  if (k === "`") designer.menu = !designer.menu;
  else if (k === "escape") leaveDesigner(); else if (designer.menu && k === "arrowup") designer.pick = (designer.pick + PAGES.length - 1) % PAGES.length;
  else if (designer.menu && k === "arrowdown") designer.pick = (designer.pick + 1) % PAGES.length;
  else if (designer.menu && k === "enter") openPage(designer.pick);
  else if (k === "arrowleft") openPage(designer.page - 1);
  else if (k === "arrowright") openPage(designer.page + 1);
}

// Esc: designer mode off, and the game carries on from the page on screen.
// Timers start again from now (they were frozen), so nothing jumps ahead.
async function leaveDesigner() {
  await designer.opening;
  if (!designer.on) return;
  designer = { on: false, menu: false, page: designer.page, pick: designer.page, force: null };
  const now = millis();
  stageStart = now;
  lastInput = now;
  if (stage === "SPOT" && game?.q) {
    if (game.q.phase === "reveal") game.q.revealAt = now;
    else {
      // A made-up question: replace it with the real one (real AI answer, fresh blur)
      game.index--;
      nextQuestion();
    }
  }
  if (stage === "BECOME") {
    lastCapture = -Infinity;
    seenOnce = false;
  }
}

// Library photos of each kind, loaded
async function mockPhotos(n = PHOTOS_PER_ROUND) {
  const humans = library.filter((p) => p.answer === "human");
  const none = library.filter((p) => p.answer === "nohuman");
  const photos = [];
  for (let i = 0; photos.length < n && (i < humans.length || i < none.length); i++) {
    if (humans[i]) photos.push(humans[i]);
    if (none[i] && photos.length < n) photos.push(none[i]);
  }
  if (!photos.length) throw new Error("no library photos");
  for (const p of photos) await loadPhoto(p);
  return photos;
}

async function mockGame() {
  const photos = await mockPhotos();
  game = { photos, index: -1, you: 0, ai: 0, results: [], q: null, mock: true };
}

// A finished question with made-up times
function mockQuestion(photo, youRight, aiRight, time = 1800, aiMs = 3200) {
  const other = (a) => (a === "human" ? "nohuman" : "human");
  const q = {
    photo,
    phase: "reveal",
    start: millis() - CLEAR_MS,
    revealAt: millis(),
    answer: youRight ? photo.answer : other(photo.answer),
    ai: aiRight ? photo.answer : other(photo.answer),
    time,
    aiMs,
    youRight,
    aiRight,
  };
  q.score = q.ai === "human" ? 0.78 : 0.04;
  q.you = scoreAnswer(youRight, time);
  q.aiPts = scoreAnswer(aiRight, aiMs);
  return q;
}

function mockAsk(phase) {
  game.index = 0;
  const q = mockQuestion(game.photos[0], true, true);
  q.phase = phase;
  q.start = millis() - 1200; // still blurred
  if (phase === "ask") q.answer = undefined;
  else q.aiMs = 1e9; // keeps the AI "thinking"
  game.q = q;
  go("SPOT");
}

function mockReveal(youRight, aiRight) {
  game.index = 0;
  const q = mockQuestion(game.photos[0], youRight, aiRight);
  game.q = q;
  game.you = q.you.total + 240;
  game.ai = q.aiPts.total + 180;
  go("SPOT");
}

function mockResult() {
  const pattern = [[1, 1], [1, 0], [1, 1], [0, 1], [1, 1], [1, 0], [1, 1], [0, 0], [1, 1], [1, 0]];
  game.results = game.photos.map((p, i) =>
    mockQuestion(p, !!pattern[i % 10][0], !!pattern[i % 10][1], 1500 + i * 300, 2500 + (i % 3) * 1000),
  );
  game.you = game.results.reduce((s, q) => s + q.you.total, 0);
  game.ai = game.results.reduce((s, q) => s + q.aiPts.total, 0);
  game.q = game.results.at(-1);
  game.index = game.photos.length;
  go("RESULT");
}

function mockBecome(force) {
  startBecome();
  designer.force = force;
  if (force) {
    seenOnce = true;
    wall = [];
  }
}

// Applied every frame on a forced BECOME page (the live detection would overwrite it)
function applyForce() {
  const f = FORCED[designer.force];
  state = f.state;
  topScore = f.score;
  thinks = f.thinks.map(([name, score]) => ({ name, score }));
  people = [];
}

async function mockWall() {
  const photos = await mockPhotos(4);
  wall = photos.map((p) => p.canvas);
  wallIsMock = true;
  reviewAt = savedCount = failedCount = 0;
}

function drawDesigner(u) {
  if (!designer.on) return;
  // Page tag, bottom right
  type(`Designer ${designer.page + 1}/${PAGES.length} · \` menu · Esc play from here`, width - 3 * u, height - 2.5 * u, {
    size: T.S * u,
    align: "right",
    color: TEXT.tertiary,
  });
  if (!designer.menu) return;

  background(...BG);
  const line = 2.5 * u;
  const top = (height - line * PAGES.length) / 2 + line;
  heading("Designer mode", (top - 4 * u) / height, T.M, u, { weight: BOLD });
  PAGES.forEach(([label], i) => {
    const picked = i === designer.pick;
    type(`${i + 1}. ${label}`, width / 2 - 14 * u, top + i * line, {
      size: T.S * u,
      weight: picked ? BOLD : REGULAR,
      color: picked ? css(GOOD) : i === designer.page ? TEXT.primary : TEXT.secondary,
    });
  });
  heading("↑ ↓ choose · Enter open · ← → previous / next page · ` close · Esc play from this page", (top + PAGES.length * line + 1.5 * u) / height, T.S, u, {
    color: TEXT.tertiary,
  });
}

// ---------- Main loop ----------
function draw() {
  const u = min(width, (height * 16) / 9) / 100; // 1% of the largest 16:9 area that fits
  const now = millis();
  const k = 1 - exp(-deltaTime / FADE_MS);
  const target = targetAccent();
  accent = accent.map((c, i) => c + (target[i] - c) * k);
  shownScore += (topScore - shownScore) * k;

  if (designer.on) {
    if (designer.force && stage === "BECOME") applyForce();
  } else {
    updateStage(now); // designer mode freezes every timer
  }
  drawBackdrop();
  if (stage === "START") drawStart(u, now);
  else if (stage === "COUNTDOWN") drawCountdown(u, now);
  else if (stage === "BECOME_INTRO") drawBecomeIntro(u, now);
  else if (stage === "SPOT") drawSpot(u, now);
  else if (stage === "RESULT") drawResult(u);
  else if (stage === "BECOME") drawBecome(u, now);
  else if (stage === "WALL") drawWallReview(u);
  else if (stage === "CONSENT") drawConsent(u);
  else if (stage === "LABEL") drawLabel(u);
  else if (stage === "SAVING") heading("Saving...", 0.45, T.L, u, { weight: BOLD });
  else if (stage === "MESSAGE") drawMessage(u);
  drawDesigner(u);
}

// Timers: idle return, reveal, webcam time limit
function updateStage(now) {
  if (stage === "MESSAGE") {
    if (now - stageStart > message.ms) goStart();
    return;
  }
  if (stage === "START" || stage === "TEST") return;
  if (stage === "BECOME_INTRO") {
    if (now - stageStart >= BECOME_INTRO_MS) startBecome();
    return;
  }
  if (stage === "COUNTDOWN") {
    if (now - stageStart >= COUNTDOWN_MS) {
      go("SPOT");
      nextQuestion();
    }
    return;
  }

  // Once the AI has seen the visitor they get the full time, even if they hide without pressing keys
  if (stage === "BECOME" && seenOnce) lastInput = now;
  if (now - lastInput > IDLE_MS) return goStart();

  if (stage === "SPOT") {
    const q = game.q;
    if (q.phase === "wait" && now - q.start >= q.aiMs) revealQuestion();
    else if (q.phase === "reveal" && now - q.revealAt > REVEAL_MS) nextQuestion();
  } else if (stage === "BECOME") {
    if (now - stageStart > BECOME_MS) return endBecome();
    if (state !== "UNDETECTED" || inFrame()) seenOnce = true;
  } else if (stage === "WALL") {
    if (now - stageStart > WALL_MS) go("CONSENT");
  }
}

// Green = good for the visitor, red = bad, amber = unsure, grey = neutral.
// BECOME: fooled / unsure / seen. SPOT reveal: the visitor's answer was right / wrong.
// Always shown with a text label.
function targetAccent() {
  if (stage === "BECOME")
    return emptyFrame() ? STATES.LOADING.accent : STATES[state].accent;
  if (stage === "SPOT" && game.q.phase === "reveal")
    return game.q.youRight ? GOOD : BAD;
  return STATES.LOADING.accent;
}

// ---------- Screens ----------
function heading(str, y, size, u, opts = {}) {
  const o = { font: HEAD, weight: REGULAR, align: "center", ...opts };
  type(str, width / 2, y * height, {
    ...o,
    size: fitType(str, size * u, width * 0.92, o),
  });
}

function stageTag(str, u) {
  type(str, 3 * u, height * 0.05, {
    size: T.S * u,
    color: TEXT.secondary,
  });
}

// Row of key caps with labels, centred on cx
// Row of key caps with labels, always at size M
function drawKeys(keys, cx, y, u) {
  const size = T.M;
  const capO = { size: size * u, weight: BOLD };
  const labO = { size: size * u, weight: REGULAR};
  // Padding and gaps grow with the text, so big keys keep the same proportions as small ones
  const pad = 0.9 * size * u;
  const labGap = 0.55 * size * u;
  const widths = keys.map(([cap, label]) => [
    typeWidth(cap, capO) + pad,
    typeWidth(label, labO),
  ]);
  const gap = 1.8 * size * u;
  const total =
    widths.reduce((s, [a, b]) => s + a + labGap + b, 0) + gap * (keys.length - 1);
  let x = cx - total / 2;
  const h = size * 1.8 * u;
  keys.forEach(([cap, label], i) => {
    const [cw, lw] = widths[i];
    noFill();
    stroke(255, 220);
    strokeWeight(max(1.5, 0.08 * size * u));
    rect(x, y - h / 2, cw, h, 0.25 * size * u);
    type(cap, x + cw / 2, y, { ...capO, align: "center" });
    type(label, x + cw + labGap, y, labO);
    x += cw + labGap + lw + gap;
  });
}

function drawDefinition(y, u) {
  DEFINITION.forEach((str, i) =>
    heading(str, y + i * 0.045, T.S, u, { color: TEXT.secondary }),
  );
}

// Largest rectangle with the given proportions, centred in a box (no cropping or stretching)
function fitBox(w, h, cx, cy, maxW, maxH) {
  const s = min(maxW / w, maxH / h);
  return { x: cx - (w * s) / 2, y: cy - (h * s) / 2, w: w * s, h: h * s, s };
}

// How blurred the photo is `ms` after it appears: 1 = fully blurred, 0 = clear
function blurAt(ms) {
  return max(0, 1 - ms / CLEAR_MS);
}

// Draws c into (x, y, w, h) with the game's blur. The visitor's screen and the AI's input both
// use this, so they see the same photo. `scale` = device pixels per drawing unit.
function drawBlurred(ctx, c, x, y, w, h, amount, scale = 1) {
  const px = amount * max(w, h) * 0.06;
  if (px < 0.5) {
    ctx.drawImage(c, x, y, w, h);
  } else if ("filter" in ctx) {
    ctx.filter = `blur(${px * scale}px)`;
    ctx.drawImage(c, x, y, w, h);
    ctx.filter = "none";
  } else {
    // Browsers without canvas blur: shrink, then enlarge smoothly
    const t = document.createElement("canvas");
    t.width = max(2, round(w / px));
    t.height = max(2, round(h / px));
    t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
    ctx.drawImage(t, x, y, w, h);
  }
}

// The photo as the visitor sees it at this blur, on the same dark background
function blurredCopy(c, amount) {
  if (amount <= 0) return c;
  const out = document.createElement("canvas");
  out.width = c.width;
  out.height = c.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = css(BG);
  ctx.fillRect(0, 0, out.width, out.height);
  drawBlurred(ctx, c, 0, 0, out.width, out.height, amount);
  return out;
}

// Draws a photo canvas in `view`; amount 1 = fully blurred, 0 = clear
function drawPhoto(c, amount) {
  const { x, y, w, h } = view;
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  drawBlurred(ctx, c, x, y, w, h, amount, pixelDensity());
  ctx.restore();
}

function drawStart(u, now) {
  drawBackdropPhoto(now);
  view = { x: 0, y: 0, w: width, h: height, s: 1 };
  stroke(255, 120);
  strokeWeight(max(1.5, 0.2 * u));
  drawBrackets(2 * u, 2 * u, width - 4 * u, height - 4 * u, 5 * u);

  // Hierarchy: question (big) -> one line of rules -> what counts as a human -> start prompt.
  // The H / N keys are shown on the countdown screen.
  heading("Spot the Human · You vs AI", 0.22, T.S, u, {
    weight: BOLD,
    color: "rgba(255,255,255,0.6)",
  });
  heading("Can you spot a human better than AI?", 0.35, T.L, u, {
    weight: BOLD,
    glow: 1.5 * u,
  });
  heading(`${PHOTOS_PER_ROUND} photos. Same rules for you and AI: be right, be fast.`, 0.445, T.M, u, {
    color: TEXT.secondary,
  });

  DEFINITION_SHORT.forEach((l, i) =>
    heading(l, 0.58 + i * 0.045, T.S, u, { color: TEXT.secondary }),
  );

  // The only all-capitals text in the UI
  const ready = state !== "LOADING";
  const info = now < toast.until ? toast.text : loadError || (ready ? "" : "Loading models...");
  heading(info || "PRESS ANY KEY TO START", 0.8, T.M, u, {
    weight: BOLD,
    spacing: info ? 0 : 0.3 * u,
    color: `rgba(255,255,255,${info ? 1 : 0.75 + 0.25 * sin(now / 600)})`,
  });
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

// Between the start screen and the first photo: the two answer keys, then 3, 2, 1
function drawCountdown(u, now) {
  stageTag("1/3 Spot", u);
  heading("Is there a human in the photo?", 0.18, T.L, u, { weight: BOLD });
  heading("Photos start blurred. Can you spot the human faster than AI?", 0.265, T.M, u, {
    color: TEXT.secondary,
  });
  drawCountNumber(u, now, COUNTDOWN_MS, 0.52);
  drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.8, u);
}

// Big countdown number; each one starts bright and fades a little during its second
function drawCountNumber(u, now, total, y) {
  const t = now - stageStart;
  const n = max(1, ceil((total - t) / 1000));
  const f = (t % 1000) / 1000;
  heading(str(n), y, T.L, u, {
    font: MONO,
    weight: BOLD,
    color: `rgba(255,255,255,${1 - 0.6 * f})`,
    glow: 2 * u,
  });
}

// Between SPOT and BECOME: the rules, what the colours mean, then 10 ... 1
function drawBecomeIntro(u, now) {
  stageTag("2/3 Become", u);
  heading("Now be the human the AI misses.", 0.15, T.L, u, { weight: BOLD });
  const rules = [
    "Stay in the camera's view. Walking out doesn't count.",
    "Hide, cover, twist or disguise yourself until the frame turns green.",
    `Green: press Space to save the moment (up to ${WALL_MAX} photos). Enter to finish.`,
  ];
  rules.forEach((l, i) =>
    heading(l, 0.27 + i * 0.06, T.M, u, { color: TEXT.secondary }),
  );
  drawLegend(u, height * 0.5);
  drawCountNumber(u, now, BECOME_INTRO_MS, 0.72);
  heading(`You have ${BECOME_MS / 1000} seconds.`, 0.86, T.S, u, {
    font: MONO,
    color: "rgba(255,255,255,0.6)",
  });
}

// One row: colour swatch + what it means in BECOME
function drawLegend(u, y) {
  const items = [
    [STATES.DETECTED.accent, "AI sees you"],
    [STATES.UNSURE.accent, "Unsure"],
    [STATES.UNDETECTED.accent, "Fooled"],
    [STATES.LOADING.accent, "Nobody there"],
  ];
  const o = { size: T.S * u, weight: BOLD };
  const sw = 1.4 * u;
  const inner = 0.9 * u;
  const gap = 3.5 * u;
  const widths = items.map(([, l]) => sw + inner + typeWidth(l, o));
  let x = width / 2 - (widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1)) / 2;
  items.forEach(([c, l], i) => {
    noStroke();
    fill(...c);
    rect(x, y - sw / 2, sw, sw, 0.2 * u);
    type(l, x + sw + inner, y, { ...o, color: css(c) });
    x += widths[i] + gap;
  });
}

function drawSpot(u, now) {
  const q = game.q;
  const shown = q.phase === "reveal";
  stageTag("1/3 Spot", u);
  type(`Photo ${game.index + 1}/${game.photos.length}`, width - 3 * u, height * 0.05, {
    size: T.S * u,
    align: "right",
    color: TEXT.secondary,
  });
  heading(
    shown ? reaction(q) : "Is there a human in this photo?",
    0.09,
    T.L,
    u,
    shown ? { weight: BOLD } : {},
  );

  const c = q.photo.canvas;
  if (q.phase === "load" || !c) {
    heading("Loading photo...", 0.45, T.M, u, { font: MONO });
    view = fitBox(4, 3, width / 2, height * 0.46, 44 * u, height * 0.6);
  } else {
    view = fitBox(c.width, c.height, width / 2, height * 0.46, 44 * u, height * 0.6);
    drawPhoto(c, shown ? 0 : blurAt(now - q.start));
  }
  drawFrame(u);

  // Both columns: the same two groups, no labels. Group 1: choice + time. Group 2: score
  // (+ speed bonus). After the reveal they turn green (right) or red (wrong).
  const cols = { w: 24 * u, y: height * 0.46 };
  const list = (answer, ms, pts) => [
    [says(answer), secs(ms)],
    shown
      ? [
          pts.total > 0 ? `Correct +${RIGHT_POINTS}` : `Wrong ${pts.total}`,
          ...(pts.bonus > 0 ? [`+${pts.bonus} speed`] : []),
        ]
      : [],
  ];
  const tint = (right) => (shown ? css(right ? GOOD : BAD) : "#fff");
  drawPlayer("You", 3 * u, cols, str(game.you), u,
    q.answer ? list(q.answer, q.time, q.you) : [], tint(q.youRight));
  // AI (right): nothing while the visitor decides (an early "answered" would give the answer
  // away). Only if the visitor has answered and the AI is still looking: "Thinking...".
  drawPlayer("AI", width - 3 * u - cols.w, cols, str(game.ai), u,
    shown ? list(q.ai, q.aiMs, q.aiPts) : q.phase === "wait" ? [["Thinking..."]] : [],
    tint(q.aiRight));

  if (shown) {
    // The answer itself is plain white: the colour already says whether you were right
    heading(`Correct answer: ${says(q.photo.answer)}`, 0.815, T.M, u, { weight: BOLD });
    // Why the AI answered as it did (explains, doesn't score)
    heading(
      `AI confidence when it answered: ${floor(q.score * 100)}% human (${round(AI_HUMAN * 100)}% or more = human)`,
      0.862,
      T.S,
      u,
      { font: MONO, color: TEXT.secondary },
    );
    drawKeys([["Space", "Next photo"]], width / 2, height * 0.93, u);
  } else if (q.phase !== "wait") {
    // Hidden once answered: the visitor's choice can't change any more
    drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.9, u);
  }
}

// One side column in SPOT: name, points and the current photo's result.
// `groups` is a list of line groups (choice + time, then score + speed), drawn evenly spaced.
function drawPlayer(name, x, { w, y }, score, u, groups, color = "#fff") {
  type(name, x, y - 11.5 * u, { weight: BOLD, size: T.M * u });
  type(score, x, y - 6.5 * u, { weight: BOLD, size: T.L * u });
  type("Points", x, y - 2.8 * u, { size: T.S * u, color: TEXT.secondary });
  // Every line the same distance apart: choice, time, score, speed
  const LINE = 3.4 * u;
  groups.flat().forEach((l, i) =>
    type(l, x, y + 2 * u + i * LINE, { weight: REGULAR, size: T.M * u, color }),
  );
}

function drawResult(u) {
  stageTag("1/3 Spot", u);
  const n = game.results.length;
  heading(`You ${game.you} : AI ${game.ai}`, 0.13, T.L, u, {
    font: MONO,
    weight: BOLD,
    glow: u,
  });
  // Where the points came from: accuracy and speed, for both players
  const right = (key) => game.results.filter((q) => q[key]).length;
  const avg = (key) => secs(game.results.reduce((s, q) => s + q[key], 0) / n);
  heading(
    `Correct: you ${right("youRight")}/${n}, AI ${right("aiRight")}/${n}.  ` +
      `Average time: you ${avg("time")}, AI ${avg("aiMs")}`,
    0.215,
    T.S,
    u,
    { color: TEXT.secondary },
  );
  const groups = [
    ["Only you right", game.results.filter((q) => q.youRight && !q.aiRight)],
    ["Only AI right", game.results.filter((q) => q.aiRight && !q.youRight)],
    ["Same result", game.results.filter((q) => q.youRight === q.aiRight)],
  ];
  const colW = 28 * u;
  const gap = 4 * u;
  const x0 = (width - colW * 3 - gap * 2) / 2;
  groups.forEach(([label, list], i) => {
    const x = x0 + i * (colW + gap);
    type(`${label}: ${list.length}`, x, height * 0.3, {
      size: T.M * u,
      weight: BOLD,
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
      type("None", x, height * 0.38, {
        size: T.S * u,
        color: TEXT.secondary,
      });
  });
  // Links SPOT to BECOME; the rules follow on the next screen
  heading("Next: be the human the AI misses.", 0.8, T.M, u, { weight: BOLD });
  drawKeys([["Any key", "Continue"]], width / 2, height * 0.9, u);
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
  drawFrame(u);

  // Flash after a capture
  const flash = 1 - (now - lastCapture) / FLASH_MS;
  if (flash > 0) {
    noStroke();
    fill(255, 230 * flash);
    rect(view.x, view.y, view.w, view.h);
  }

  // Hierarchy: status (big, coloured) -> video -> confidence -> everything else.
  // The rules were on the intro screen, so there is no instruction line here.
  stageTag("2/3 Become", u);
  const left = max(0, ceil((BECOME_MS - (now - stageStart)) / 1000));
  type(`Time ${left}`, width - 3 * u, height * 0.05, {
    size: T.M * u,
    weight: BOLD,
    align: "right",
    color: left <= 10 ? css(BAD) : "rgba(255,255,255,0.85)",
  });
  heading(becomeLabel(), 0.11, T.L, u, {
    weight: BOLD,
    color: css(accent),
    glow: 2 * u,
  });

  drawStats(u);
  drawFigurePanel(u);

  // Prompt over the lower part of the video
  const full = wall.length >= WALL_MAX;
  const cooling = now - lastCapture < COOLDOWN_MS;
  let lines = null;
  if (!camOn) lines = ["Camera not available", "Allow camera access"];
  else if (cooling) lines = ["Photo saved to your wall!"];
  else if (full) lines = ["Your wall is full. Press Enter."];
  else if (isFooled()) lines = ["You're here, but the AI can't see you!", "Press Space to save this moment."];
  else if (emptyFrame() && seenOnce)
    lines = ["You left the frame.", "That doesn't fool the AI. Stay in view."];
  else if (now < notYetUntil) lines = ["Not yet: stay in view and get green."];
  else if (!seenOnce) lines = ["Step into the zone."];
  if (lines) {
    const lh = 4.2 * u;
    const bh = lh * lines.length + 2 * u;
    const by = view.y + view.h - bh;
    noStroke();
    fill(...BG, 225);
    rect(view.x, by, view.w, bh);
    lines.forEach((l, i) => {
      const o = { font: HEAD, weight: BOLD };
      type(l, width / 2, by + u + lh * (i + 0.5), {
        ...o,
        size: fitType(l, T.M * u, view.w * 0.94, o),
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
      "Space",
      ["Save when", "green"],
      canSave
        ? css(STATES.UNDETECTED.accent, 0.8 + 0.2 * sin(now / 300))
        : "rgba(255,255,255,0.4)",
    ],
    ["Enter", ["Finish"], "rgba(255,255,255,0.86)"],
  ];
  // Same column as drawStats
  const x = view.x + view.w + 5 * u;
  const colW = min(view.x - 8 * u, 22 * u);

  // Size S always; in narrow panels the label wraps onto two lines instead of shrinking
  const k = u;
  const size = T.S * u;
  const boxW = () => typeWidth("Space", { size, weight: BOLD }) + 1.6 * k;
  const rowW = (str) => boxW() + k + typeWidth(str, { size });
  const wrap = rowW("Save when green") > colW;
  const boxH = 2.6 * k;
  // Centre the capital letters on the box, not the font's line box
  const ctx = drawingContext;
  ctx.save();
  ctx.font = `${BOLD} ${size}px ${MONO}`;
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
    rect(x, y - boxH / 2, boxW(), boxH, 0.5 * k);
    type(cap, x + 0.8 * k, y + dy, { size, weight: BOLD, color });
    lines.forEach((l, i) =>
      type(l, x + boxW() + k, y + dy + (i - (lines.length - 1) / 2) * 2 * k, {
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
    size: T.M * u,
    weight: BOLD,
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
  stageTag("3/3 Contribute", u);
  heading("Here are the moments you fooled the AI.", 0.14, T.L, u, { weight: BOLD });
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
  type(`Photo ${reviewAt + 1}/${wall.length}`, width - 3 * u, height * 0.05, {
    size: T.S * u,
    align: "right",
    color: TEXT.secondary,
  });
}

function drawConsent(u) {
  stageTag("3/3 Contribute", u);
  drawCaptured(u, 0.42, 0.52);
  heading("Add this photo to the archive?", 0.76, T.L, u, { weight: BOLD });
  heading("Future visitors will see it as a question.", 0.835, T.M, u, { color: TEXT.secondary });
  drawKeys(
    [["Y", "Yes, add it"], ["N", "No, discard it"]],
    width / 2,
    height * 0.92,
    u,
  );
}

function drawLabel(u) {
  stageTag("3/3 Contribute", u);
  heading("Is there a human in this photo?", 0.13, T.L, u, {
    weight: BOLD,
  });
  drawCaptured(u, 0.45, 0.46);
  drawDefinition(0.76, u);
  drawKeys([["H", "Human"], ["N", "No human"]], width / 2, height * 0.92, u);
}

function drawMessage(u) {
  heading(message.big, 0.45, T.L, u, { weight: BOLD, glow: 1.5 * u });
  if (message.small) heading(message.small, 0.54, T.M, u, { color: TEXT.secondary });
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

    const tag = "Human " + round(p.score * 100) + "%";
    const opts = { size: T.S * u, weight: BOLD };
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
  const labelOpts = { weight: REGULAR, size: T.S * u, color: TEXT.secondary };
  const label = (str, lx, ly) => type(str, lx, ly, labelOpts);
  const numOpts = { size: T.L * u, weight: BOLD, color: TEXT.primary };

  // Confidence
  const lx = x - gap - colW;
  label("Human confidence", lx, cy - 5 * u);
  type(`${round(topScore * 100)}%`, lx, cy, numOpts);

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
  type("100", lx + colW, by + 2.2 * u, { ...labelOpts, align: "right" });

  const rx = x + w + gap;

  // What COCO-SSD thinks it sees (aligned with the confidence label on the left)
  label("AI thinks you are", rx, cy - 5 * u);
  const rows = thinks.length
    ? thinks.map((t) => `${t.name[0].toUpperCase() + t.name.slice(1)} ${round(t.score * 100)}%`)
    : ["Nothing"];
  rows.forEach((row, i) => {
    // First guess at M, the rest at S
    type(row, rx, cy + (i ? 1.4 + i * 2.6 : 0) * u, {
      weight: i ? REGULAR : BOLD,
      size: (i ? T.S : T.M) * u,
      color: i ? TEXT.secondary : TEXT.primary,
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
  const textOpts = { size: T.S * u, weight: REGULAR };
  const col1 = typeWidth("Hands", textOpts) + 2.5 * u;
  const listW = col1 + 1.6 * u + typeWidth("Hidden", textOpts);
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
    type(part.label, lx, y, { ...textOpts, color: c });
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
    type(on ? "Seen" : "Hidden", mx + 1.15 * u, y, { ...textOpts, color: c });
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

function typeWidth(str, { font = MONO, size, weight = REGULAR, spacing = 0 }) {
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
    weight = REGULAR,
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
