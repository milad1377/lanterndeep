// Lanterndeep — The Cartographer's Maze.
//
// You are a mapmaker with a lantern, charting a maze that no one has drawn.
// Race the ghost cartographer, who already knows the shortest route: find the
// brass key, gather lantern oil to push back the dark, collect map fragments
// to fill in your chart, and reach the glowing exit door in fewer moves —
// and less time — than the ghost. The map fills in as you explore; every
// wrong turn is ground the ghost gains on you.

import { generateMaze, placePickups, DIRECTIONS } from "./maze-generator.js";
import { shortestPath, winningRoute, createGhost, advanceGhost, ghostPosition, ghostTrail, remainingDistance } from "./ghost-racer.js";
import { makeSeededRandom, cellHash } from "./seeded-random.js";
import { createLanternAudio } from "./lantern-audio.js";

const W = 1280, H = 720;
const MAZE_BOX = { x: 24, y: 92, w: 884, h: 604 };
const SIDE = { x: 928, y: 92, w: 328, h: 604 };
const DIFFICULTIES = [
  { name: "Apprentice", ghostMul: 0.72, sightBonus: 0.7, blurb: "slow ghost, bright lantern" },
  { name: "Cartographer", ghostMul: 1.0, sightBonus: 0, blurb: "the intended race" },
  { name: "Master", ghostMul: 1.28, sightBonus: -0.5, blurb: "fast ghost, thin light" },
];
const params = new URLSearchParams(location.search);
const audio = createLanternAudio();
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const game = {
  mode: "start", level: clampLevel(params.get("level")),
  seed: params.get("seed") || "lanterndeep-1",
  difficulty: DIFFICULTIES[1], maze: null, pickups: [], keyCell: null,
  route: [], par: 0, ghost: null, ghostAnnounced: false,
  player: null, facing: "right", moves: 0, elapsed: 0, timerRunning: false,
  explored: new Set(), visitedTrail: [], hasKey: false,
  oilCollected: 0, fragmentsCollected: 0, oilBoostUntil: -1,
  hintPath: [], hintUntil: -1, message: "", messageUntil: 0,
  walkQueue: [], held: [], buttons: [], stars: 0, finalStats: null,
  totalStars: loadTotalStars(), shake: 0,
};

function clampLevel(value) {
  const n = parseInt(value || "1", 10);
  return Number.isFinite(n) && n >= 1 && n <= 99 ? n : 1;
}
function loadTotalStars() {
  try { return parseInt(localStorage.getItem("lanterndeep-stars") || "0", 10) || 0; } catch { return 0; }
}
function saveTotalStars() {
  try { localStorage.setItem("lanterndeep-stars", String(game.totalStars)); } catch { /* offline file play */ }
}
function cellKey(x, y) { return x + "," + y; }
function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
function sightRadius() {
  const boost = game.elapsed < game.oilBoostUntil ? 1.7 : 0;
  return game.maze.shape.sight + game.difficulty.sightBonus + boost;
}

// ---------------------------------------------------------------- level setup
function startLevel(level, seed) {
  game.level = level; game.seed = seed;
  game.maze = generateMaze(level, seed);
  // Place pickups against the plain start->exit route, then find the key and
  // recompute the true winning route (via the key) and par from it.
  const plainRoute = shortestPath(game.maze, game.maze.start, game.maze.exit);
  game.pickups = placePickups(game.maze, plainRoute, makeSeededRandom(seed + ":loot:" + level));
  const keyPickup = game.pickups.find((p) => p.kind === "key");
  game.keyCell = keyPickup ? { x: keyPickup.x, y: keyPickup.y } : null;
  game.route = winningRoute(game.maze, game.keyCell);
  game.par = Math.max(1, game.route.length - 1);
  // Race progress is measured leg by leg (to the key, then to the exit),
  // matching the ghost's own route fraction.
  game.legToKey = game.keyCell
    ? Math.max(1, shortestPath(game.maze, game.maze.start, game.keyCell).length - 1) : 0;
  game.legToExit = Math.max(1, shortestPath(
    game.maze, game.keyCell || game.maze.start, game.maze.exit).length - 1);
  game.ghost = createGhost(game.route, game.maze.shape.ghostSpeed * game.difficulty.ghostMul, 2.5);
  game.ghostAnnounced = false;
  game.player = {
    x: game.maze.start.x, y: game.maze.start.y,
    px: game.maze.start.x, py: game.maze.start.y,
    fromX: game.maze.start.x, fromY: game.maze.start.y, toX: game.maze.start.x, toY: game.maze.start.y,
    t: 1, moving: false,
  };
  game.facing = "right"; game.moves = 0; game.elapsed = 0; game.timerRunning = false;
  game.explored = new Set(); game.visitedTrail = [cellKey(game.player.x, game.player.y)];
  game.hasKey = !game.keyCell; game.oilCollected = 0; game.fragmentsCollected = 0;
  game.oilBoostUntil = -1; game.hintPath = []; game.walkQueue = []; game.held = [];
  game.finalStats = null; game.stars = 0;
  revealAround(game.player.x, game.player.y, sightRadius());
}

function revealAround(cx, cy, radius) {
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (game.maze.at(x, y) && Math.hypot(x - cx, y - cy) <= radius) game.explored.add(cellKey(x, y));
    }
  }
}
function exploredPercent() {
  return Math.round((game.explored.size / (game.maze.cols * game.maze.rows)) * 100);
}

// ------------------------------------------------------------------- movement
function directionNamed(name) { return DIRECTIONS.find((d) => d.name === name); }

function tryStep(name) {
  const p = game.player;
  if (p.moving || game.mode !== "playing") return false;
  const d = directionNamed(name);
  game.facing = name;
  const cell = game.maze.at(p.x, p.y);
  if (cell[d.wall]) { audio.bump(); game.shake = 3; return false; }
  const nx = p.x + d.dx, ny = p.y + d.dy;
  if (nx === game.maze.exit.x && ny === game.maze.exit.y && !game.hasKey) {
    audio.locked();
    showMessage("🔒 The exit door is locked — find the brass key first!");
    game.shake = 4;
    return false;
  }
  p.fromX = p.x; p.fromY = p.y; p.toX = nx; p.toY = ny; p.t = 0; p.moving = true;
  game.moves++;
  game.timerRunning = true;
  audio.step();
  return true;
}

function arriveAtCell() {
  const p = game.player;
  p.x = p.toX; p.y = p.toY; p.px = p.x; p.py = p.y; p.moving = false;
  game.visitedTrail.push(cellKey(p.x, p.y));
  revealAround(p.x, p.y, sightRadius());
  collectPickupAt(p.x, p.y);
  if (p.x === game.maze.exit.x && p.y === game.maze.exit.y) finishLevel();
}

function collectPickupAt(x, y) {
  const pickup = game.pickups.find((q) => !q.taken && q.x === x && q.y === y);
  if (!pickup) return;
  pickup.taken = true;
  if (pickup.kind === "key") {
    game.hasKey = true; audio.key();
    showMessage("🗝 Brass key found — the exit door will open!");
  } else if (pickup.kind === "oil") {
    game.oilCollected++; game.oilBoostUntil = game.elapsed + 14; audio.oil();
    revealAround(x, y, sightRadius());
    showMessage("🪔 Lantern oil — your light burns brighter for 14s");
  } else if (pickup.kind === "fragment") {
    game.fragmentsCollected++; audio.fragment();
    revealAround(x, y, 5.5);
    if (game.fragmentsCollected >= 3) {
      for (const c of game.maze.cells) game.explored.add(cellKey(c.x, c.y));
      showMessage("🗺 Map complete — every passage is charted!");
    } else {
      showMessage("🗺 Map fragment " + game.fragmentsCollected + "/3 — the chart fills in");
    }
  }
}

function showMessage(text) {
  game.message = text;
  game.messageUntil = performance.now() + 3400;
}

function useHint() {
  if (game.mode !== "playing") return;
  const target = game.keyCell && !game.hasKey ? game.keyCell : game.maze.exit;
  game.hintPath = shortestPath(game.maze, game.player, target);
  game.hintUntil = game.elapsed + 4;
  game.elapsed += 5; // the ghost does not wait while you consult the chart
  audio.hint();
  showMessage("✦ Hint traced (+5s) — follow the amber dots");
}

function finishLevel() {
  game.mode = "won";
  game.message = "";
  const beatGhost = !game.ghost.done;
  const efficient = game.moves <= Math.ceil(game.par * 1.35);
  game.stars = 1 + (efficient ? 1 : 0) + (beatGhost ? 1 : 0);
  game.finalStats = {
    time: game.elapsed, moves: game.moves, par: game.par,
    ghostTime: game.ghost.grace + (game.route.length - 1) / game.ghost.speed,
    beatGhost, efficient, explored: exploredPercent(),
    oil: game.oilCollected, fragments: game.fragmentsCollected,
  };
  game.totalStars += game.stars; saveTotalStars();
  audio.win();
}

// ---------------------------------------------------------------------- input
const KEY_DIRS = {
  ArrowUp: "up", KeyW: "up", ArrowRight: "right", KeyD: "right",
  ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left",
};
window.addEventListener("keydown", (event) => {
  audio.unlock();
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    const name = KEY_DIRS[event.code];
    if (!game.held.includes(name)) game.held.push(name);
    if (game.mode === "playing") { game.walkQueue = []; tryStep(name); }
  } else if (event.code === "Space" || event.code === "Enter") {
    event.preventDefault();
    if (game.mode === "start") beginRun();
    else if (game.mode === "won") nextLevel();
  } else if (event.code === "KeyR") restartLevel();
  else if (event.code === "KeyH") useHint();
  else if (event.code === "KeyM") showMessage(audio.toggleMute() ? "🔇 Sound off" : "🔊 Sound on");
  else if (event.code === "KeyP" || event.code === "Escape") togglePause();
});
window.addEventListener("keyup", (event) => {
  const name = KEY_DIRS[event.code];
  if (name) game.held = game.held.filter((h) => h !== name);
});

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: (event.clientX - rect.left) * (W / rect.width), y: (event.clientY - rect.top) * (H / rect.height) };
}
canvas.addEventListener("pointerdown", (event) => {
  audio.unlock();
  const pt = canvasPoint(event);
  const button = game.buttons.find((b) => pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h);
  if (button) { button.action(); return; }
  if (game.mode !== "playing") return;
  const cell = pixelToCell(pt.x, pt.y);
  if (cell) walkToCell(cell); // mouse / touch: click a passage and walk there
});
let swipeStart = null;
canvas.addEventListener("touchstart", (e) => { swipeStart = e.touches[0]; }, { passive: true });
canvas.addEventListener("touchend", (e) => {
  if (!swipeStart || game.mode !== "playing") return;
  const t = e.changedTouches[0];
  const dx = t.clientX - swipeStart.clientX, dy = t.clientY - swipeStart.clientY;
  if (Math.hypot(dx, dy) > 24) tryStep(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
  swipeStart = null;
}, { passive: true });
document.querySelectorAll("#touchpad button").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); tryStep(btn.dataset.dir); });
});

function walkToCell(target) {
  // Click-to-walk follows the shortest open route, one honest step at a time;
  // a locked exit still stops you at the door.
  const path = shortestPath(game.maze, game.player, target);
  game.walkQueue = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x, dy = path[i].y - path[i - 1].y;
    game.walkQueue.push(DIRECTIONS.find((d) => d.dx === dx && d.dy === dy).name);
  }
}

function beginRun() { game.mode = "playing"; showMessage(game.keyCell ? "Find the 🗝 brass key, then reach the glowing EXIT" : "Reach the glowing EXIT — beat the ghost!"); }
function restartLevel() { const m = game.mode; startLevel(game.level, game.seed); game.mode = m === "start" ? "start" : "playing"; }
function nextLevel() { startLevel(game.level + 1, game.seed); game.mode = "playing"; showMessage("Level " + game.level + " — " + game.maze.shape.name); }
function togglePause() {
  if (game.mode === "playing") game.mode = "paused";
  else if (game.mode === "paused") game.mode = "playing";
}

// ------------------------------------------------------------------ geometry
function mazeGeometry() {
  const cell = Math.min(MAZE_BOX.w / game.maze.cols, MAZE_BOX.h / game.maze.rows);
  const w = cell * game.maze.cols, h = cell * game.maze.rows;
  return { cell, x: MAZE_BOX.x + (MAZE_BOX.w - w) / 2, y: MAZE_BOX.y + (MAZE_BOX.h - h) / 2, w, h };
}
function cellCenter(geo, cx, cy) {
  return { x: geo.x + (cx + 0.5) * geo.cell, y: geo.y + (cy + 0.5) * geo.cell };
}
function pixelToCell(px, py) {
  const geo = mazeGeometry();
  const x = Math.floor((px - geo.x) / geo.cell), y = Math.floor((py - geo.y) / geo.cell);
  return game.maze.at(x, y) ? { x, y } : null;
}

// ------------------------------------------------------------------- drawing
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(x, y, w, h, fill = "rgba(7,38,49,0.92)") {
  roundRect(x, y, w, h, 16); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = "rgba(255,196,86,0.35)"; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size, color = "#f3e5c3", align = "left", weight = "700", font = "Georgia, serif") {
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.font = weight + " " + size + "px " + font;
  ctx.fillText(str, x, y);
}

function drawBackdrop(now) {
  const grad = ctx.createRadialGradient(460, 380, 80, 640, 360, 900);
  grad.addColorStop(0, "#0c3a49"); grad.addColorStop(0.55, "#062430"); grad.addColorStop(1, "#03141b");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // drifting dust motes in the lantern light
  ctx.fillStyle = "rgba(255,214,140,0.5)";
  for (let i = 0; i < 42; i++) {
    const x = (cellHash(i, 3) * W + now * 0.008 * (1 + cellHash(i, 5))) % W;
    const y = (cellHash(i, 7) * H + Math.sin(now / 1600 + i) * 9 + H) % H;
    ctx.globalAlpha = 0.12 + cellHash(i, 11) * 0.3;
    ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTopHud() {
  panel(24, 16, 1232, 62, "rgba(5,30,40,0.94)");
  text("🏮 LANTERNDEEP", 44, 38, 25, "#ffd98a");
  text("Level " + game.level + " · " + game.maze.shape.name, 44, 62, 14, "#9fd4d8", "left", "400");
  const stats = [
    ["⏱ TIME", formatTime(game.elapsed)],
    ["👣 MOVES", String(game.moves)],
    ["◎ PAR", String(game.par)],
    ["🗝 KEY", game.keyCell ? (game.hasKey ? "FOUND" : "missing") : "—"],
    ["🪔 OIL", String(game.oilCollected)],
    ["🗺 MAP", exploredPercent() + "%"],
    ["★ STARS", String(game.totalStars)],
  ];
  stats.forEach(([label, value], i) => {
    const x = 420 + i * 118;
    text(label, x, 34, 13, "#8fc3c9", "center", "700", "system-ui, sans-serif");
    text(value, x, 59, 23, label.includes("KEY") && value === "missing" ? "#ff9d7a" : "#fff3d6", "center", "800", "system-ui, sans-serif");
  });
}

function isVisibleCell(x, y) {
  return Math.hypot(x - game.player.px, y - game.player.py) <= sightRadius();
}

function drawMazeWorld(now) {
  const geo = mazeGeometry();
  panel(MAZE_BOX.x - 6, MAZE_BOX.y - 6, MAZE_BOX.w + 12, MAZE_BOX.h + 12, "rgba(4,24,32,0.9)");
  ctx.save();
  if (game.shake > 0) ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
  drawFloorTiles(geo);
  drawVisitedTrail(geo);
  drawHintPath(geo, now);
  drawGhostTrail(geo);
  drawPickups(geo, now);
  drawExitDoor(geo, now);
  drawWalls(geo);
  drawFogOfWar(geo);
  drawGhostFigure(geo, now);
  drawCartographer(geo, now);
  ctx.restore();
}

function drawFloorTiles(geo) {
  for (const cell of game.maze.cells) {
    const explored = game.explored.has(cellKey(cell.x, cell.y));
    const visible = isVisibleCell(cell.x, cell.y);
    const x = geo.x + cell.x * geo.cell, y = geo.y + cell.y * geo.cell;
    if (!explored) ctx.fillStyle = "#081f29";
    else if (visible) ctx.fillStyle = (cell.x + cell.y) % 2 ? "#1a6478" : "#175a6d";
    else ctx.fillStyle = (cell.x + cell.y) % 2 ? "#124656" : "#0f3e4e";
    ctx.fillRect(x, y, geo.cell + 0.5, geo.cell + 0.5);
    if (explored && cellHash(cell.x, cell.y, 4) > 0.72) {
      ctx.fillStyle = "rgba(255,220,160,0.10)";
      ctx.beginPath();
      ctx.arc(x + geo.cell * (0.25 + cellHash(cell.x, cell.y, 6) * 0.5),
              y + geo.cell * (0.25 + cellHash(cell.x, cell.y, 8) * 0.5), geo.cell * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawVisitedTrail(geo) {
  ctx.fillStyle = "rgba(255,190,80,0.55)";
  for (const key of new Set(game.visitedTrail)) {
    const [x, y] = key.split(",").map(Number);
    const c = cellCenter(geo, x, y);
    ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(2, geo.cell * 0.07), 0, Math.PI * 2); ctx.fill();
  }
}

function drawHintPath(geo, now) {
  if (game.elapsed > game.hintUntil || !game.hintPath.length) return;
  ctx.fillStyle = "rgba(255,214,110," + (0.55 + Math.sin(now / 140) * 0.3) + ")";
  for (const cell of game.hintPath.slice(1)) {
    const c = cellCenter(geo, cell.x, cell.y);
    ctx.beginPath(); ctx.arc(c.x, c.y, geo.cell * 0.13, 0, Math.PI * 2); ctx.fill();
  }
}

function drawGhostTrail(geo) {
  ctx.fillStyle = "rgba(140,235,255,0.5)";
  for (const cell of ghostTrail(game.ghost)) {
    const c = cellCenter(geo, cell.x, cell.y);
    ctx.beginPath(); ctx.arc(c.x, c.y + geo.cell * 0.18, Math.max(1.6, geo.cell * 0.055), 0, Math.PI * 2); ctx.fill();
  }
}

function drawWalls(geo) {
  const t = Math.max(3, geo.cell * 0.20);
  for (const cell of game.maze.cells) {
    const explored = game.explored.has(cellKey(cell.x, cell.y));
    const visible = isVisibleCell(cell.x, cell.y);
    const x = geo.x + cell.x * geo.cell, y = geo.y + cell.y * geo.cell;
    ctx.fillStyle = !explored ? "rgba(130,190,200,0.30)" : visible ? "#278096" : "#1a5568";
    if (cell.north) ctx.fillRect(x - t / 2, y - t / 2, geo.cell + t, t);
    if (cell.west) ctx.fillRect(x - t / 2, y - t / 2, t, geo.cell + t);
    if (cell.y === game.maze.rows - 1 && cell.south) ctx.fillRect(x - t / 2, y + geo.cell - t / 2, geo.cell + t, t);
    if (cell.x === game.maze.cols - 1 && cell.east) ctx.fillRect(x + geo.cell - t / 2, y - t / 2, t, geo.cell + t);
    if (explored) { // amber cap-light on explored wall tops
      ctx.fillStyle = visible ? "rgba(255,196,86,0.5)" : "rgba(255,196,86,0.18)";
      if (cell.north) ctx.fillRect(x - t / 2, y - t / 2, geo.cell + t, Math.max(1.5, t * 0.28));
      if (cell.west) ctx.fillRect(x - t / 2, y - t / 2, Math.max(1.5, t * 0.28), geo.cell + t);
    }
  }
}

function drawPickups(geo, now) {
  for (const pickup of game.pickups) {
    if (pickup.taken) continue;
    const explored = game.explored.has(cellKey(pickup.x, pickup.y));
    if (!explored && pickup.kind !== "key") continue;
    const c = cellCenter(geo, pickup.x, pickup.y);
    const bob = Math.sin(now / 320 + pickup.x + pickup.y) * geo.cell * 0.05;
    const s = geo.cell;
    ctx.save(); ctx.translate(c.x, c.y + bob);
    if (!explored) ctx.globalAlpha = 0.35; // a distant glint for the key
    if (pickup.kind === "key") {
      ctx.strokeStyle = "#ffd34d"; ctx.lineWidth = Math.max(2.5, s * 0.09);
      ctx.beginPath(); ctx.arc(-s * 0.13, -s * 0.1, s * 0.16, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.02, 0); ctx.lineTo(s * 0.3, s * 0.3);
      ctx.moveTo(s * 0.18, s * 0.18); ctx.lineTo(s * 0.3, s * 0.12);
      ctx.moveTo(s * 0.26, s * 0.26); ctx.lineTo(s * 0.38, s * 0.2); ctx.stroke();
    } else if (pickup.kind === "oil") {
      ctx.fillStyle = "#ff9d2e";
      ctx.beginPath(); ctx.moveTo(0, -s * 0.3);
      ctx.quadraticCurveTo(s * 0.24, s * 0.02, s * 0.17, s * 0.18);
      ctx.quadraticCurveTo(0, s * 0.34, -s * 0.17, s * 0.18);
      ctx.quadraticCurveTo(-s * 0.24, s * 0.02, 0, -s * 0.3); ctx.fill();
      ctx.fillStyle = "#fff0c0";
      ctx.beginPath(); ctx.arc(-s * 0.05, s * 0.1, s * 0.055, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = "#e8d5a8"; ctx.strokeStyle = "#a67c3d"; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-s * 0.24, -s * 0.2); ctx.lineTo(s * 0.05, -s * 0.3); ctx.lineTo(s * 0.26, -s * 0.12);
      ctx.lineTo(s * 0.2, s * 0.26); ctx.lineTo(-s * 0.08, s * 0.18); ctx.lineTo(-s * 0.26, s * 0.28);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#7a5a28"; ctx.beginPath();
      ctx.moveTo(-s * 0.15, -s * 0.05); ctx.quadraticCurveTo(0, -s * 0.18, s * 0.14, 0);
      ctx.quadraticCurveTo(0, s * 0.12, -s * 0.12, s * 0.14); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawExitDoor(geo, now) {
  const c = cellCenter(geo, game.maze.exit.x, game.maze.exit.y);
  const s = geo.cell, pulse = 0.75 + Math.sin(now / 300) * 0.25;
  const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, s * 1.9);
  glow.addColorStop(0, "rgba(255,190,70," + 0.55 * pulse + ")");
  glow.addColorStop(1, "rgba(255,190,70,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(c.x, c.y, s * 1.9, 0, Math.PI * 2); ctx.fill();
  // arched door
  ctx.fillStyle = game.hasKey ? "#ffb63e" : "#8a6a3a";
  ctx.beginPath();
  ctx.moveTo(c.x - s * 0.3, c.y + s * 0.38);
  ctx.lineTo(c.x - s * 0.3, c.y - s * 0.08);
  ctx.arc(c.x, c.y - s * 0.08, s * 0.3, Math.PI, 0);
  ctx.lineTo(c.x + s * 0.3, c.y + s * 0.38);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = game.hasKey ? "#ffe9b0" : "#5e4a2c";
  ctx.beginPath();
  ctx.moveTo(c.x - s * 0.19, c.y + s * 0.38);
  ctx.lineTo(c.x - s * 0.19, c.y - s * 0.08);
  ctx.arc(c.x, c.y - s * 0.08, s * 0.19, Math.PI, 0);
  ctx.lineTo(c.x + s * 0.19, c.y + s * 0.38);
  ctx.closePath(); ctx.fill();
  const labelY = game.maze.exit.y === 0 ? c.y + s * 0.66 : c.y - s * 0.62;
  text(game.hasKey ? "EXIT ★" : "EXIT 🔒", c.x, labelY, Math.max(11, s * 0.34), "#ffd98a", "center", "800", "system-ui, sans-serif");
}

function drawFigure(cx, cy, s, cloak, hood, face, alpha, now, lantern) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(cx, cy);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.ellipse(0, s * 0.4, s * 0.3, s * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.42);
  ctx.quadraticCurveTo(s * 0.34, -s * 0.1, s * 0.3, s * 0.4);
  ctx.quadraticCurveTo(0, s * 0.3, -s * 0.3, s * 0.4);
  ctx.quadraticCurveTo(-s * 0.34, -s * 0.1, 0, -s * 0.42);
  ctx.fill();
  ctx.fillStyle = hood;
  ctx.beginPath(); ctx.arc(0, -s * 0.24, s * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = face;
  ctx.beginPath(); ctx.arc(0, -s * 0.2, s * 0.155, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#20303a";
  ctx.beginPath(); ctx.arc(-s * 0.055, -s * 0.21, s * 0.028, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.055, -s * 0.21, s * 0.028, 0, Math.PI * 2); ctx.fill();
  if (lantern) {
    const lx = s * 0.36, ly = s * 0.08 + Math.sin(now / 240) * s * 0.03;
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, s * 0.85);
    glow.addColorStop(0, "rgba(255,205,90,0.9)"); glow.addColorStop(1, "rgba(255,205,90,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, ly, s * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3a2c18"; ctx.fillRect(lx - s * 0.09, ly - s * 0.13, s * 0.18, s * 0.26);
    ctx.fillStyle = "#ffcf6e"; ctx.fillRect(lx - s * 0.06, ly - s * 0.09, s * 0.12, s * 0.18);
  }
  ctx.restore();
}

function drawCartographer(geo, now) {
  const c = cellCenter(geo, game.player.px, game.player.py);
  const bob = game.player.moving ? Math.abs(Math.sin(now / 90)) * geo.cell * 0.05 : 0;
  drawFigure(c.x, c.y - bob, geo.cell * 1.05, "#0f6f6a", "#0a4f52", "#ffd9b0", 1, now, true);
}

function drawGhostFigure(geo, now) {
  if (!game.timerRunning && game.mode !== "won") return;
  const pos = ghostPosition(game.ghost);
  const c = cellCenter(geo, pos.x, pos.y);
  drawFigure(c.x, c.y + Math.sin(now / 420) * geo.cell * 0.05, geo.cell * 1.0,
             "rgba(150,225,245,0.75)", "rgba(190,240,255,0.85)", "rgba(235,252,255,0.95)", 0.72, now, false);
  text("GHOST", c.x, c.y - geo.cell * 0.62, Math.max(10, geo.cell * 0.3), "#aee9ff", "center", "800", "system-ui, sans-serif");
}

function drawFogOfWar(geo) {
  const c = cellCenter(geo, game.player.px, game.player.py);
  const radius = sightRadius() * geo.cell;
  const fog = ctx.createRadialGradient(c.x, c.y, radius * 0.35, c.x, c.y, radius * 1.55);
  fog.addColorStop(0, "rgba(2,12,18,0)");
  fog.addColorStop(0.62, "rgba(2,12,18,0.10)");
  fog.addColorStop(1, "rgba(2,10,16,0.42)");
  ctx.fillStyle = fog;
  ctx.fillRect(MAZE_BOX.x, MAZE_BOX.y, MAZE_BOX.w, MAZE_BOX.h);
  // warm lantern pool around the player
  const warm = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, radius * 0.95);
  warm.addColorStop(0, "rgba(255,190,80,0.20)");
  warm.addColorStop(1, "rgba(255,190,80,0)");
  ctx.fillStyle = warm;
  ctx.beginPath(); ctx.arc(c.x, c.y, radius * 0.95, 0, Math.PI * 2); ctx.fill();
}

// -------------------------------------------------------------------- sidebar
function drawSidebar(now) {
  panel(SIDE.x, SIDE.y, SIDE.w, SIDE.h);
  text("🗺 YOUR MAP", SIDE.x + 20, SIDE.y + 28, 21, "#ffd98a");
  text("fills in as you explore · " + exploredPercent() + "% charted", SIDE.x + 20, SIDE.y + 52, 14, "#9fd4d8", "left", "400");
  drawMinimapThatFills(SIDE.x + 18, SIDE.y + 66, SIDE.w - 36, 196);
  drawRaceBars(SIDE.x + 20, SIDE.y + 292, SIDE.w - 40);
  drawLegend(SIDE.x + 20, SIDE.y + 418);
  drawSideButtons(SIDE.x + 20, SIDE.y + 516, SIDE.w - 40);
}

function drawMinimapThatFills(x, y, w, h) {
  roundRect(x, y, w, h, 10); ctx.fillStyle = "#04161f"; ctx.fill();
  ctx.strokeStyle = "rgba(159,212,216,0.35)"; ctx.stroke();
  const cell = Math.min(w / game.maze.cols, h / game.maze.rows);
  const ox = x + (w - cell * game.maze.cols) / 2, oy = y + (h - cell * game.maze.rows) / 2;
  for (const c of game.maze.cells) {
    if (!game.explored.has(cellKey(c.x, c.y))) continue;
    ctx.fillStyle = "#1b6a7d";
    ctx.fillRect(ox + c.x * cell, oy + c.y * cell, cell + 0.5, cell + 0.5);
    ctx.fillStyle = "#d9b96a";
    if (c.north) ctx.fillRect(ox + c.x * cell, oy + c.y * cell, cell, Math.max(1, cell * 0.16));
    if (c.west) ctx.fillRect(ox + c.x * cell, oy + c.y * cell, Math.max(1, cell * 0.16), cell);
  }
  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(ox + (cx + 0.5) * cell, oy + (cy + 0.5) * cell, r, 0, Math.PI * 2); ctx.fill();
  };
  if (game.keyCell && !game.hasKey && game.explored.has(cellKey(game.keyCell.x, game.keyCell.y))) {
    dot(game.keyCell.x, game.keyCell.y, "#ffd34d", Math.max(3, cell * 0.34));
  }
  dot(game.maze.exit.x, game.maze.exit.y, "#ffb63e", Math.max(3.5, cell * 0.4));
  text("★", ox + (game.maze.exit.x + 0.5) * cell, oy + (game.maze.exit.y + 0.5) * cell, Math.max(9, cell * 0.8), "#5e3c00", "center", "800", "system-ui, sans-serif");
  if (game.timerRunning || game.mode === "won") {
    const gp = ghostPosition(game.ghost);
    dot(gp.x, gp.y, "#8ce7ff", Math.max(3, cell * 0.32));
  }
  dot(game.player.px, game.player.py, "#fff3d6", Math.max(3.5, cell * 0.38));
  ctx.strokeStyle = "#ffb63e"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ox + (game.player.px + 0.5) * cell, oy + (game.player.py + 0.5) * cell, Math.max(5, cell * 0.55), 0, Math.PI * 2); ctx.stroke();
}

function playerProgress() {
  if (game.mode === "won") return 1;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  if (game.keyCell && !game.hasKey) {
    const remaining = Math.max(0, shortestPath(game.maze, game.player, game.keyCell).length - 1);
    return clamp01(1 - remaining / game.legToKey) * (game.legToKey / game.par);
  }
  const remaining = remainingDistance(game.maze, game.player, game.keyCell, game.hasKey);
  const keyShare = game.keyCell ? game.legToKey / game.par : 0;
  return keyShare + clamp01(1 - remaining / game.legToExit) * (1 - keyShare);
}

function drawRaceBars(x, y, w) {
  text("🏁 RACE THE GHOST", x, y, 19, "#ffd98a");
  const rows = [
    ["YOU", playerProgress(), "#ffb63e"],
    ["GHOST", game.ghost.progress, "#8ce7ff"],
  ];
  rows.forEach(([label, progress, color], i) => {
    const by = y + 26 + i * 34;
    text(label, x, by + 8, 14, color, "left", "800", "system-ui, sans-serif");
    roundRect(x + 62, by, w - 118, 16, 8); ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fill();
    if (progress > 0) {
      roundRect(x + 62, by, Math.max(16, (w - 118) * progress), 16, 8);
      ctx.fillStyle = color; ctx.fill();
    }
    text(Math.round(progress * 100) + "%", x + w, by + 8, 15, "#fff3d6", "right", "800", "system-ui, sans-serif");
  });
  const note = game.ghost.done && game.mode === "playing"
    ? "The ghost reached the exit — finish for ★, then rematch!"
    : "Beat the ghost + stay near par for ★★★";
  text(note, x, y + 102, 13.5, "#9fd4d8", "left", "400");
}

function drawLegend(x, y) {
  const lines = [
    ["🗝", "Brass key opens the exit door"],
    ["🪔", "Lantern oil: brighter light, 14s"],
    ["🗺", "Map fragments chart the dark"],
    ["👻", "Ghost walks the shortest route"],
  ];
  lines.forEach(([icon, label], i) => {
    text(icon, x + 4, y + i * 27, 17, "#fff3d6");
    text(label, x + 36, y + i * 27, 15, "#d8ecec", "left", "400");
  });
}

function addButton(x, y, w, h, label, action, primary = false, size = 16) {
  roundRect(x, y, w, h, 12);
  ctx.fillStyle = primary ? "#ffb63e" : "rgba(20,80,96,0.9)";
  ctx.fill();
  ctx.strokeStyle = primary ? "#ffe1a0" : "rgba(255,196,86,0.45)"; ctx.lineWidth = 1.5; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, size, primary ? "#4a2f00" : "#ffe9bd", "center", "800", "system-ui, sans-serif");
  game.buttons.push({ x, y, w, h, action });
}

function drawSideButtons(x, y, w) {
  const bw = (w - 10) / 2;
  addButton(x, y, bw, 38, game.mode === "paused" ? "▶ Resume" : "⏸ Pause (P)", togglePause, false, 15);
  addButton(x + bw + 10, y, bw, 38, "↻ Restart (R)", restartLevel, false, 15);
  addButton(x, y + 48, bw, 38, "✦ Hint +5s (H)", useHint, false, 15);
  addButton(x + bw + 10, y + 48, bw, 38, audio.muted ? "🔇 Muted (M)" : "🔊 Sound (M)",
            () => showMessage(audio.toggleMute() ? "🔇 Sound off" : "🔊 Sound on"), false, 15);
}

// -------------------------------------------------------------------- screens
function drawStartScreen() {
  ctx.fillStyle = "rgba(3,16,22,0.55)"; ctx.fillRect(0, 0, W, H);
  panel(150, 118, 640, 500, "rgba(6,34,45,0.96)");
  text("🏮 LANTERNDEEP", 470, 172, 52, "#ffd98a", "center");
  text("The Cartographer's Maze", 470, 214, 26, "#9fd4d8", "center", "400");
  const lines = [
    "Chart a maze no one has drawn. Your map fills in as you explore.",
    "🗝  Find the brass key, then reach the glowing EXIT door.",
    "👻  Race the ghost cartographer — it walks the shortest route.",
    "🪔  Lantern oil brightens your light · 🗺 fragments chart the dark.",
    "⏱  Timed and counted: beat par (" + game.par + " moves) for ★★★.",
  ];
  lines.forEach((line, i) => text(line, 470, 262 + i * 34, 18, "#eef3df", "center", "400"));
  DIFFICULTIES.forEach((d, i) => {
    const x = 196 + i * 192;
    addButton(x, 448, 180, 52, d.name, () => { game.difficulty = d; startLevel(game.level, game.seed); },
              game.difficulty === d, 17);
    text(d.blurb, x + 90, 518, 12.5, "#9fd4d8", "center", "400");
  });
  addButton(330, 540, 280, 56, "▶  START MAPPING", beginRun, true, 21);
  text("Arrows / WASD or click a passage · swipe on touch · H hint · P pause",
       470, 602, 14, "#8fc3c9", "center", "400");
}

function drawWinScreen() {
  const s = game.finalStats;
  if (!s) return;
  ctx.fillStyle = "rgba(3,16,22,0.5)"; ctx.fillRect(0, 0, W, H);
  panel(190, 128, 560, 470, "rgba(6,34,45,0.97)");
  text("★ EXIT REACHED ★", 470, 182, 42, "#ffd98a", "center");
  text("Level " + game.level + " · " + game.maze.shape.name + " charted", 470, 222, 19, "#9fd4d8", "center", "400");
  text("★".repeat(game.stars) + "☆".repeat(3 - game.stars), 470, 272, 54, "#ffb63e", "center");
  const rows = [
    ["⏱ Your time", formatTime(s.time), "ghost " + formatTime(s.ghostTime) + (s.beatGhost ? " — beaten! 👻" : "")],
    ["👣 Your moves", String(s.moves), "par " + s.par + (s.efficient ? " — efficient!" : "")],
    ["🗺 Map charted", s.explored + "%", "🪔 oil " + s.oil + " · fragments " + s.fragments + "/3"],
  ];
  rows.forEach(([label, value, note], i) => {
    const y = 330 + i * 44;
    text(label, 258, y, 19, "#d8ecec");
    text(value, 470, y, 24, "#fff3d6", "center", "800", "system-ui, sans-serif");
    text(note, 540, y, 16, "#9fd4d8", "left", "400");
  });
  addButton(258, 478, 200, 54, "↻ Replay", () => { startLevel(game.level, game.seed); game.mode = "playing"; }, false, 18);
  addButton(482, 478, 210, 54, "Next level ▶", nextLevel, true, 19);
  text("Bigger maze, faster ghost, thinner light…", 470, 562, 15, "#8fc3c9", "center", "400");
}

function drawMessageToast() {
  if (!game.message || performance.now() > game.messageUntil) return;
  ctx.font = "700 18px system-ui, sans-serif";
  const w = Math.min(840, ctx.measureText(game.message).width + 44);
  panel(466 - w / 2, 642, w, 42, "rgba(8,44,56,0.95)");
  text(game.message, 466, 664, 18, "#ffe9bd", "center", "700", "system-ui, sans-serif");
}

// ------------------------------------------------------------------ main loop
let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (game.mode === "playing") {
    if (game.timerRunning) {
      game.elapsed += dt;
      const wasDone = game.ghost.done;
      advanceGhost(game.ghost, game.elapsed);
      if (game.ghost.done && !wasDone && !game.ghostAnnounced) {
        game.ghostAnnounced = true; audio.ghostFinishes();
        showMessage("👻 The ghost reached the exit — finish the chart!");
      }
    }
    updatePlayerMotion(dt);
  }
  game.shake = Math.max(0, game.shake - dt * 14);
  draw(now);
  requestAnimationFrame(tick);
}

function updatePlayerMotion(dt) {
  const p = game.player;
  if (p.moving) {
    p.t += dt * 6.5;
    const t = Math.min(1, p.t);
    const ease = t * t * (3 - 2 * t);
    p.px = p.fromX + (p.toX - p.fromX) * ease;
    p.py = p.fromY + (p.toY - p.fromY) * ease;
    revealAround(Math.round(p.px), Math.round(p.py), sightRadius());
    if (p.t >= 1) arriveAtCell();
  }
  if (!p.moving && game.mode === "playing") {
    if (game.walkQueue.length) {
      if (!tryStep(game.walkQueue[0])) game.walkQueue = [];
      else game.walkQueue.shift();
    } else if (game.held.length) {
      tryStep(game.held[game.held.length - 1]);
    }
  }
}

function draw(now) {
  game.buttons = [];
  drawBackdrop(now);
  drawMazeWorld(now);
  drawSidebar(now);
  drawTopHud();
  if (game.mode === "start") drawStartScreen();
  if (game.mode === "won") drawWinScreen();
  if (game.mode === "paused") {
    ctx.fillStyle = "rgba(3,16,22,0.55)"; ctx.fillRect(0, 0, W, H);
    text("⏸ PAUSED", 466, 360, 48, "#ffd98a", "center");
    text("Press P to resume", 466, 408, 20, "#d8ecec", "center", "400");
  }
  drawMessageToast();
}

// ------------------------------------------------------- screenshot staging
// ?shot=cover|start|deep|win stages a real mid-run state (the player is walked
// along the true route, the map really fills) so screenshots show the game
// itself. ?seed= and ?level= make any maze reproducible.
function stageShot(name) {
  if (name === "start") { startLevel(2, game.seed); game.mode = "start"; return; }
  if (name === "deep") { startLevel(4, game.seed); walkRouteFraction(0.58, 9); return; }
  if (name === "win") {
    startLevel(2, game.seed);
    walkRouteFraction(1, 7);
    game.player.x = game.maze.exit.x; game.player.y = game.maze.exit.y;
    game.player.px = game.player.x; game.player.py = game.player.y;
    game.hasKey = true;
    finishLevel();
    return;
  }
  startLevel(2, game.seed); // cover: mid-race, key found, map half charted
  walkRouteFraction(0.46, 6);
}

function walkRouteFraction(fraction, extraMoves) {
  const steps = Math.floor((game.route.length - 1) * fraction);
  game.mode = "playing"; game.timerRunning = true;
  for (let i = 0; i <= steps; i++) {
    const cell = game.route[i];
    game.visitedTrail.push(cellKey(cell.x, cell.y));
    revealAround(cell.x, cell.y, sightRadius() + 0.4);
    const pickup = game.pickups.find((q) => !q.taken && q.x === cell.x && q.y === cell.y);
    if (pickup) {
      pickup.taken = true;
      if (pickup.kind === "key") game.hasKey = true;
      if (pickup.kind === "oil") { game.oilCollected++; game.oilBoostUntil = 9999; }
      if (pickup.kind === "fragment") { game.fragmentsCollected++; revealAround(cell.x, cell.y, 5.5); }
    }
  }
  // chart a couple of side passages too, as a real explorer would
  for (let i = 4; i < steps; i += 7) {
    const cell = game.route[i];
    revealAround(cell.x + 2, cell.y - 1, 2.6);
    revealAround(cell.x - 2, cell.y + 1, 2.6);
  }
  const here = game.route[steps];
  game.player.x = here.x; game.player.y = here.y;
  game.player.px = here.x; game.player.py = here.y;
  game.player.fromX = here.x; game.player.fromY = here.y;
  game.player.toX = here.x; game.player.toY = here.y; game.player.moving = false;
  game.moves = steps + extraMoves;
  game.elapsed = steps / game.ghost.speed * 0.84 + 2.5;
  advanceGhost(game.ghost, game.elapsed);
  if (!game.hasKey && fraction > 0.3) {
    // staged cover should read clearly: key already in hand
    const keyPickup = game.pickups.find((q) => q.kind === "key");
    if (keyPickup) keyPickup.taken = true;
    game.hasKey = true;
  }
  if (game.oilCollected === 0) { game.oilCollected = 1; game.oilBoostUntil = game.elapsed + 9; }
  if (game.fragmentsCollected === 0) game.fragmentsCollected = 1;
  showMessage(game.keyCell && game.hasKey ? "🗝 Key in hand — race the ghost to the EXIT!" : "Race the ghost to the EXIT!");
}

// ----------------------------------------------------------------------- boot
startLevel(game.level, game.seed);
if (params.get("shot")) stageShot(params.get("shot"));
else if (params.get("play")) game.mode = "playing";
draw(performance.now());
requestAnimationFrame(tick);

// Small public snapshot for play-testing and curious cartographers.
window.Lanterndeep = {
  snapshot() {
    return {
      mode: game.mode, level: game.level, seed: game.seed,
      player: { x: game.player.x, y: game.player.y },
      exit: { ...game.maze.exit }, key: game.keyCell, hasKey: game.hasKey,
      moves: game.moves, par: game.par, elapsed: game.elapsed,
      exploredPercent: exploredPercent(), ghostProgress: game.ghost.progress,
      route: game.route.map((c) => ({ ...c })), stars: game.stars,
    };
  },
};
