"use strict";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });

const ui = {
  shell: document.querySelector(".game-shell"),
  scoreText: document.getElementById("scoreText"),
  pauseButton: document.getElementById("pauseButton"),
  menu: document.getElementById("menuScreen"),
  pause: document.getElementById("pauseScreen"),
  over: document.getElementById("gameOverScreen"),
  play: document.getElementById("playButton"),
  resume: document.getElementById("resumeButton"),
  restart: document.getElementById("restartButton"),
  restartPause: document.getElementById("restartFromPauseButton"),
  menuBtn: document.getElementById("menuButton"),
  menuPause: document.getElementById("menuFromPauseButton"),
  revive: document.getElementById("reviveButton"),
  daily: document.getElementById("dailyButton"),
  challenge: document.getElementById("challengeButton"),
  missions: document.getElementById("missionsButton"),
  bestMenu: document.getElementById("menuBestScore"),
  finalScore: document.getElementById("finalScore"),
  bestOver: document.getElementById("gameOverBest"),
  comboOver: document.getElementById("gameOverCombo"),
  skins: document.getElementById("skinStrip"),
  combo: document.getElementById("comboPop"),
  toast: document.getElementById("toast"),
  reward: document.getElementById("rewardPopup"),
  rewardTitle: document.getElementById("rewardTitle"),
  rewardText: document.getElementById("rewardText")
};

const SAVE_KEY = "zigzagRushSaveV2";
const TAU = Math.PI * 2;
const isMobile = matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

const skins = [
  { id: "solar", name: "Solar", colors: ["#ffd15c", "#ff7a29"], unlock: 0 },
  { id: "plasma", name: "Plasma", colors: ["#29f3ff", "#4b7cff"], unlock: 120 },
  { id: "nova", name: "Nova", colors: ["#ff5cf4", "#9b5cff"], unlock: 260 },
  { id: "toxic", name: "Toxic", colors: ["#c5ff3d", "#38ff9c"], unlock: 480 },
  { id: "ruby", name: "Ruby", colors: ["#ff416c", "#ff9d43"], unlock: 760 }
];

const quality = {
  level: isMobile ? 0.72 : 1,
  renderDpr: 1,
  maxParticles: isMobile ? 120 : 260,
  bgCount: isMobile ? 24 : 60,
  glow: !isMobile,
  gridEvery: isMobile ? 2 : 1,
  fpsSamples: [],
  lowFpsTime: 0
};

const cfg = {
  tileLength: 78,
  tileHalf: 32,
  ahead: isMobile ? 44 : 62,
  behind: 10,
  startSpeed: 218,
  maxSpeed: 500,
  speedGain: 5.5,
  scoreRate: 12,
  comboWindow: 1.05
};

let save = loadSave();
let w = 0, h = 0, cx = 0, cy = 0, cameraX = 0, cameraY = 0;
let state = "menu";
let last = 0;
let score = 0, shownScore = 0, best = save.bestScore || 0;
let combo = 0, maxCombo = 0, reviveUsed = false;
let scoreTick = 0, turnTick = 0, time = 0, shake = 0;
let path = [], particles = [], bg = [];

const player = { x: 0, y: 8, dir: 1, radius: 12, speed: cfg.startSpeed, alive: true, glow: 0 };

const Ads = {
  async showRewarded(reason) {
    console.info("[Ad placeholder] rewarded:", reason);
    await wait(450);
    return true;
  },
  async showInterstitial(reason) {
    console.info("[Ad placeholder] interstitial:", reason);
    await wait(160);
    return true;
  }
};

const audio = {
  ctx: null,
  ensure() {
    if (this.ctx) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) this.ctx = new AudioContext();
  },
  beep(type) {
    this.ensure();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const p = { tap: [680, .026, .04], score: [930, .018, .03], fail: [120, .12, .12], reward: [540, .09, .08] }[type] || [640, .02, .04];
    o.type = type === "fail" ? "sawtooth" : "triangle";
    o.frequency.value = p[0];
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(p[1], now + .004);
    g.gain.exponentialRampToValueAtTime(.0001, now + p[2]);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + p[2] + .01);
  }
};

function loadSave() {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY)) || { bestScore: 0, selectedSkin: "solar", unlocked: ["solar"] };
  } catch {
    return { bestScore: 0, selectedSkin: "solar", unlocked: ["solar"] };
  }
}

function writeSave() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
}

function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function resize() {
  w = innerWidth;
  h = innerHeight;
  cx = w * .5;
  cy = h * .47;
  const nativeDpr = Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 1.75);
  quality.renderDpr = Math.max(.75, nativeDpr * quality.level);
  canvas.width = Math.floor(w * quality.renderDpr);
  canvas.height = Math.floor(h * quality.renderDpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  ctx.setTransform(quality.renderDpr, 0, 0, quality.renderDpr, 0, 0);
  player.radius = clamp(Math.min(w, h) * .026, 9, 15);
  cfg.tileHalf = clamp(w * .074, 26, 42);
  cfg.tileLength = clamp(w * .18, 66, 90);
  seedBg();
}

function seedBg() {
  bg = Array.from({ length: quality.bgCount }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 1.6 + .5,
    s: Math.random() * 13 + 5,
    a: Math.random() * .28 + .07,
    hue: Math.random() > .5 ? 190 : 280
  }));
}

function createPath() {
  path = [{ x: 0, y: 0, dir: 1, len: cfg.tileLength, pulse: Math.random() * TAU }];
  while (path.length < cfg.ahead) addTile(path[path.length - 1]);
}

function addTile(prev) {
  const chance = .35 + clamp(score / 900, 0, 1) * .18;
  const dir = Math.random() < chance ? -prev.dir : prev.dir;
  const len = cfg.tileLength * (.92 + Math.random() * .2);
  path.push({ x: prev.x + prev.dir * prev.len, y: prev.y + prev.len, dir, len, pulse: Math.random() * TAU });
}

function reset(fromRevive = false) {
  score = fromRevive ? Math.max(0, score - 8) : 0;
  shownScore = score;
  combo = fromRevive ? Math.max(0, combo - 2) : 0;
  maxCombo = fromRevive ? maxCombo : 0;
  scoreTick = 0;
  turnTick = 0;
  player.x = 0;
  player.y = 8;
  player.dir = 1;
  player.speed = cfg.startSpeed + (fromRevive ? 35 : 0);
  player.alive = true;
  player.glow = 0;
  cameraX = player.x;
  cameraY = player.y;
  particles.length = 0;
  reviveUsed = fromRevive;
  createPath();
  setState("playing");
  updateScore(true);
}

function setState(next) {
  state = next;
  document.body.classList.toggle("is-playing", next === "playing");
  ui.menu.classList.toggle("active", next === "menu");
  ui.pause.classList.toggle("active", next === "paused");
  ui.over.classList.toggle("active", next === "gameover");
  ui.pauseButton.style.display = next === "playing" ? "grid" : "none";
}

function turn() {
  if (state === "menu") return reset(false);
  if (state !== "playing") return;
  player.dir *= -1;
  player.glow = 1;
  combo = turnTick < cfg.comboWindow ? combo + 1 : 1;
  maxCombo = Math.max(maxCombo, combo);
  turnTick = 0;
  score += Math.min(6, Math.floor(combo / 4));
  burst(isMobile ? 6 : 14, "#ffd15c");
  showCombo();
  audio.beep("tap");
}

function update(dt) {
  time += dt;
  updateQuality(dt);
  updateBg(dt);
  if (state !== "playing") {
    updateParticles(dt);
    return;
  }

  player.speed = clamp(player.speed + cfg.speedGain * dt, cfg.startSpeed, cfg.maxSpeed);
  const move = player.speed * dt;
  player.x += player.dir * move;
  player.y += move;
  player.glow = Math.max(0, player.glow - dt * 3.4);
  turnTick += dt;
  scoreTick += dt;
  if (scoreTick > .085) {
    score += Math.max(1, Math.floor(scoreTick * cfg.scoreRate * (1 + clamp((player.speed - cfg.startSpeed) / 390, 0, .55))));
    scoreTick = 0;
  }

  const follow = 1 - Math.pow(.0008, dt);
  cameraX += (player.x - cameraX) * follow;
  cameraY += (player.y - cameraY) * follow;

  while (path.length && path[0].y + path[0].len < player.y - cfg.tileLength * cfg.behind) path.shift();
  while (path.length < cfg.ahead) addTile(path[path.length - 1]);

  emitTrail(dt);
  updateParticles(dt);
  updateScore();
  if (!onPath()) fail();
}

function updateQuality(dt) {
  if (!isMobile || state !== "playing") return;
  const fps = 1 / Math.max(dt, .001);
  quality.lowFpsTime = fps < 48 ? quality.lowFpsTime + dt : Math.max(0, quality.lowFpsTime - dt);
  if (quality.lowFpsTime > 1.2 && quality.level > .55) {
    quality.level -= .08;
    quality.maxParticles = Math.max(70, quality.maxParticles - 25);
    quality.bgCount = Math.max(14, quality.bgCount - 4);
    quality.glow = false;
    quality.lowFpsTime = 0;
    resize();
  }
}

function updateBg(dt) {
  for (const p of bg) {
    p.y -= p.s * dt;
    if (p.y < -10) {
      p.y = h + 10;
      p.x = Math.random() * w;
    }
  }
  shake = Math.max(0, shake - dt * 12);
}

function emitTrail(dt) {
  const amount = isMobile ? 1 : Math.min(4, Math.ceil(dt * 80));
  const skin = getSkin();
  for (let i = 0; i < amount; i++) {
    particles.push({
      x: player.x - player.dir * player.radius * (.4 + Math.random() * .65),
      y: player.y - player.radius * (.4 + Math.random() * .65),
      vx: -player.dir * (24 + Math.random() * 46),
      vy: -40 - Math.random() * 45,
      r: Math.random() * 3 + 2,
      life: .34 + Math.random() * .18,
      max: .52,
      color: Math.random() > .45 ? skin.colors[0] : skin.colors[1]
    });
  }
}

function burst(count, color) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const s = 55 + Math.random() * 145;
    particles.push({ x: player.x, y: player.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: Math.random() * 3.5 + 2, life: .32 + Math.random() * .24, max: .56, color });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= .982;
    p.vy *= .982;
    if (p.life <= 0) particles.splice(i, 1);
  }
  if (particles.length > quality.maxParticles) particles.splice(0, particles.length - quality.maxParticles);
}

function onPath() {
  const margin = player.radius * .48;
  for (const tile of path) {
    const t = (player.y - tile.y) / tile.len;
    if (t < -.06 || t > 1.06) continue;
    const expected = tile.x + tile.dir * (player.y - tile.y);
    if (Math.abs(player.x - expected) <= cfg.tileHalf - margin) return true;
  }
  return false;
}

function fail() {
  if (state !== "playing") return;
  state = "dying";
  player.alive = false;
  shake = 1;
  ui.shell.classList.remove("shake");
  void ui.shell.offsetWidth;
  ui.shell.classList.add("shake");
  burst(isMobile ? 18 : 44, "#ff4f7d");
  audio.beep("fail");
  saveProgress();
  setTimeout(() => {
    ui.finalScore.textContent = Math.floor(score);
    ui.bestOver.textContent = best;
    ui.comboOver.textContent = `${maxCombo}x`;
    ui.revive.style.display = reviveUsed ? "none" : "block";
    setState("gameover");
    if (score >= 90 && Math.random() < .3) Ads.showInterstitial("game_over");
  }, 440);
}

function render() {
  ctx.save();
  ctx.setTransform(quality.renderDpr, 0, 0, quality.renderDpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawBackground();
  if (shake > 0) ctx.translate((Math.random() - .5) * shake * 8, (Math.random() - .5) * shake * 8);
  drawGrid();
  drawPath();
  drawParticles();
  drawPlayer();
  ctx.restore();
}

function ws(x, y) { return { x: cx + x - cameraX, y: cy + y - cameraY }; }

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#08091b");
  g.addColorStop(.58, "#060714");
  g.addColorStop(1, "#03040d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of bg) {
    ctx.globalAlpha = p.a;
    ctx.fillStyle = `hsl(${p.hue},100%,66%)`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawGrid() {
  const spacing = isMobile ? 58 : 46;
  const off = ((cameraY * .18) % spacing + spacing) % spacing;
  ctx.save();
  ctx.globalAlpha = isMobile ? .13 : .22;
  ctx.strokeStyle = "rgba(32,231,255,.18)";
  ctx.lineWidth = 1;
  for (let y = -spacing; y < h + spacing; y += spacing * quality.gridEvery) {
    ctx.beginPath();
    ctx.moveTo(0, y + off);
    ctx.lineTo(w, y + off);
    ctx.stroke();
  }
  for (let x = -spacing; x < w + spacing; x += spacing * quality.gridEvery) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPath() {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < path.length; i++) {
    const tile = path[i];
    const a = ws(tile.x, tile.y);
    const b = ws(tile.x + tile.dir * tile.len, tile.y + tile.len);
    if (b.y < -130 || a.y > h + 160) continue;

    if (quality.glow) {
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(155,92,255,.22)";
      ctx.lineWidth = cfg.tileHalf * 2.65;
      ctx.shadowColor = "#9b5cff";
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(32,231,255,.86)";
    ctx.lineWidth = cfg.tileHalf * (isMobile ? 1.88 : 1.96);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const road = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    road.addColorStop(0, "#19206a");
    road.addColorStop(.55, "#34238f");
    road.addColorStop(1, "#10194d");
    ctx.strokeStyle = road;
    ctx.lineWidth = cfg.tileHalf * 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = isMobile ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of particles) {
    const s = ws(p.x, p.y);
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (quality.glow) {
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.arc(s.x, s.y, p.r * a, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlayer() {
  if (!player.alive && state !== "dying") return;
  const s = ws(player.x, player.y);
  const skin = getSkin();
  const r = player.radius * (1 + player.glow * .14);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const aura = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, r * (isMobile ? 3.1 : 4.2));
  aura.addColorStop(0, `${skin.colors[0]}dd`);
  aura.addColorStop(.38, `${skin.colors[1]}55`);
  aura.addColorStop(1, "rgba(255,122,41,0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(s.x, s.y, r * (isMobile ? 3.1 : 4.2), 0, TAU);
  ctx.fill();

  const ball = ctx.createRadialGradient(s.x - r * .35, s.y - r * .4, 1, s.x, s.y, r);
  ball.addColorStop(0, "#fff8c9");
  ball.addColorStop(.38, skin.colors[0]);
  ball.addColorStop(1, skin.colors[1]);
  ctx.fillStyle = ball;
  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = .75;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(s.x - r * .34, s.y - r * .38, r * .25, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function updateScore(force = false) {
  shownScore += (score - shownScore) * .24;
  const value = Math.floor(force ? score : shownScore);
  if (ui.scoreText.textContent !== String(value)) {
    ui.scoreText.textContent = value;
    ui.scoreText.classList.add("bump");
    clearTimeout(updateScore.timer);
    updateScore.timer = setTimeout(() => ui.scoreText.classList.remove("bump"), 110);
  }
}

function saveProgress() {
  const rounded = Math.floor(score);
  if (rounded > best) {
    best = rounded;
    save.bestScore = best;
    unlockSkins();
    writeSave();
  }
  updateMenu();
}

function unlockSkins() {
  save.unlocked ||= ["solar"];
  for (const skin of skins) {
    if (best >= skin.unlock && !save.unlocked.includes(skin.id)) {
      save.unlocked.push(skin.id);
      showReward("Skin Unlocked", skin.name);
      audio.beep("reward");
    }
  }
}

async function revive() {
  if (reviveUsed || state !== "gameover") return;
  ui.revive.disabled = true;
  ui.revive.textContent = "Loading Ad...";
  const ok = await Ads.showRewarded("revive");
  ui.revive.disabled = false;
  ui.revive.textContent = "Watch Ad to Continue";
  ok ? reset(true) : showToast("Ad unavailable. Try again.");
}

function getSkin() { return skins.find(s => s.id === save.selectedSkin) || skins[0]; }

function renderSkins() {
  ui.skins.innerHTML = "";
  save.unlocked ||= ["solar"];
  for (const skin of skins) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "skin-button";
    b.style.setProperty("--skin", skin.colors[0]);
    b.title = save.unlocked.includes(skin.id) ? skin.name : `${skin.name} unlocks at ${skin.unlock}`;
    b.classList.toggle("locked", !save.unlocked.includes(skin.id));
    b.classList.toggle("selected", save.selectedSkin === skin.id);
    b.addEventListener("click", () => {
      if (!save.unlocked.includes(skin.id)) return showToast(`Unlocks at ${skin.unlock} best score`);
      save.selectedSkin = skin.id;
      writeSave();
      renderSkins();
      showToast(`${skin.name} equipped`);
    });
    ui.skins.appendChild(b);
  }
}

function updateMenu() {
  ui.bestMenu.textContent = best;
  renderSkins();
}

function showToast(text) {
  ui.toast.textContent = text;
  ui.toast.classList.add("show");
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => ui.toast.classList.remove("show"), 1700);
}

function showReward(title, text) {
  ui.rewardTitle.textContent = title;
  ui.rewardText.textContent = text;
  ui.reward.classList.add("show");
  clearTimeout(showReward.t);
  showReward.t = setTimeout(() => ui.reward.classList.remove("show"), 2200);
}

function showCombo() {
  if (combo < 4) return;
  ui.combo.textContent = `${combo}x`;
  ui.combo.classList.add("show");
  clearTimeout(showCombo.t);
  showCombo.t = setTimeout(() => ui.combo.classList.remove("show"), 380);
}

function dailyReward() {
  const today = new Date().toISOString().slice(0, 10);
  if (save.lastDaily === today) return showToast("Daily reward already claimed");
  save.lastDaily = today;
  save.bestScore = Math.max(save.bestScore || 0, best + 25);
  best = save.bestScore;
  unlockSkins();
  writeSave();
  updateMenu();
  showReward("Daily Reward", "+25 unlock progress");
  audio.beep("reward");
}

function loop(now) {
  const dt = Math.min(.034, (now - last) / 1000 || 0);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

function bind() {
  addEventListener("resize", resize, { passive: true });
  addEventListener("keydown", e => {
    if (["Space", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
      turn();
    }
    if (e.code === "Escape") state === "playing" ? setState("paused") : state === "paused" && resume();
  });
  canvas.addEventListener("pointerdown", e => {
    e.preventDefault();
    turn();
  }, { passive: false });
  ui.play.addEventListener("click", () => reset(false));
  ui.pauseButton.addEventListener("click", () => state === "playing" && setState("paused"));
  ui.resume.addEventListener("click", resume);
  ui.restart.addEventListener("click", () => reset(false));
  ui.restartPause.addEventListener("click", () => reset(false));
  ui.menuBtn.addEventListener("click", menu);
  ui.menuPause.addEventListener("click", menu);
  ui.revive.addEventListener("click", revive);
  ui.daily.addEventListener("click", dailyReward);
  ui.challenge.addEventListener("click", () => showReward("Challenge Mode", "Coming in a future update"));
  ui.missions.addEventListener("click", () => showReward("Missions", "Coming in a future update"));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") setState("paused");
  });
}

function resume() {
  if (state !== "paused") return;
  last = performance.now();
  setState("playing");
}

function menu() {
  setState("menu");
  updateMenu();
}

function init() {
  save.unlocked ||= ["solar"];
  save.selectedSkin ||= "solar";
  resize();
  createPath();
  updateMenu();
  setState("menu");
  bind();
  requestAnimationFrame(t => {
    last = t;
    loop(t);
  });
}

init();
