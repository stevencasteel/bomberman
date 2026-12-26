/** Top HUD band. */
import { drawKettle } from '../../../shared/art/kettle.ts';
import { BOSS, type Boss } from '../boss.ts';
import { CONFIG as C, LABELS, PALETTE as P, STAGING, type Theme } from '../config.ts';
import { FLOORS, KING_FLOOR } from '../floors.ts';
import { PICKED, type Game } from '../game.ts';
import { formatTime, ARENA_TOP, cachedGradient, cachedLayer, INK, measure, MINION_ICON, PHASE_COLORS, phaseOf, RIVAL_ICON, say, span, STAGE_ACCENT, strokeRound, vgrad, well } from './banner.ts';
import { ARENA_W, box, clamp01, disc, poly, TAU, type Ctx } from './draw.ts';
import { crossOut, crownGlyph, flameGlyph, kettleIcon, minionIcon, remoteGlyph, rivalIcon, speedGlyph } from './icons.ts';
import { resultPanelUp } from './overlays.ts';

/** Last value written per page-frame slot, so the DOM is only touched when something changed. */
const pageValues = new Map<string, string>();
const pageNodes = new Map<string, HTMLElement | null>();

function pageNode(doc: Document, selector: string) {
  let node = pageNodes.get(selector);
  if (node === undefined || (node && !node.isConnected)) {
    node = selector === 'body' ? doc.body : doc.querySelector<HTMLElement>(selector);
    pageNodes.set(selector, node);
  }
  return node;
}

/** data-<key> on the selected element (null removes it); written only when the value changes. */
function pageData(doc: Document, selector: string, key: string, value: string | null) {
  const slot = `${selector}|${key}`;
  const next = value ?? '\u0000';
  if (pageValues.get(slot) === next) return;
  const node = pageNode(doc, selector);
  if (!node) return;
  pageValues.set(slot, next);
  if (value === null) delete node.dataset[key];
  else node.dataset[key] = value;
}

/** A custom property on <body>; written only when the value changes. */
function pageVar(doc: Document, name: string, value: string) {
  if (pageValues.get(name) === value) return;
  const body = doc.body;
  if (!body) return;
  pageValues.set(name, value);
  body.style.setProperty(name, value);
}

const bind = (name: string) => `[data-bind="${name}"]`;

/**
 * Whether the page frame shows its side cabinets: a 3:2 window at least 560 px tall whose wall beside
 * the square screen (half the spare width, less the copper feed pipe) is wider than 170 px. hud.ts is
 * the single source of this rule: it writes body[data-cabinets] for style.css and lays out the canvas
 * HUD to match, so every stat has exactly one home on screen.
 */
function cabinetsFit(doc: Document) {
  const win = doc.defaultView;
  if (!win) return false;
  const w = win.innerWidth, h = win.innerHeight;
  const wall = w / 2 - Math.min(w, h) / 2 - 58;
  return h >= 560 && w >= h * 1.5 && wall > 170;
}

/**
 * HUD layout for this frame. With the cabinets up, the top band carries only the stage identity, the
 * objective and the roster or boss bar; lives, run clock and loadout live in the left cabinet and the
 * footer keeps to the controls. Without them (narrow windows) the canvas carries everything.
 */
export let cabinets = false;

/**
 * Lets the page frame (style.css, index.html) follow the run: decides whether the side cabinets fit
 * (body[data-cabinets], which also picks the canvas HUD layout), the wall warms for the furnace stage,
 * the left cabinet shows the route, lives, clock and loadout, the right cabinet's pressure gauge
 * builds as the floor is cleared and climbs with the King's phase, and the opposition cards carry
 * each enemy's health. Values go out as data attributes and custom properties, and the DOM is only
 * touched when one of them changes.
 */
function syncPageFrame(ctx: Ctx, game: Game) {
  const canvas = ctx.canvas as HTMLCanvasElement;
  const doc = canvas && 'ownerDocument' in canvas ? canvas.ownerDocument : null;
  if (!doc || !doc.body) { cabinets = false; return; }
  cabinets = cabinetsFit(doc);
  pageData(doc, 'body', 'cabinets', cabinets ? '1' : '0');
  const stage = String(game.stage);
  pageData(doc, '#game', 'stage', stage);
  pageData(doc, 'body', 'stage', stage);

  const b = game.boss;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && !!b && game.clearAge < 0 && stageAge < STAGING.bossIntro;
  const foes = game.minions.length + game.rivals.length;
  const down = game.minions.filter(m => m.dead).length + game.rivals.filter(r => r.hp <= 0).length;
  let pressure: string, level: number;
  if (game.stage === 2 && b) {
    if (b.hp <= 0) { pressure = 'cooled'; level = 0; }
    else if (intro) { pressure = 'rising'; level = 0.45; }
    else { const phase = phaseOf(b.hp); pressure = `p${phase}`; level = [0.62, 0.8, 0.95][phase - 1]; }
  } else {
    const k = foes ? down / foes : 0;
    pressure = k >= 0.5 ? 'building' : 'steady';
    level = 0.08 + 0.3 * k;
  }
  pageData(doc, '#game', 'pressure', pressure);
  pageData(doc, 'body', 'pressure', pressure);
  void level;
  // The big gauge is yours: how long you've been on the boil, and how far it would carry.
  const boil = game.dead || game.clearAge >= 0 ? 0 : game.primed ? 1 : game.pressure;
  pageVar(doc, '--pressure', boil.toFixed(2));
  pageData(doc, 'body', 'boil', game.dead || !game.ready ? '0' : String(game.boil));

  // Left cabinet: lives, clock, best, loadout.
  pageData(doc, 'body', 'lives', String(Math.max(0, Math.min(3, game.lives))));
  pageData(doc, bind('lives'), 'v', `${Math.max(0, game.lives)}/3`);
  pageData(doc, bind('time'), 'v', formatTime(game.finalTime ?? game.time));
  pageData(doc, bind('best'), 'v', game.bestTime === null ? '-:--.-' : formatTime(game.bestTime));
  // NEW BEST shows once: as the cabinet's tag until the victory panel arrives with its own sash.
  pageData(doc, 'body', 'newbest', game.newBest && game.clearAge >= 0 ? (resultPanelUp(game) ? 'panel' : '1') : '0');
  pageData(doc, bind('bombs'), 'v', `${game.echoes.length}/${game.capacity}`);
  pageData(doc, bind('fire'), 'v', String(game.reach));
  for (let n = 1; n <= KING_FLOOR; n++) pageData(doc, `.stop[data-stop="${n}"]`, 'at', n < game.floor || pressure === 'cooled' ? 'done' : n === game.floor ? 'now' : 'next');
  pageData(doc, bind('whistle'), 'v', !game.remote ? 'NONE' : game.tick >= game.whistleAt ? 'READY' : `${Math.ceil((game.whistleAt - game.tick) / 60)}`);
  pageData(doc, 'body', 'speed', String(speedLevel(game)));
  pageData(doc, 'body', 'remote', game.remote ? '1' : '0');
  // The loadout row a pickup just raised flares while its notice shows (the HUD's slots did this).
  for (const kind of ['bomb', 'fire', 'speed', 'remote']) pageData(doc, `.kit-row[data-kit="${kind}"]`, 'flare', noticeFlare(game, kind) > 0 ? '1' : null);

  // Contextual legends: the pickup legend lists what is in the arena right now (everything during
  // the opening), and each threat-key row shows only while its threat is on screen.
  const opening = isOpening(game);
  let anyPickup = false;
  for (const kind of PICKUP_KINDS) {
    const on = opening || game.pickups.some(p => p.visible && p.kind === kind);
    anyPickup ||= on;
    pageData(doc, `.pk[data-pk="${kind}"]`, 'on', on ? '1' : null);
  }
  pageData(doc, '.legend', 'on', anyPickup ? '1' : null);
  const bombsLive = game.bombs.length > 0;
  const lanes = game.stage === 2 && !!b && b.hp > 0 && !intro && (b.attack === 'charge' || b.attack === 'kick')
    && (b.state === 'telegraph' || b.state === 'rush');
  const threats = { blast: bombsLive, fuse: bombsLive && game.stage === 1, path: lanes, you: opening };
  for (const [key, on] of Object.entries(threats)) pageData(doc, `.key-row[data-key="${key}"]`, 'on', on ? '1' : null);
  pageData(doc, '.threats', 'on', Object.values(threats).some(Boolean) ? '1' : null);

  // Right cabinet: the opposition.
  if (game.stage === 1) {
    for (const id of [1, 2]) pageData(doc, bind(`rival${id}`), 'off', game.rivals.some(r => r.id === id) ? null : '1');
    for (const r of game.rivals) {
      const node = bind(`rival${r.id}`);
      const state = r.hp <= 0 ? 'down' : r.invulnerability > 0 ? 'hit' : game.rivalPockets[r.id - 1]?.active ? 'hunt' : 'wait';
      pageData(doc, node, 'hp', String(Math.max(0, Math.ceil(r.hp))));
      pageData(doc, node, 'state', state);
      pageData(doc, bind(`rival${r.id}-bombs`), 'v', String(r.capacity));
      pageData(doc, bind(`rival${r.id}-fire`), 'v', String(r.range));
    }
    pageData(doc, bind('imps'), 'v', `${game.impsLeft} LEFT`);
    for (let id = 1; id <= 6; id++) pageData(doc, `.imp[data-imp="${id - 1}"]`, 'down', game.minions.some(m => m.id === id && !m.dead) ? null : '1');
  } else if (b) {
    // The cabinet states the King's true plating at all times (the HUD bar's power-up fill is staging).
    const hp = Math.ceil(Math.max(0, b.hp));
    pageVar(doc, '--boss-hp', String(hp));
    pageData(doc, bind('bosshp'), 'v', `${hp}/${BOSS.hp}`);
    pageData(doc, bind('phase'), 'v', b.hp <= 0 ? 'DEFEATED' : intro ? 'POWERING UP' : `PHASE ${phaseOf(b.hp)}/3`);
    // The move he is winding up or carrying out lights in the cabinet's move list.
    const acting = b.hp > 0 && !intro && (b.state === 'telegraph' || b.state === 'flight' || b.state === 'rush');
    pageData(doc, 'body', 'move', acting ? b.attack : null);
  }
}

const PICKUP_KINDS = ['bomb', 'fire', 'speed', 'heart', 'remote'] as const;
/** The run's opening seconds: the cabinets teach the full pickup legend and point out the Stoker. */
const OPENING = 10;
function isOpening(game: Game) {
  return game.stage === 1 && game.clearAge < 0 && game.time < OPENING;
}

/** Speed pickups taken, as the 1..4 bar level shown in the HUD and the cabinet. */
function speedLevel(game: Game) {
  return Math.max(1, Math.min(4, Math.round((game.speed - C.speed) / 12) + 1));
}

export function bandBackground(ctx: Ctx, y: number, top: boolean, stage: 1 | 2, heat = 0) {
  const accent = STAGE_ACCENT[stage];
  ctx.fillStyle = cachedGradient(`band${y}`, () => vgrad(ctx, y, y + C.hud, top
    ? [[0, '#14222b'], [0.55, '#0d171e'], [1, '#0a1218']]
    : [[0, '#0a1218'], [0.45, '#0d171e'], [1, '#111e26']]));
  ctx.fillRect(0, y, C.size, C.hud);
  if (heat > 0) {
    // Furnace heat bleeding into the band from the arena side.
    const edge = top ? y + C.hud : y;
    ctx.globalAlpha = heat;
    ctx.fillStyle = cachedGradient(`heat${y}`, () => vgrad(ctx, top ? edge - 22 : edge, top ? edge : edge + 22, top
      ? [[0, 'rgba(255,96,36,0)'], [1, 'rgba(255,96,36,0.16)']]
      : [[0, 'rgba(255,96,36,0.16)'], [1, 'rgba(255,96,36,0)']]));
    ctx.fillRect(0, top ? edge - 22 : edge, C.size, 22);
    ctx.globalAlpha = 1;
  }
  // Fine machined grain.
  ctx.fillStyle = '#ffffff06';
  for (let gx = 0; gx < C.size; gx += 6) ctx.fillRect(gx, y + (top ? 3 : 4), 1, C.hud - 8);
  // Edge trim toward the arena.
  const edge = top ? y + C.hud - 3 : y;
  box(ctx, 0, edge, C.size, 3, '#05090c');
  box(ctx, 0, top ? edge + 1 : edge + 1, C.size, 1.5, accent);
  // Rivets in the corners.
  for (const rx of [6, C.size - 6]) for (const ry of top ? [8, 38] : [12, 41]) {
    disc(ctx, rx, y + ry, 2.2, '#04080b');
    disc(ctx, rx - 0.3, y + ry - 0.3, 1.5, '#3a4b53');
  }
}

/** Stage 2 runs hotter as the King loses pressure phases. */
export function furnaceHeat(game: Game) {
  if (game.stage !== 2 || !game.boss) return 0;
  const phase = phaseOf(Math.max(1, game.boss.hp));
  const flicker = 0.08 * Math.sin(game.time * (phase === 3 ? 9 : 3));
  return clamp01(0.45 + (phase - 1) * 0.25 + flicker);
}

function stageBadge(ctx: Ctx, x: number, y: number, stage: 1 | 2, theme: Theme, floor: number) {
  const accent = STAGE_ACCENT[stage];
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; pts.push(x + Math.cos(a) * 16.5, y + Math.sin(a) * 16.5); }
  poly(ctx, pts, INK);
  const inner: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; inner.push(x + Math.cos(a) * 14.5, y + Math.sin(a) * 14.5); }
  poly(ctx, inner, accent);
  const core: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; core.push(x + Math.cos(a) * 12.5, y + Math.sin(a) * 12.5); }
  poly(ctx, core, '#0c171e');
  say(ctx, `0${floor}`, x, y + 5, 14, theme.title, 'center', 800, 0);
}

/** Group caption on the HUD's label row. */
const CAPTION_Y = 12;
/** Every HUD group's gauge well spans this band under its caption. */
const WELL_Y = 16, WELL_H = 28, WELL_MID = WELL_Y + WELL_H / 2;

export function caption(ctx: Ctx, label: string, x: number) {
  say(ctx, label, x + 1, CAPTION_Y, 11, '#b3c7cb', 'left', 800, 1.5);
  return measure(ctx, label, 11, 800, 1.5);
}

/** Small count chip that rides on a caption ("ENEMIES [8 LEFT]"). */
function chip(ctx: Ctx, label: string, x: number, color: string, fill: string, y = 2, h = 13) {
  const w = measure(ctx, label, 11, 800, 1) + 10;
  box(ctx, x, y, w, h, fill, 3);
  strokeRound(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 3, '#ffffff14', 1);
  say(ctx, label, x + 5, y + h / 2 + 4, 11, color, 'left', 800, 1);
  return w;
}

/**
 * Cabinet-mode band rows. The band's face runs 0..45 above its 3 px edge trim; every group's well
 * spans ROW_Y..ROW_Y + ROW_H with the same 7 px above and below, and each group's caption sits
 * beside its well (vertically centered on it) instead of crowding the band's top edge.
 */
const BAND_FACE = C.hud - 3;
const ROW_Y = 7, ROW_H = BAND_FACE - 2 * ROW_Y, ROW_MID = ROW_Y + ROW_H / 2;
/** Baselines of the two-line caption block (title over a count or status) centered on the row. */
const CAP_TOP = ROW_MID - 13, CAP_LINE1 = CAP_TOP + 8.5, CAP_LINE2 = CAP_TOP + 25;

const ROSTER_SCALE = 1.12;
function enemiesGroup(ctx: Ctx, game: Game, x: number, w: number) {
  const alive = game.impsLeft + game.rivals.filter(r => r.hp > 0).length;
  const cw = caption(ctx, 'ENEMIES', x);
  chip(ctx, alive === 0 ? 'ALL DOWN' : `${alive} LEFT`, x + cw + 9, alive === 0 ? '#0c2a22' : '#f4faf7', alive === 0 ? P.notice : '#24414c');
  well(ctx, x, WELL_Y, w, WELL_H, 6);
  // Valve-imps, then piston-imps (each drawn as its arena variant), a divider, then the rivals.
  const minions = [...game.minions].sort((a, b) => (a.id % 2) - (b.id % 2) || a.id - b.id);
  const rivalPitch = 31, divider = 13, pad = 10;
  const pitch = Math.max(22, Math.min(28, (w - 2 * pad - divider - rivalPitch * game.rivals.length) / Math.max(1, minions.length)));
  const content = pitch * minions.length + divider + rivalPitch * game.rivals.length;
  let ix = x + (w - content) / 2 + pitch / 2;
  const cy = WELL_MID + 3;
  for (const m of minions) {
    ctx.save();
    ctx.translate(ix, cy);
    ctx.scale(ROSTER_SCALE, ROSTER_SCALE);
    minionIcon(ctx, 0, 0, !m.dead, game.time, m.id);
    ctx.restore();
    if (m.dead) crossOut(ctx, ix, cy - 2, 5.5);
    ix += pitch;
  }
  ix += divider / 2 - pitch / 2;
  box(ctx, ix - 0.5, WELL_Y + 5, 1, WELL_H - 10, '#24353f');
  ix += divider / 2 + rivalPitch / 2;
  for (const r of game.rivals) {
    const up = r.hp > 0;
    const hurt = up && r.invulnerability > 0 && Math.sin(game.time * 40) > 0;
    rivalIcon(ctx, ix, cy, r.id, up);
    if (hurt) strokeRound(ctx, ix - 13.5, WELL_Y + 2, 27, WELL_H - 4, 6, RIVAL_ICON[r.id === 1 ? 1 : 2].accent, 2);
    if (!up) crossOut(ctx, ix, cy - 2, 6.5);
    ix += rivalPitch;
  }
}

/**
 * Wide roster (cabinets up, the band's whole right side): one slot per enemy, grouped by kind and
 * tinted in the kind's color: valve-imps, piston-imps, then the two rivals in wider slots. A downed
 * enemy's slot goes dark and is crossed out.
 */
function rosterSlots(ctx: Ctx, game: Game, x0: number, w0: number) {
  const alive = game.impsLeft + game.rivals.filter(r => r.hp > 0).length;
  // Caption block beside the slots: ENEMIES over its count chip, centered on the row.
  say(ctx, 'ENEMIES', x0 + 1, CAP_LINE1, 11, '#b3c7cb', 'left', 800, 1.5);
  const cw = measure(ctx, 'ENEMIES', 11, 800, 1.5);
  const kw = chip(ctx, alive === 0 ? 'ALL DOWN' : `${alive} LEFT`, x0, alive === 0 ? '#0c2a22' : '#f4faf7', alive === 0 ? P.notice : '#24414c', CAP_LINE1 + 3.5, 14);
  const lead = Math.max(cw + 1, kw) + 12;
  const x = x0 + lead, w = w0 - lead;
  type Slot = { group: number; weight: number; tint: string; up: boolean; hurt: boolean; draw: (cx: number, cy: number) => void };
  const slots: Slot[] = [];
  for (const m of [...game.minions].sort((a, b) => (a.id % 2) - (b.id % 2) || a.id - b.id)) {
    const kind = m.id % 2;
    slots.push({
      group: kind, weight: 1, tint: MINION_ICON[kind], up: !m.dead, hurt: false,
      draw: (cx, cy) => { ctx.save(); ctx.translate(cx, cy + 1); ctx.scale(1.16, 1.16); minionIcon(ctx, 0, 0, !m.dead, game.time, m.id); ctx.restore(); },
    });
  }
  for (const r of game.rivals) {
    const up = r.hp > 0;
    slots.push({
      group: 2, weight: 1.3, tint: RIVAL_ICON[r.id === 1 ? 1 : 2].accent, up,
      hurt: up && r.invulnerability > 0 && Math.sin(game.time * 40) > 0,
      draw: (cx, cy) => rivalIcon(ctx, cx, cy + (r.id === 1 ? 0.5 : 1.5), r.id, up),
    });
  }
  if (slots.length === 0) return;
  const gap = 4, groupGap = 14;
  let gaps = 0, weights = 0;
  slots.forEach((sl, i) => { weights += sl.weight; if (i) gaps += sl.group === slots[i - 1].group ? gap : groupGap; });
  const unit = Math.min(60, (w - gaps) / weights);
  const used = unit * weights + gaps;
  let sx = x + (w - used);
  const cy = ROW_MID + 0.5;
  slots.forEach((sl, i) => {
    if (i) sx += sl.group === slots[i - 1].group ? gap : groupGap;
    const sw = unit * sl.weight;
    well(ctx, sx, ROW_Y, sw, ROW_H, 5);
    if (sl.up) {
      box(ctx, sx + 1.5, ROW_Y + 1.5, sw - 3, ROW_H - 3, `${sl.tint}1a`, 4);
      box(ctx, sx + 5, ROW_Y + ROW_H - 3.5, sw - 10, 2, `${sl.tint}cc`, 1);
    }
    sl.draw(sx + sw / 2, cy);
    if (sl.hurt) strokeRound(ctx, sx + 0.75, ROW_Y + 0.75, sw - 1.5, ROW_H - 1.5, 5, sl.tint, 1.5);
    if (!sl.up) crossOut(ctx, sx + sw / 2, cy - 1, sl.group === 2 ? 6.5 : 5.5);
    sx += sw;
  });
}

/** Boss-intro power-up of the HUD bar (stage age, seconds): full before the title card settles. */
const BAR_FILL = [0.12, 0.6] as const;

/**
 * The King's plating bar. Inline (cabinets up): the crown, name and phase stand beside a bar that is
 * centered in the band; stacked (narrow windows): the caption row rides above the bar.
 */
function bossGroup(ctx: Ctx, game: Game, b: Boss, x: number, w: number, inline = false) {
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.clearAge < 0 && stageAge < STAGING.bossIntro;
  const phase = phaseOf(Math.max(1, b.hp));
  const colors = PHASE_COLORS[phase];
  let status: string, statusColor: string;
  if (b.hp <= 0) { status = 'DEFEATED'; statusColor = P.gold; }
  else if (intro) { status = 'POWERING UP'; statusColor = '#ffab6b'; }
  else { status = `PHASE ${phase}/3`; statusColor = colors.label; }
  let wellY = WELL_Y, wellH = WELL_H, mid = WELL_MID;
  if (inline) {
    crownGlyph(ctx, x + 8, CAP_LINE1 - 4.5, P.bossCrown);
    say(ctx, 'BOILER KING', x + 21, CAP_LINE1 + 0.5, 12, '#ffe2b0', 'left', 800, 1.5);
    say(ctx, status, x + 1, CAP_LINE2, 11, statusColor, 'left', 800, 1);
    const lead = Math.max(21 + measure(ctx, 'BOILER KING', 12, 800, 1.5), measure(ctx, 'POWERING UP', 11, 800, 1)) + 18;
    x += lead; w -= lead;
    wellY = ROW_Y; wellH = ROW_H; mid = ROW_MID;
  } else {
    crownGlyph(ctx, x + 8, 8, P.bossCrown);
    say(ctx, 'BOILER KING', x + 21, CAPTION_Y + 0.5, 12, '#ffe2b0', 'left', 800, 1.5);
    say(ctx, status, x + w, CAPTION_Y, 11, statusColor, 'right', 800, 1);
  }

  // Segmented bar: 12 slanted cells, thresholds notched between phases.
  const n = BOSS.hp, gap = 2, h = inline ? 17 : 16, y = mid - h / 2, skew = 3;
  const cell = (w - skew - gap * (n - 1)) / n;
  const pulse = phase === 3 && b.hp > 0 && !intro ? 0.5 + 0.5 * Math.sin(game.time * 11) : 0;
  well(ctx, x - 4, wellY, w + 8, wellH, 6);
  if (pulse > 0) {
    ctx.globalAlpha = 0.35 + 0.45 * pulse;
    strokeRound(ctx, x - 4.5, wellY - 0.5, w + 9, wellH + 1, 6.5, colors.mid, 1.5);
    ctx.globalAlpha = 1;
  }
  const fill = intro ? clamp01((stageAge - BAR_FILL[0]) / (BAR_FILL[1] - BAR_FILL[0])) * n : b.hp;
  const face = cachedGradient(`boss${phase}`, () => vgrad(ctx, y, y + h, [[0, colors.top], [0.45, colors.mid], [1, colors.low]]));
  for (let i = 0; i < n; i++) {
    const sx = x + i * (cell + gap);
    const pts = [sx + skew, y, sx + cell + skew, y, sx + cell, y + h, sx, y + h];
    const lit = i < Math.floor(fill);
    if (lit) {
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.closePath();
      ctx.fill();
      poly(ctx, [sx + skew, y, sx + cell + skew, y, sx + cell + skew * 0.85, y + 2, sx + skew * 0.85, y + 2], '#ffffff66');
      if (pulse > 0) { ctx.globalAlpha = 0.25 * pulse; poly(ctx, pts, '#fff2d0'); ctx.globalAlpha = 1; }
    } else {
      poly(ctx, pts, '#151f26');
      poly(ctx, [sx + skew, y, sx + cell + skew, y, sx + cell + skew * 0.85, y + 2, sx + skew * 0.85, y + 2], '#1e2b33');
    }
    if (!intro && i === Math.floor(fill) && fill > i) { ctx.save(); ctx.beginPath(); ctx.rect(sx, y - 1, (cell + skew) * (fill - i), h + 2); ctx.clip(); ctx.fillStyle = face; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]); ctx.closePath(); ctx.fill(); ctx.restore(); }
    // Leading cell during the intro fill flashes in.
    if (intro && i === Math.floor(fill) && fill < n) {
      ctx.globalAlpha = fill - Math.floor(fill);
      poly(ctx, pts, '#fff6dc');
      ctx.globalAlpha = 1;
    }
  }
  // Just-lost cell: white flash fading over the boss's hit window.
  if (b.invulnerability > 0 && b.hp > 0 && b.hp < n && !intro) {
    const k = clamp01(b.invulnerability / BOSS.invulnerability);
    const sx = x + b.hp * (cell + gap);
    ctx.globalAlpha = k;
    poly(ctx, [sx + skew, y - 2 * k, sx + cell + skew, y - 2 * k, sx + cell, y + h + 2 * k, sx, y + h + 2 * k], '#ffffff');
    ctx.globalAlpha = 1;
  }
  // Final blow: the whole frame flashes and the bar cracks.
  if (b.hp <= 0 && game.clearAge >= 0) {
    const k = 1 - span(game.clearAge, 0, 0.6);
    if (k > 0) { ctx.globalAlpha = k; strokeRound(ctx, x - 4, wellY, w + 8, wellH, 6, '#fff2c8', 2); ctx.globalAlpha = 1; }
  }
  // Phase thresholds (between hp 4|5 and 8|9).
  for (const t of [4, 8]) {
    const tx = x + t * (cell + gap) - gap / 2 + skew / 2;
    box(ctx, tx - 1, y - 4, 2, h + 8, '#05090c');
    box(ctx, tx - 0.5, y - 4, 1, 3, '#ffe2b0');
    box(ctx, tx - 0.5, y + h + 1, 1, 3, '#ffe2b0');
  }
}

/** Pickup currently being announced, so its loadout slot can flare in sync with the toast. */
function noticeFlare(game: Game, kind: string) {
  const text = PICKED[kind as keyof typeof PICKED];
  if (game.notice !== text || game.time >= game.noticeUntil) return 0;
  const age = game.time - (game.noticeUntil - 2);
  return clamp01(1 - age / 1.2);
}

function loadoutSlot(ctx: Ctx, x: number, w: number, flare: number, accent: string) {
  well(ctx, x, WELL_Y, w, WELL_H, 5);
  if (flare > 0) {
    ctx.globalAlpha = flare;
    strokeRound(ctx, x + 0.75, WELL_Y + 0.75, w - 1.5, WELL_H - 1.5, 5, accent, 1.5);
    box(ctx, x + 2, WELL_Y + 2, w - 4, WELL_H - 4, `${accent}26`, 4);
    ctx.globalAlpha = 1;
  }
}

/** Everything the HUD band shows, so its layer repaints exactly when something visible changes. */
function hudKey(game: Game) {
  const parts: (string | number | boolean)[] = [
    cabinets, game.floor, game.impsLeft, game.reach, game.echoes.length, Math.floor(game.time * 30), game.lives, game.dead, game.capacity, game.range, game.speed, game.remote,
    game.bombs.filter(b => b.owner === 0).length, game.notice, game.time < game.noticeUntil, game.clearAge >= 0,
  ];
  for (const m of game.minions) parts.push(m.dead ? 0 : 1);
  for (const r of game.rivals) parts.push(r.hp, r.invulnerability > 0);
  if (game.boss) parts.push(game.boss.hp, game.boss.invulnerability > 0);
  return parts.join('|');
}

export function drawHud(ctx: Ctx, game: Game, theme: Theme) {
  syncPageFrame(ctx, game);
  ctx.save();
  // Soft shadow the HUD casts onto the arena.
  ctx.fillStyle = cachedGradient('hudShadow', () => vgrad(ctx, ARENA_TOP, ARENA_TOP + 12, [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]));
  ctx.fillRect(0, ARENA_TOP, ARENA_W, 12);
  cachedLayer(ctx, 'hud', 0, 0, C.size, C.hud, hudKey(game), c => paintHud(c, game, theme));
  ctx.restore();
  ctx.letterSpacing = '0px';
}

function paintHud(ctx: Ctx, game: Game, theme: Theme) {
  bandBackground(ctx, 0, true, game.stage, furnaceHeat(game));

  // Left: stage badge, place name and the one-line goal.
  stageBadge(ctx, 29, 23, game.stage, theme, game.floor);
  const boss = game.stage === 2;
  const floor = FLOORS[game.floor - 1], name = boss ? 'THE FURNACE' : floor.name;
  const size = name.length > 11 ? 14 : 17, track = name.length > 11 ? 0.6 : 1.5;
  say(ctx, name, 53, 23.5, size, '#000000aa', 'left', 800, track);
  say(ctx, name, 53, 22, size, cachedGradient(`title${game.stage}`, () => vgrad(ctx, 10, 23, boss
    ? [[0, '#fff6ea'], [0.55, theme.title], [1, '#ffc79a']]
    : [[0, '#ffffff'], [0.55, theme.title], [1, '#a9d6d8']])), 'left', 800, track);
  say(ctx, boss ? 'TOPPLE THE KING' : floor.goal, 54, 38, floor && floor.goal.length > 15 ? 10 : 11, STAGE_ACCENT[game.stage], 'left', 700, floor && floor.goal.length > 15 ? 0.4 : 1.5);

  // Cabinets up: the band keeps to the stage, the objective and the opposition.
  if (cabinets) {
    const groupX = 196, groupW = C.size - 12 - groupX;
    // Engraved divider between the stage's identity and the opposition, centered on the row.
    box(ctx, groupX - 8, ROW_Y + 3, 1, ROW_H - 6, '#04080b');
    box(ctx, groupX - 7, ROW_Y + 3, 1, ROW_H - 6, '#ffffff10');
    if (game.boss) bossGroup(ctx, game, game.boss, groupX + 4, groupW - 8, true);
    else rosterSlots(ctx, game, groupX, groupW);
    return;
  }

  // Right to left: loadout (the remote slot only once Remote is earned), lives, then the roster or
  // the boss bar takes the rest.
  const slots = { bomb: 47, fire: 40, speed: 50, remote: 44 }, gap = 3, right = C.size - 12;
  const kitW = slots.bomb + slots.fire + slots.speed + 2 * gap + (game.remote ? gap + slots.remote : 0);
  const kitX = right - kitW;
  const livesW = 86, livesX = kitX - 12 - livesW;
  const groupX = 192, groupW = livesX - 12 - groupX;
  if (game.boss) bossGroup(ctx, game, game.boss, groupX + 4, groupW - 8);
  else enemiesGroup(ctx, game, groupX, groupW);

  // Lives as Stoker heads.
  caption(ctx, 'LIVES', livesX);
  const alarm = game.dead && game.lives === 0 ? 0.5 + 0.5 * Math.sin(game.time * 22) : 0;
  well(ctx, livesX, WELL_Y, livesW, WELL_H, 6);
  for (let i = 0; i < 3; i++) {
    const state = i < game.lives ? 'full' : game.dead && i === game.lives ? 'lost' : 'empty';
    ctx.save();
    ctx.translate(livesX + 17 + i * 26, WELL_MID + 3);
    ctx.scale(1.08, 1.08);
    kettleIcon(ctx, 0, 0, state, game.time + i * 0.37, alarm);
    ctx.restore();
  }

  // Loadout: bombs ready / capacity, flame range, speed level, remote.
  caption(ctx, 'LOADOUT', kitX);
  const sx = kitX, gy = WELL_MID;
  loadoutSlot(ctx, sx, slots.bomb, noticeFlare(game, 'bomb'), '#7df2d0');
  ctx.save(); ctx.translate(sx + 11, gy + 9); ctx.scale(0.42, 0.42); drawKettle(ctx, { face: 2, side: 1, walk: 0, moving: false, pressure: 0, time: 0, echo: true }); ctx.restore();
  say(ctx, `${game.echoes.length}/${game.capacity}`, sx + 23, gy + 5, 12, '#eef6f2', 'left', 800, 0);

  const fx = sx + slots.bomb + gap;
  loadoutSlot(ctx, fx, slots.fire, noticeFlare(game, 'fire'), P.pickupFire);
  flameGlyph(ctx, fx + 13, gy, game.time);
  say(ctx, String(game.reach), fx + 25, gy + 5, 13, '#eef6f2', 'left', 800, 0);

  const px = fx + slots.fire + gap;
  loadoutSlot(ctx, px, slots.speed, noticeFlare(game, 'speed'), P.pickupSpeed);
  speedGlyph(ctx, px + 12, gy);
  const level = speedLevel(game);
  for (let i = 0; i < 4; i++) {
    const bh = 5 + i * 3;
    box(ctx, px + 25 + i * 5, gy + 8 - bh, 3.5, bh, i < level ? '#f2ef7a' : '#1f2c33', 1);
  }

  if (game.remote) {
    const rx = px + slots.speed + gap;
    loadoutSlot(ctx, rx, slots.remote, noticeFlare(game, 'remote'), P.pickupRemote);
    remoteGlyph(ctx, rx + 12, gy + 1, true, game.time);
    box(ctx, rx + 23, gy - 7, 15, 15, '#1d5a48', 3);
    box(ctx, rx + 23, gy - 8, 15, 14, P.pickupRemote, 3);
    say(ctx, LABELS.detonate, rx + 30.5, gy + 3.5, 11, '#0c2a22', 'center', 800, 0);
  }
}
