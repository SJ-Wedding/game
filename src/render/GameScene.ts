import Phaser from 'phaser';
import { ARENA_CONFIG, VIEW_CONFIG } from '../config/arena';
import { BOSS_CONFIG } from '../config/boss';
import { SWORD } from '../config/characters';
import { DAGGER_THRUST } from '../config/roan';
import { DROP_CONFIG } from '../config/drops';
import { DEFAULT_DIFFICULTY, ENEMY_CONFIG, type DifficultyId } from '../config/enemies';
import { xpVisual } from '../config/progression';
import { ASSAULT_CONFIG } from '../config/spawns';
import type { App } from '../app/App';
import type { TouchControls } from '../ui/touchControls';
import { BOSS_CHARGE_LENGTH } from '../core/boss';
import type { GameSim } from '../core/sim';
import type { Enemy, InputState, Player, SimEvent } from '../core/types';
import { PALETTE } from './palette';
import { WEAPONS, weaponRankEffect } from '../config/weapons';
import { CHARACTER_FRAME_SIZE, CHARACTER_SHEETS, characterTexture, FUSION_ART_FRAME_SIZE, fusionCombat, ROAN_WEAPON_FRAME, ROAN_WEAPON_SHEET, roanTexture, roanWeaponFrame, WEAPON_FRAMES, WEAPON_SPRITES, weaponEffects, type WeaponSprite } from './textures';
import { ARENA_ACTOR_FRAMES, ARENA_ACTOR_SIZE, ARENA_ART, ARENA_ART_MARGIN, ARENA_PROP_SIZE, arenaLayout } from './arena';
import {
  daggerExtension, drawCastCharge, drawDaggerThrust, drawEcho, drawExplosion, drawFlame, drawFrostBarrel, drawFrostBurst, drawFrostShot, drawGravityPull, drawInfected,
  drawInfectionSmoke, drawLightning, drawPlayerShot, drawRiftBarrier, drawSpearAim, drawSpearStrike,
  drawMuzzleFlash,
} from './weaponEffects';
import { drawRelicCharges, drawRelicEffects, drawRelicGround } from './relicEffects';
import type { RelicCharge } from '../core/relicIndicators';
import { drawResonance, drawResonanceDirection, drawTempestTrail, resonanceArt, tempestArt, type FusionArt } from './fusionEffects';
import { CRESCENT_WAVE_DURATION, drawCrescentWave } from './roanCrescent';
import { drawFlailTrail, drawMaceImpact, drawMaceQuake, drawMaceWeapon, maceLean } from './roanMaceEffects';
import { bladeMotion, drawBladePose, drawBladeSweep } from './roanBladeEffects';

const ROAN_AWAKENING_SECONDS = 0.75;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: number;
  size: number;
}

/**
 * 화면 그리기 + 입력 수집만 담당. 게임 규칙은 core/GameSim, 흐름은 App 이 맡는다.
 * 씬은 앱 전체에서 한 번만 만들어지고 재시작해도 다시 만들지 않으므로 입력 리스너가 중복되지 않는다.
 */
export class GameScene extends Phaser.Scene {
  private readonly app: App;
  private groundEffects!: Phaser.GameObjects.Graphics;
  private weaponEffects!: Phaser.GameObjects.Graphics;
  private g!: Phaser.GameObjects.Graphics;
  private playerImage!: Phaser.GameObjects.Image;
  private heldBlades: Phaser.GameObjects.Image[] = [];
  private bossImage!: Phaser.GameObjects.Image;
  private arenaFloor!: Phaser.GameObjects.Image;
  private arenaBorder!: Phaser.GameObjects.Graphics;
  private arenaDecorations!: Phaser.GameObjects.Container;
  private arenaActors = 'arena-canyon-actors';
  private readonly enemyImages: Phaser.GameObjects.Image[] = [];
  private visibleEnemies = 0;
  private readonly weaponImages: Phaser.GameObjects.Image[] = [];
  private visibleWeapons = 0;
  private readonly fusionImages: Phaser.GameObjects.Image[] = [];
  private visibleFusions = 0;
  private lastShot: { at: number; angle: number } | null = null;
  private motionTick = -1;
  private motionX = 0;
  private motionY = 0;
  private walkDistance = 0;
  private walking = false;
  private keys!: Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SPACE', Phaser.Input.Keyboard.Key>;
  private particles: Particle[] = [];
  private renderedSim: GameSim | null = null;
  private lastNow = 0;
  /** 프레임 사이에 눌렀다 뗀 짧은 입력도 놓치지 않도록 이벤트로 받아 둔다 */
  private dodgeQueued = false;
  private clickQueued = false;

  constructor(app: App, private readonly touch?: TouchControls) {
    super('game');
    this.app = app;
  }

  preload(): void {
    for (const [theme, art] of Object.entries(ARENA_ART)) {
      this.load.image(`arena-${theme}-floor`, art.floor);
      this.load.spritesheet(`arena-${theme}-actors`, art.actors, { frameWidth: ARENA_ACTOR_SIZE, frameHeight: ARENA_ACTOR_SIZE });
      this.load.spritesheet(`arena-${theme}-props`, art.props, { frameWidth: ARENA_PROP_SIZE, frameHeight: ARENA_PROP_SIZE });
    }
    for (const [key, url] of Object.entries(CHARACTER_SHEETS)) {
      this.load.spritesheet(key, url, { frameWidth: CHARACTER_FRAME_SIZE, frameHeight: CHARACTER_FRAME_SIZE });
    }
    this.load.spritesheet('weapon-effects', weaponEffects, { frameWidth: 24, frameHeight: 24 });
    this.load.spritesheet('fusion-combat', fusionCombat, { frameWidth: FUSION_ART_FRAME_SIZE, frameHeight: FUSION_ART_FRAME_SIZE });
    this.load.spritesheet('roan-weapons', ROAN_WEAPON_SHEET, { frameWidth: ROAN_WEAPON_FRAME.width, frameHeight: ROAN_WEAPON_FRAME.height });
    for (const [key, url] of Object.entries(WEAPON_SPRITES)) this.load.image(`weapon-${key}`, url);
  }

  create(): void {
    const { width, height } = ARENA_CONFIG;
    const margin = ARENA_ART_MARGIN;
    this.arenaFloor = this.add.image(-margin, -margin, 'arena-canyon-floor').setOrigin(0).setDepth(-3);
    this.arenaBorder = this.add.graphics().setDepth(-2);
    this.arenaDecorations = this.add.container().setDepth(-1);
    this.groundEffects = this.add.graphics().setDepth(1);
    this.bossImage = this.add.image(0, 0, this.arenaActors, ARENA_ACTOR_FRAMES.boss).setDepth(3).setVisible(false);
    this.setArena(0, DEFAULT_DIFFICULTY);
    this.playerImage = this.add.image(0, 0, 'player', 1).setDepth(5).setScale(1.25).setVisible(false);
    this.heldBlades = [0, 1].map(() => this.add.image(0, 0, 'roan-weapons').setDepth(5.25).setVisible(false));
    this.weaponEffects = this.add.graphics().setDepth(5.5);
    this.g = this.add.graphics().setDepth(6);
    const kb = this.input.keyboard!;
    // 문자 키는 캡처하지 않는다(개발 패널 입력칸을 방해하지 않도록). Space·방향키만 캡처해 페이지 스크롤을 막는다.
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE', false) as GameScene['keys'];
    kb.addCapture('SPACE,UP,DOWN,LEFT,RIGHT');
    kb.on('keydown-SPACE', (e: KeyboardEvent) => {
      if (!e.repeat) this.dodgeQueued = true;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.leftButtonDown()) this.clickQueued = true;
    });
    this.input.mouse?.disableContextMenu();
    this.cameras.main.setZoom(VIEW_CONFIG.zoom).setBounds(-margin, -margin, width + 2 * margin, height + 2 * margin);
    this.cameras.main.setBackgroundColor(PALETTE.bg);
    this.cameras.main.centerOn(width / 2, height / 2);
    if (this.touch) {
      this.resizeTouchView(this.scale.gameSize);
      this.scale.on(Phaser.Scale.Events.RESIZE, this.resizeTouchView, this);
      // Phaser can cache the new parent bounds while the canvas still has its old size.
      const resize = new ResizeObserver(([{ contentRect: { width, height } }]) => {
        if (width === this.scale.width && height === this.scale.height) return;
        this.scale.getParentBounds();
        this.scale.refresh();
      });
      resize.observe(this.scale.parent);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        resize.disconnect();
        this.scale.off(Phaser.Scale.Events.RESIZE, this.resizeTouchView, this);
      });
    }
    this.app.attachScene(this);
  }

  private resizeTouchView({ width, height }: { width: number; height: number }): void {
    const margin = ARENA_ART_MARGIN * 2;
    const zoom = Math.max(0.44, Math.min(0.76, Math.min(width, height) * 0.0014),
      width / (ARENA_CONFIG.width + margin), height / (ARENA_CONFIG.height + margin));
    const player = this.app.sim?.player;
    this.cameras.main.setZoom(zoom).centerOn(player?.x ?? ARENA_CONFIG.width / 2, player?.y ?? ARENA_CONFIG.height / 2);
    this.touch?.reset();
  }

  update(): void {
    // Phaser 의 delta 는 목표 프레임 시간(16.7ms)으로 평활·제한되므로, 느린 기기에서도 실제 시간과 맞도록 직접 잰다
    const now = performance.now();
    const deltaMs = this.lastNow === 0 ? 0 : now - this.lastNow;
    this.lastNow = now;
    if (this.app.screen !== 'playing') {
      // 메뉴·일시정지 중에 누른 입력이 재개 직후 실행되지 않게 버린다
      this.dodgeQueued = false;
      this.clickQueued = false;
    }
    const input = this.sampleInput();
    this.dodgeQueued = false;
    this.clickQueued = false;
    const { events, indicators } = this.app.frame(deltaMs / 1000, input);
    const sim = this.app.sim;
    this.touch?.setActive(this.app.screen === 'playing');
    if (sim) this.touch?.update(sim);
    if (sim !== this.renderedSim) {
      this.particles.length = 0;
      this.lastShot = null;
      this.motionTick = -1;
      this.walkDistance = 0;
      this.walking = false;
      this.motionX = sim?.player.x ?? 0;
      this.motionY = sim?.player.y ?? 0;
      this.renderedSim = sim;
      if (sim) this.setArena(sim.seed, sim.difficulty);
    }
    if (sim) {
      this.handleEvents(events);
      // 시간이 멈춘 동안에는 파티클도 멈춘다
      if (sim.running) this.updateParticles(Math.min(deltaMs / 1000, 0.05));
      this.cameras.main.centerOn(Math.round(sim.player.x), Math.round(sim.player.y));
    }
    this.draw(sim, indicators?.charges);
  }

  /** 월드 좌표 → 브라우저 화면 좌표 (자동 테스트용) */
  worldToClient(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const sx = (x - cam.scrollX - cam.width / 2) * cam.zoomX + cam.width / 2;
    const sy = (y - cam.scrollY - cam.height / 2) * cam.zoomY + cam.height / 2;
    return { x: rect.left + sx / cam.width * rect.width, y: rect.top + sy / cam.height * rect.height };
  }

  private sampleInput(): InputState {
    const k = this.keys;
    const ptr = this.input.activePointer;
    const world = ptr.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const touchDodge = this.touch?.consumeDodge() ?? false;
    const movingWithTouch = this.touch?.moveX || this.touch?.moveY ? this.touch : undefined;
    return {
      moveX: movingWithTouch?.moveX ?? Number(k.D.isDown || k.RIGHT.isDown) - Number(k.A.isDown || k.LEFT.isDown),
      moveY: movingWithTouch?.moveY ?? Number(k.S.isDown || k.DOWN.isDown) - Number(k.W.isDown || k.UP.isDown),
      aimX: world.x,
      aimY: world.y,
      fire: ptr.leftButtonDown() || this.clickQueued,
      dodge: this.dodgeQueued || touchDodge,
    };
  }

  // ───────────────────────── 이펙트 ─────────────────────────

  private handleEvents(events: SimEvent[]): void {
    for (const ev of events) {
      const x = ev.x ?? 0;
      const y = ev.y ?? 0;
      switch (ev.type) {
        case 'shoot': {
          const sim = this.app.sim;
          if (sim?.loadout.character === 'ranger') this.lastShot = { at: sim.elapsed, angle: sim.player.aim };
          break;
        }
        case 'kill':
          this.burst(x, y, PALETTE.chaser, 8, 160, 3);
          break;
        case 'hit':
          this.burst(x, y, PALETTE.hit, 2, 90, 2);
          break;
        case 'hurt':
          this.cameras.main.shake(120, 0.006);
          this.burst(x, y, PALETTE.playerHurt, 10, 200, 3);
          break;
        case 'explode':
          this.burst(x, y, PALETTE.telegraph, 14, 260, 4);
          break;
        case 'bossSpawn':
          this.cameras.main.shake(400, 0.01);
          break;
        case 'bossPhase':
          this.cameras.main.shake(300, 0.012);
          this.burst(x, y, PALETTE.bossTrim, 40, 380, 5);
          break;
        case 'bomb':
          this.cameras.main.flash(180, 255, 220, 160);
          this.cameras.main.shake(200, 0.01);
          break;
        case 'revive':
          this.burst(x, y, 0xffffff, 40, 300, 4);
          break;
        case 'levelup':
          this.burst(x, y, PALETTE.gem, 24, 240, 3);
          break;
        case 'dodge':
          this.burst(x, y, PALETTE.player, 6, 120, 2);
          break;
        case 'victory':
          this.burst(x, y, PALETTE.bossCore, 60, 420, 5);
          break;
      }
    }
  }

  private burst(x: number, y: number, color: number, n: number, speed: number, size: number): void {
    for (let i = 0; i < n && this.particles.length < 400; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      const life = 0.25 + Math.random() * 0.3;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color, size });
    }
  }

  private updateParticles(dt: number): void {
    for (const q of this.particles) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= 0.92;
      q.vy *= 0.92;
      q.life -= dt;
    }
    this.particles = this.particles.filter((q) => q.life > 0);
  }

  // ───────────────────────── 그리기 ─────────────────────────

  private setArena(seed: number, difficulty: DifficultyId): void {
    const { theme, decorations } = arenaLayout(seed, difficulty);
    const { width, height, wallPadding: pad } = ARENA_CONFIG;
    const art = ARENA_ART[theme];
    this.arenaActors = `arena-${theme}-actors`;
    this.arenaFloor.setTexture(`arena-${theme}-floor`)
      .setDisplaySize(width + 2 * ARENA_ART_MARGIN, height + 2 * ARENA_ART_MARGIN);
    this.arenaBorder.clear().lineStyle(4, 0x1c2530, 0.42).strokeRect(pad, pad, width - 2 * pad, height - 2 * pad)
      .lineStyle(1.5, art.edge, 0.68).strokeRect(pad, pad, width - 2 * pad, height - 2 * pad);
    this.arenaDecorations.removeAll(true);
    for (const { x, y, frame, scale, flipX } of decorations) {
      // 장식은 배경 레이어의 이미지로만 추가하므로 충돌 판정이 없다.
      this.arenaDecorations.add(this.add.image(x, y, `arena-${theme}-props`, frame).setScale(scale).setFlipX(flipX));
    }
    this.bossImage.setTexture(this.arenaActors, ARENA_ACTOR_FRAMES.boss);
  }

  private draw(sim: GameSim | null, charges?: readonly RelicCharge[]): void {
    const ground = this.groundEffects;
    const g = this.g;
    ground.clear();
    this.weaponEffects.clear();
    g.clear();
    const enemyCount = sim?.enemies.length ?? 0;
    for (let i = enemyCount; i < this.visibleEnemies; i++) this.enemyImages[i].setVisible(false);
    this.visibleEnemies = enemyCount;
    this.playerImage.setVisible(sim !== null);
    for (const blade of this.heldBlades) blade.setVisible(false);
    this.bossImage.setVisible(Boolean(sim?.boss && !sim.boss.dead));
    this.drawWeapons(sim);
    if (!sim) {
      this.hideUnusedFusions(0);
      return;
    }
    const camera = this.cameras.main;
    const { displayWidth, displayHeight } = camera;
    const view = { x: camera.scrollX + (camera.width - displayWidth) / 2, y: camera.scrollY + (camera.height - displayHeight) / 2,
      width: displayWidth, height: displayHeight };
    let fusionCount = 0;
    for (const effect of sim.weapons.effects) {
      if (effect.variant !== 'resonance') continue;
      drawResonance(ground, this.weaponEffects, effect);
      drawResonanceDirection(g, effect, view);
      this.drawFusionArt(fusionCount++, resonanceArt(effect));
    }
    for (const flight of sim.weapons.tempestFlights) {
      drawTempestTrail(this.weaponEffects, flight);
      this.drawFusionArt(fusionCount++, tempestArt(flight));
    }
    this.hideUnusedFusions(fusionCount);
    const t = sim.elapsed;
    for (const field of sim.weapons.mineFields) {
      if (!field.fusion) continue;
      const fade = Math.min(1, (field.until - t) * 2);
      ground.fillStyle(0x7fcafa, fade * 0.14).fillCircle(field.x, field.y, field.r);
      ground.lineStyle(2, 0xc2efff, fade * 0.65).strokeCircle(field.x, field.y, field.r);
    }

    drawRelicGround(ground, this.weaponEffects, sim);

    const assault = sim.assaultWarning;
    if (assault) {
      const opacity = 0.6 + 0.35 * (1 - Math.max(0, assault.at - t) / ASSAULT_CONFIG.warning);
      for (const gate of assault.gates) {
        const dx = Math.cos(gate.angle);
        const dy = Math.sin(gate.angle);
        const reach = Math.min(240, gate.distance * 0.65);
        const x = assault.origin.x + dx * reach;
        const y = assault.origin.y + dy * reach;
        const tip = { x: x - dx * 20, y: y - dy * 20 };
        ground.lineStyle(5, 0xffb45d, opacity).strokePoints([
          { x: x - dy * 15, y: y + dx * 15 }, tip, { x: x + dy * 15, y: y - dx * 15 },
        ]);
        ground.lineStyle(2, 0xffffb3, opacity).lineBetween(x + dx * 26, y + dy * 26, tip.x, tip.y);
      }
    }

    // 1) 낙화 경계선은 플레이어의 불꽃에 겹쳐도 보이도록 전경에 그린다.
    for (const h of sim.hazards) {
      const k = h.t / h.dur;
      const urgent = h.dur - h.t < 0.25;
      ground.fillStyle(0xdb195d, urgent ? 0.38 : 0.18).fillCircle(h.x, h.y, h.r);
      ground.fillStyle(0xff3980, 0.26).fillCircle(h.x, h.y, h.r * k);
      g.lineStyle(6, 0x3f102b, 0.95).strokeCircle(h.x, h.y, h.r);
      g.lineStyle(urgent ? 4 : 2, 0xff9dc7, 1).strokeCircle(h.x, h.y, h.r);
      for (let i = 0; i < 4; i++) {
        const a = (i + 0.5) * Math.PI / 2;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const x = h.x + dx * h.r;
        const y = h.y + dy * h.r;
        g.fillStyle(0xff9dc7, 1).fillTriangle(x - dy * 5, y + dx * 5, x + dy * 5, y - dx * 5, x - dx * 10, y - dy * 10);
      }
    }

    // 2) 돌진·원형 탄막 예고
    for (const e of sim.enemies) {
      if ((e.kind === 'charger' || e.kind === 'elite') && e.state === 'windup') {
        const c = e.kind === 'charger' ? ENEMY_CONFIG.charger : ENEMY_CONFIG.elite;
        const total = e.kind === 'charger' ? ENEMY_CONFIG.charger.windup : ENEMY_CONFIG.elite.chargeWindup;
        this.lineTelegraph(e.x, e.y, e.dx, e.dy, c.dashSpeed * c.dashTime + e.r, e.r, 1 - e.timer / total);
      } else if (e.kind === 'elite' && e.state === 'burstWindup') {
        this.ringTelegraph(e.x, e.y, e.r, 1 - e.timer / ENEMY_CONFIG.elite.burstWindup);
      }
    }
    // 로안: 출혈(붉은 방울)과 기절(노란 별) 표시
    if (sim.loadout.character === 'roan') {
      for (const [target, bleed] of sim.roan.bleeds) {
        if (target.dead) continue;
        const drops = Math.min(4, Math.ceil(bleed.stacks / 2));
        for (let i = 0; i < drops; i++) {
          const a = t * 2 + i * Math.PI / 2;
          g.fillStyle(0xd8324a, 0.9).fillCircle(target.x + Math.cos(a) * (target.r + 4), target.y - target.r - 4 + Math.sin(a) * 3, 2.5);
        }
      }
      for (const e of sim.enemies) {
        if (e.dead || e.rootedUntil <= sim.elapsed) continue;
        for (let i = 0; i < 3; i++) {
          const a = t * 6 + i * Math.PI * 2 / 3;
          g.fillStyle(0xffe27a, 0.95).fillCircle(e.x + Math.cos(a) * (e.r * 0.7), e.y - e.r - 6 + Math.sin(a) * 3, 2);
        }
      }
    }
    const b = sim.boss;
    if (b && !b.dead) {
      if (b.state === 'chargeWindup') this.lineTelegraph(b.x, b.y, b.dx, b.dy, BOSS_CHARGE_LENGTH + b.r, b.r, 1 - b.timer / BOSS_CONFIG.charge.windup);
      if (b.state === 'ringWindup') this.ringTelegraph(b.x, b.y, b.r, 1 - b.timer / BOSS_CONFIG.ring.windup);
      if (b.state === 'enter') {
        ground.lineStyle(4, PALETTE.bossTrim, 0.8).strokeCircle(b.x, b.y, b.r + 40 * (b.timer % 0.4) * 2.5);
      }
    }

    // 3) 현재 강화와 유물까지 반영한 예상 획득량으로 경험치 보석을 구분한다.
    const xpGain = sim.xpGainMultiplier;
    for (const gem of sim.gems) {
      const { x, y } = gem;
      if (x < view.x - 14 || y < view.y - 14 || x > view.x + view.width + 14 || y > view.y + view.height + 14) continue;
      const { color, size } = xpVisual(gem.value * xpGain);
      const halfWidth = size * 0.72;
      ground.fillStyle(0x1c2232, 0.94)
        .fillTriangle(x, y - size - 2, x + halfWidth + 2, y, x - halfWidth - 2, y)
        .fillTriangle(x, y + size + 2, x + halfWidth + 2, y, x - halfWidth - 2, y);
      ground.fillStyle(color, 1).fillTriangle(x, y - size, x + halfWidth, y, x - halfWidth, y)
        .fillTriangle(x, y + size, x + halfWidth, y, x - halfWidth, y);
      ground.fillStyle(0xffffff, 0.62).fillTriangle(x, y - size + 1, x, y, x - halfWidth + 1, y);
    }

    // 3-1) 드랍 아이템 (흰 테두리 원 + 아이콘). 사라지기 직전에는 깜빡인다
    for (const it of sim.pickups) {
      if (it.life < DROP_CONFIG.blinkTime && Math.floor(it.life * 6) % 2 === 0) continue;
      const bob = Math.sin(t * 4 + it.x) * 2;
      const x = it.x;
      const y = it.y + bob;
      g.fillStyle(0x10121c, 0.85).fillCircle(x, y, 13);
      g.lineStyle(2, 0xffffff, 1).strokeCircle(x, y, 13);
      if (it.kind === 'heal') {
        g.fillStyle(0xff4d6d, 1).fillRect(x - 2.5, y - 8, 5, 16).fillRect(x - 8, y - 2.5, 16, 5);
      } else if (it.kind === 'magnet') {
        g.lineStyle(4, 0x6fb7ff, 1).beginPath().arc(x, y + 1, 6, Math.PI, 0, false).strokePath();
        g.fillStyle(0xff4d6d, 1).fillRect(x - 8, y + 1, 4, 5).fillRect(x + 4, y + 1, 4, 5);
      } else {
        g.fillStyle(0x2b2b33, 1).fillCircle(x, y + 2, 7);
        g.lineStyle(2, 0xffd166, 1).lineBetween(x + 3, y - 4, x + 7, y - 9);
        g.fillStyle(0xffd166, 1).fillCircle(x + 7, y - 9, 2);
      }
    }

    // 4) 적
    for (let i = 0; i < enemyCount; i++) this.drawEnemy(sim.enemies[i], i, sim, t);

    // 5) 보스
    if (b && !b.dead) {
      const shifting = b.state === 'enter' || b.state === 'phaseShift';
      const flash = b.flash > 0 || (shifting && Math.floor(t * 12) % 2 === 0);
      const angle = b.state === 'charge' || b.state === 'chargeWindup'
        ? Math.atan2(b.dy, b.dx)
        : Math.atan2(sim.player.y - b.y, sim.player.x - b.x);
      const r = b.r;
      ground.fillStyle(0x070a11, 0.55).fillCircle(b.x, b.y + 3, r);
      ground.lineStyle(2, PALETTE.bossTrim, b.phase === 2 ? 0.9 : 0.48).strokeCircle(b.x, b.y, b.r + 3);
      this.bossImage.setPosition(b.x, b.y).setFlipX(Math.cos(angle) < -0.15).setDisplaySize(120, 120);
      if (flash) this.bossImage.setTintFill(PALETTE.hit);
      else this.bossImage.clearTint();
    }

    // 6) 플레이어 투사체
    for (const s of sim.playerShots) drawPlayerShot(g, s, t);
    drawRelicEffects(g, sim);

    // 7) 적 투사체 (가장 위에 — 놓치지 않도록)
    for (const s of sim.enemyShots) {
      g.fillStyle(PALETTE.enemyShot, 0.35).fillCircle(s.x, s.y, s.r + 4);
      g.fillStyle(PALETTE.enemyShot, 1).fillCircle(s.x, s.y, s.r);
      g.fillStyle(PALETTE.enemyShotCore, 1).fillCircle(s.x, s.y, s.r * 0.45);
    }

    // 8) 플레이어
    const p = sim.player;
    const dodging = p.dodgeTime > 0;
    if (dodging) {
      ground.fillStyle(PALETTE.player, 0.25).fillCircle(p.x - p.dodgeDx * 18, p.y - p.dodgeDy * 18, p.r);
      ground.fillStyle(PALETTE.player, 0.15).fillCircle(p.x - p.dodgeDx * 34, p.y - p.dodgeDy * 34, p.r);
    }
    const blink = p.invuln > 0 && !dodging && Math.floor(t * 20) % 2 === 0;
    const col = p.hurtFlash > 0 ? PALETTE.playerHurt : PALETTE.player;
    ground.fillStyle(0x070a11, 0.65).fillCircle(p.x, p.y + 2, p.r + 3);
    ground.lineStyle(2, col, blink ? 0.45 : 0.85).strokeCircle(p.x, p.y, p.r + 7);
    if (charges?.length && p.hp > 0) drawRelicCharges(ground, p, charges, t);
    this.drawRoanAwakening(sim);
    let latestSweep: GameSim['swordSweep'] = null;
    for (const sweep of sim.swordSweeps) {
      if (!sweep.wave && sweep.kind !== 'shock') latestSweep = sweep;
    }
    const sweepAge = latestSweep ? t - latestSweep.at : SWORD.sweepDuration;
    const progress = sweepAge / SWORD.sweepDuration;
    const stabProgress = sweepAge / DAGGER_THRUST.duration;
    const stab = latestSweep?.lineWidth !== undefined && stabProgress < 1 ? latestSweep : undefined;
    const attack = latestSweep && progress < 1 && (latestSweep.lineWidth === undefined || stab) ? latestSweep : undefined;
    const mace = attack?.motion === 'slam' || attack?.motion === 'spin' ? attack : undefined;
    const blade = stab || mace ? undefined : attack;
    const pose = blade ? bladeMotion(blade, progress) : undefined;
    this.updatePlayerMotion(p, sim.tick);
    const shot = this.lastShot && t - this.lastShot.at < 0.14 ? this.lastShot : null;
    const charge = sim.loadout.character === 'lumen' && sim.loadout.weapon === 'chain' ? sim.weapons.chainCooldownRemaining : 0;
    const charging = charge > 0 && charge < 0.16;
    const discharge = sim.loadout.character === 'lumen' && sim.loadout.weapon === 'chain'
      ? sim.weapons.effects.find((fx) => fx.variant !== 'resonance' && fx.kind === 'chain' && !fx.radius
        && fx.points[1] && fx.duration - fx.life < 0.14 && Math.hypot(fx.points[0].x - p.x, fx.points[0].y - p.y) < 65) : undefined;
    const deployment = sim.loadout.character === 'lumen' && sim.loadout.weapon === 'turret' && sim.weapons.devices.some((d) => d.kind === 'turret' && d.age < 0.23);
    const castAngle = discharge ? Math.atan2(discharge.points[1].y - p.y, discharge.points[1].x - p.x) : p.aim;
    const actionAngle = attack?.angle ?? shot?.angle ?? castAngle;
    const attackX = Math.cos(actionAngle);
    const attackY = Math.sin(actionAngle);
    const extension = stab ? daggerExtension(stabProgress) : 0;
    const recoil = shot ? 5 * (1 - (t - shot.at) / 0.14) ** 2 : 0;
    const lean = mace ? mace.motion === 'spin' ? 3 * (1 - progress) : maceLean(progress) : pose?.lean ?? (9 * extension - recoil);
    const bodyX = Math.round(p.x + attackX * lean);
    const bodyY = Math.round(p.y + attackY * lean);
    const activePose = Boolean(attack || shot || discharge || charging || deployment);
    const facing = activePose
      ? Math.abs(attackX) >= Math.abs(attackY) ? (attackX < 0 ? 'west' : 'east') : (attackY < 0 ? 'north' : 'south')
      : p.facing;
    const texture = attack ? 'roan-thrust' : sim.loadout.character === 'roan' ? roanTexture(sim.roan.design) : characterTexture(sim.loadout);
    const directionFrame = facing === 'south' ? 1 : facing === 'north' ? 2 : 0;
    const frame = directionFrame + (activePose || dodging ? 9 : this.walking ? 3 + 3 * (Math.floor(this.walkDistance / 12) % 2) : 0);
    if (this.playerImage.texture.key !== texture) this.playerImage.setTexture(texture, frame);
    else if (Number(this.playerImage.frame.name) !== frame) this.playerImage.setFrame(frame);
    this.playerImage.setPosition(bodyX, bodyY)
      .setFlipX(facing === 'west')
      .setAlpha(blink ? 0.45 : 1);
    if (p.hurtFlash > 0) this.playerImage.setTint(PALETTE.playerHurt);
    else this.playerImage.clearTint();
    if (shot) drawMuzzleFlash(g, bodyX, bodyY, actionAngle, t - shot.at);
    if (charging || deployment) drawCastCharge(g, bodyX + attackX * 19, bodyY + attackY * 14, t, charging ? 1 - charge / 0.16 : 0.75);
    for (const sweep of sim.swordSweeps) this.drawSwordSweep(sweep, t);
    const body = { x: bodyX, y: bodyY };
    const alpha = blink ? 0.45 : 1;
    if (stab) {
      if (stab.design === 'twinblades') {
        const previous = sim.swordSweeps.at(-2);
        const previousProgress = previous?.design === 'twinblades' && previous.offHand !== stab.offHand
          ? Math.min(1, (t - previous.at) / DAGGER_THRUST.duration) : 1;
        const ready = previousProgress >= 1;
        const angle = ready ? stab.angle + (stab.offHand ? 0.46 : -0.46) : stab.angle;
        drawDaggerThrust(this.weaponEffects, body, angle, ready ? 0 : daggerExtension(previousProgress), previousProgress, stab.design, alpha * 0.85, !stab.offHand);
      }
      drawDaggerThrust(this.weaponEffects, body, stab.angle, extension, stabProgress, stab.design, alpha, stab.offHand);
    }
    if (mace) drawMaceWeapon(this.weaponEffects, body, p, mace, progress, sweepAge, alpha);
    if (blade && pose) {
      const { frame, gripX, gripY } = roanWeaponFrame(blade.design);
      for (const [i, weapon] of drawBladePose(this.weaponEffects, body, blade, pose, progress, alpha).entries()) {
        this.heldBlades[i].setFrame(frame).setOrigin((weapon.flip ? ROAN_WEAPON_FRAME.width - gripX : gripX) / ROAN_WEAPON_FRAME.width,
          gripY / ROAN_WEAPON_FRAME.height).setPosition(weapon.x, weapon.y).setRotation(weapon.direction + Math.PI / 2)
          .setScale(weapon.scale).setFlipX(weapon.flip).setAlpha(alpha).setVisible(true);
      }
    }
    const ax = Math.cos(p.aim);
    const ay = Math.sin(p.aim);
    const aimMarker = this.playerImage.displayWidth / 2 + 2;
    if (sim.loadout.character !== 'lumen' && !activePose) g.fillStyle(PALETTE.playerOutline, 0.78).fillTriangle(
      p.x + ax * (aimMarker + 8), p.y + ay * (aimMarker + 8),
      p.x + ax * aimMarker - ay * 4, p.y + ay * aimMarker + ax * 4,
      p.x + ax * aimMarker + ay * 4, p.y + ay * aimMarker - ax * 4,
    );
    // 자동 조준 대상 표시 (청록 꺾쇠)
    const tg = sim.target;
    if (tg) {
      const rr = tg.r + 9;
      const rot = t * 3;
      g.lineStyle(2, PALETTE.player, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = rot + (i * Math.PI) / 2;
        g.beginPath();
        g.arc(tg.x, tg.y, rr, a - 0.35, a + 0.35);
        g.strokePath();
      }
    }
    // 흡수 범위 (은은하게)
    ground.lineStyle(1, PALETTE.gem, 0.12).strokeCircle(p.x, p.y, sim.stats.pickupRadius);

    // 9) 파티클
    for (const q of this.particles) {
      g.fillStyle(q.color, Math.max(0, q.life / q.max)).fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
  }

  private drawRoanAwakening(sim: GameSim): void {
    if (sim.roanAwakeningAt === null) return;
    const progress = (sim.elapsed - sim.roanAwakeningAt) / ROAN_AWAKENING_SECONDS;
    if (progress < 0 || progress >= 1) return;

    const { x, y, r } = sim.player;
    const fade = 1 - progress;
    const radius = r + 12 + 65 * (1 - fade ** 2);
    this.groundEffects.fillStyle(0x8551df, 0.18 * fade).fillCircle(x, y, radius);
    this.g.lineStyle(6, 0x402364, 0.8 * fade).strokeCircle(x, y, radius);
    this.g.lineStyle(2.5, 0xe9c2ff, fade).strokeCircle(x, y, radius);
    this.g.lineStyle(1.5, 0xffd77c, fade).strokeCircle(x, y, radius * 0.72);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      this.g.lineBetween(x + dx * (radius - 4), y + dy * (radius - 4),
        x + dx * (radius + 10 * fade), y + dy * (radius + 10 * fade));
    }
  }

  private updatePlayerMotion(p: Player, tick: number): void {
    if (this.motionTick === tick) return;
    const delta = Math.hypot(p.x - this.motionX, p.y - this.motionY);
    this.walking = delta > 0.03;
    this.walkDistance = this.walking ? (this.walkDistance + delta) % 24 : 0;
    this.motionTick = tick;
    this.motionX = p.x;
    this.motionY = p.y;
  }

  private drawFusionArt(index: number, art: FusionArt): void {
    const image = this.fusionImages[index] ??= this.add.image(0, 0, 'fusion-combat').setDepth(5.2);
    image.setFrame(art.frame).setOrigin(art.originX ?? 0.5, art.originY ?? 0.5).setPosition(art.x, art.y)
      .setScale(art.size / FUSION_ART_FRAME_SIZE).setRotation(art.rotation ?? 0).setAlpha(art.alpha).setVisible(true);
  }

  private hideUnusedFusions(count: number): void {
    for (let i = count; i < this.visibleFusions; i++) this.fusionImages[i].setVisible(false);
    this.visibleFusions = count;
  }

  private drawSwordSweep(sweep: NonNullable<GameSim['swordSweep']>, now: number): void {
    if (sweep.wave) {
      drawCrescentWave(this.groundEffects, this.weaponEffects, sweep, (now - sweep.at) / CRESCENT_WAVE_DURATION);
      return;
    }
    const progress = (now - sweep.at) / SWORD.sweepDuration;
    if (progress >= 1 || sweep.lineWidth !== undefined) return;
    const g = this.weaponEffects;
    const fade = (1 - progress) ** 1.6;
    const { x, y, range, motion, kind, color } = sweep;
    if (kind === 'shock') {
      this.groundEffects.fillStyle(color, fade * 0.16).fillCircle(x, y, range);
      g.lineStyle(3, color, fade * 0.8).strokeCircle(x, y, range * (0.6 + 0.4 * progress));
    } else if (motion === 'slam') {
      drawMaceImpact(this.groundEffects, g, sweep, progress);
    } else if (motion === 'spin') {
      drawFlailTrail(this.groundEffects, sweep, now - sweep.at, progress);
    } else {
      drawBladeSweep(this.groundEffects, g, sweep, progress);
    }
    for (const burst of sweep.blocked) {
      const radius = 5 + 16 * progress;
      g.lineStyle(2, 0xffdfab, fade);
      g.lineBetween(burst.x - radius, burst.y, burst.x + radius, burst.y);
      g.lineBetween(burst.x, burst.y - radius, burst.x, burst.y + radius);
    }
  }

  private drawWeapons(sim: GameSim | null): void {
    let count = 0;
    const ground = this.groundEffects;
    const g = this.weaponEffects;
    if (sim) {
      for (const d of sim.weapons.devices) {
        switch (d.kind) {
          case 'spear':
            drawSpearAim(ground, g, d.x, d.y, d.angle, d.r, d.age / d.duration);
            break;
          case 'barrier':
            drawRiftBarrier(ground, d, d.angle, d.r, weaponRankEffect('barrier', sim.stacks.barrier), d.duration - d.age, d.age);
            break;
          case 'flame':
            drawFlame(ground, g, d.x, d.y, d.r, d.age, d.duration, 0.5);
            break;
          case 'gravity':
            drawGravityPull(ground, d.x, d.y, d.r, d.age);
            this.weaponImage(count++, d.kind, d.x, d.y);
            break;
          case 'axe':
            ground.lineStyle(3, d.age < 0.72 ? 0xffbe71 : 0x99e8ed, 0.65)
              .lineBetween(d.x, d.y, d.x - Math.cos(d.angle) * 35, d.y - Math.sin(d.angle) * 35);
            this.weaponImage(count++, d.kind, d.x, d.y, { rotation: d.age * 19, scale: Math.min(1.9, 0.92 + d.r / 31) });
            break;
          case 'turret': {
            const opening = Math.min(1, d.age / 0.23);
            this.weaponImage(count++, d.kind, d.x, d.y - 6 * (1 - opening), { scale: 0.86 + opening * 0.43 });
            if (opening < 1) drawCastCharge(g, d.x, d.y, d.age, 1 - opening);
            drawFrostBarrel(g, d.x, d.y, d.angle);
            break;
          }
          case 'mine':
            this.weaponImage(count++, d.kind, d.x, d.y, { alpha: d.age >= (d.armAt ?? 0.4) ? 1 : 0.5 });
            break;
        }
      }
      for (const blade of sim.weapons.blades) {
        const angle = Math.atan2(blade.y - sim.player.y, blade.x - sim.player.x);
        ground.lineStyle(2, 0xb7d3ed, 0.56).beginPath()
          .arc(sim.player.x, sim.player.y, Math.hypot(blade.x - sim.player.x, blade.y - sim.player.y), angle - 0.47, angle - 0.1).strokePath();
        this.weaponImage(count++, 'orbit', blade.x, blade.y, { rotation: angle + Math.PI / 2, scale: 1.4 });
      }

      for (const fx of sim.weapons.effects) {
        if (fx.variant === 'resonance') continue;
        if (fx.kind === 'infection') {
          drawInfectionSmoke(g, fx);
          continue;
        }
        if (fx.kind === 'mine' || fx.kind === 'gravity') {
          if (fx.variant === 'maceQuake' || fx.variant === 'maceScar') {
            const age = fx.duration - fx.life;
            const delay = fx.variant === 'maceQuake' ? 0.08 : 0;
            if (age >= delay) drawMaceQuake(ground, g, fx.points[0], fx.radius, (age - delay) / (fx.duration - delay), fx.variant === 'maceScar');
          } else if (fx.variant === 'bleedBurst') {
            const { x, y } = fx.points[0];
            const alpha = fx.life / fx.duration;
            const t = 1 - alpha;
            ground.fillStyle(0x8a0f2a, alpha * 0.22).fillCircle(x, y, fx.radius * (0.4 + 0.6 * t));
            g.lineStyle(2, 0xff3d5e, alpha * 0.8).strokeCircle(x, y, fx.radius * (0.5 + 0.5 * t));
            for (let i = 0; i < 8; i++) {
              const angle = i * Math.PI / 4 + 0.3;
              const r = fx.radius * (0.3 + 0.65 * t);
              g.fillStyle(0xd61f45, alpha * 0.9).fillCircle(x + Math.cos(angle) * r, y + Math.sin(angle) * r, 2.5);
            }
          } else drawExplosion(ground, g, fx);
          continue;
        }
        if (fx.kind === 'mark' || (fx.kind === 'chain' && !fx.radius)) {
          drawLightning(g, fx);
          continue;
        }
        if (fx.kind === 'turret') {
          if (fx.variant === 'frostBurst') {
            drawFrostBurst(g, fx);
          } else drawFrostShot(g, fx);
          continue;
        }
        if (fx.kind === 'spear') {
          drawSpearStrike(g, fx);
          continue;
        }
        const alpha = fx.life / fx.duration;
        const start = fx.points[0];
        if (fx.kind === 'echo') {
          const opacity = fx.variant === 'echoCharge' ? 0.18 + (1 - alpha) * 0.59 : alpha * 0.87;
          this.weaponImage(count++, 'echo', start.x, start.y, { scale: 1.32, alpha: opacity, flipX: (fx.points[1]?.x ?? start.x) < start.x });
          drawEcho(ground, g, fx, opacity);
          continue;
        }
        const color = WEAPONS[fx.kind].color;
        if (fx.radius) {
          g.lineStyle(2, color, alpha * 0.85).strokeCircle(start.x, start.y, fx.radius);
          if (fx.radius >= 40) ground.fillStyle(color, alpha * 0.19).fillCircle(start.x, start.y, fx.radius);
        }
      }
      for (const enemy of sim.weapons.infected.keys()) {
        if (enemy.dead) continue;
        drawInfected(g, enemy.x, enemy.y, enemy.r, sim.elapsed, enemy.id);
      }
    }
    for (let i = count; i < this.visibleWeapons; i++) this.weaponImages[i].setVisible(false);
    this.visibleWeapons = count;
  }

  private weaponImage(index: number, kind: WeaponSprite, x: number, y: number,
    { rotation = 0, scale = 1, alpha = 1, flipX = false } = {}): void {
    const usesSheet = kind === 'mine' || kind === 'gravity';
    const texture = usesSheet ? 'weapon-effects' : `weapon-${kind}`;
    const frame = usesSheet ? WEAPON_FRAMES[kind] : undefined;
    let image = this.weaponImages[index];
    if (!image) {
      image = this.add.image(x, y, texture, frame).setDepth(4);
      this.weaponImages[index] = image;
    } else if (image.texture.key !== texture || (frame !== undefined && Number(image.frame.name) !== frame)) {
      image.setTexture(texture, frame);
    }
    image.setPosition(x, y).setRotation(rotation).setScale(scale).setAlpha(alpha).setFlipX(flipX).setVisible(true);
  }

  private drawEnemy(e: Enemy, index: number, sim: GameSim, t: number): void {
    const frame = e.kind === 'charger' && e.state === 'windup' ? ARENA_ACTOR_FRAMES.chargerWindup : ARENA_ACTOR_FRAMES[e.kind];
    let image = this.enemyImages[index];
    if (!image) {
      image = this.add.image(0, 0, this.arenaActors, frame).setDepth(2);
      this.enemyImages[index] = image;
    } else if (image.texture.key !== this.arenaActors) {
      image.setTexture(this.arenaActors, frame);
    } else if (Number(image.frame.name) !== frame) {
      image.setFrame(frame);
    }

    const aim = (e.kind === 'charger' && e.state !== 'move')
      || (e.kind === 'elite' && (e.state === 'windup' || e.state === 'dash'));
    const angle = aim ? Math.atan2(e.dy, e.dx) : Math.atan2(sim.player.y - e.y, sim.player.x - e.x);
    const bob = Math.round(Math.sin(t * 8 + e.id));
    const shake = e.state === 'windup' ? Math.sin(t * 60) * 1.7 : 0;
    this.groundEffects.fillStyle(0x070a11, 0.55).fillCircle(e.x, e.y + 2, e.r);
    const size = e.kind === 'elite' ? 72 : 48;
    image.setVisible(true).setPosition(e.x + shake, e.y + bob)
      .setFlipX(Math.cos(angle) < -0.15).setDisplaySize(size, size);
    if (e.basicResistance > 0) {
      this.groundEffects.lineStyle(2, 0xe2c9a3, 0.76).strokeCircle(e.x, e.y, e.r + 5);
    }
    if (e.reinforced) {
      const top = e.y - e.r - 7;
      this.g.lineStyle(2, 0xffb26c, 0.92).strokePoints([
        { x: e.x - 5, y: top + 3 }, { x: e.x, y: top }, { x: e.x + 5, y: top + 3 },
      ]);
    }
    if (e.flash > 0) image.setTintFill(PALETTE.hit);
    else image.clearTint();

    if (e.kind === 'spitter' && e.state === 'aim') {
      this.groundEffects.lineStyle(2, PALETTE.enemyShot, 0.85).strokeCircle(e.x, e.y, e.r * 1.24);
    }
    if (e.kind === 'elite') {
      const w = e.r * 2.2;
      this.g.fillStyle(0x000000, 0.7).fillRect(e.x - w / 2, e.y - e.r - 14, w, 5);
      this.g.fillStyle(PALETTE.eliteTrim, 1).fillRect(e.x - w / 2, e.y - e.r - 14, (w * Math.max(0, e.hp)) / e.maxHp, 5);
    }
  }

  private lineTelegraph(x: number, y: number, dx: number, dy: number, len: number, halfW: number, k: number): void {
    const g = this.g;
    const nx = -dy;
    const ny = dx;
    const pts = [
      { x: x + nx * halfW, y: y + ny * halfW },
      { x: x + nx * halfW + dx * len, y: y + ny * halfW + dy * len },
      { x: x - nx * halfW + dx * len, y: y - ny * halfW + dy * len },
      { x: x - nx * halfW, y: y - ny * halfW },
    ];
    this.groundEffects.fillStyle(0xd73f6c, 0.12 + 0.12 * k).fillPoints(pts, true);
    const at = (along: number, side: number) => ({ x: x + dx * along + nx * side, y: y + dy * along + ny * side });
    for (let start = 0; start < len; start += 22) {
      const end = Math.min(start + 13, len);
      g.lineStyle(2, 0xff8eb7, start <= len * k ? 0.95 : 0.58);
      for (const side of [-halfW, halfW]) g.strokePoints([at(start, side), at(end, side)]);
    }
    for (let start = 40; start < len; start += 64) {
      const width = Math.min(9, halfW * 0.62);
      g.lineStyle(2.5, 0xffb4d0, start <= len * k ? 1 : 0.55)
        .strokePoints([at(start - 7, -width), at(start + 3, 0), at(start - 7, width)]);
    }
  }

  private ringTelegraph(x: number, y: number, r: number, k: number): void {
    const g = this.groundEffects;
    const rr = r + 20 + 110 * k;
    g.fillStyle(PALETTE.telegraph, 0.1 + 0.2 * k).fillCircle(x, y, rr);
    g.lineStyle(3, PALETTE.telegraphEdge, 0.9).strokeCircle(x, y, rr);
  }
}
