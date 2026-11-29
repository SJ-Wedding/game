import { describe, expect, it } from 'vitest';
import { BOSS_CONFIG } from '../src/config/boss';
import { DIFFICULTY, ENEMY_CONFIG, ENEMY_SCALING } from '../src/config/enemies';
import { createEnemy } from '../src/core/enemies';
import { RUN_CONFIG } from '../src/config/run';
import { IDLE_INPUT } from '../src/core/types';
import { makeSim, runTicks, runUntil } from './helpers';

const BOSS_TICK = RUN_CONFIG.bossAt * RUN_CONFIG.tickRate;

describe('보스 등장', () => {
  it('처음부터 진행하면 정확히 bossAt(13:30)에 보스가 등장한다', () => {
    const sim = makeSim({ seed: 7, god: true });
    runUntil(sim, RUN_CONFIG.bossAt - 1 / RUN_CONFIG.tickRate);
    expect(sim.tick).toBe(BOSS_TICK - 1);
    expect(sim.bossSpawned).toBe(false);
    expect(sim.boss).toBeNull();
    runTicks(sim, 1);
    expect(sim.tick).toBe(BOSS_TICK);
    expect(sim.bossSpawned).toBe(true);
    expect(sim.boss?.hp).toBe(BOSS_CONFIG.hp * DIFFICULTY.hard.health);
    expect(sim.spawnLog.filter((r) => r.kind === 'boss')).toHaveLength(1);
  });

  it('보스는 한 번만 등장한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt - 2, god: true });
    runUntil(sim, RUN_CONFIG.timeLimit - 1);
    expect(sim.spawnLog.filter((r) => r.kind === 'boss')).toHaveLength(1);
  });

  it('보스 시각 이후로 시작하면 보스가 즉시 등장한다 (개발용 시작 구간)', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt + 10 });
    expect(sim.boss).not.toBeNull();
  });

  it('등장 연출 중에는 피해를 받지 않는다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt, god: true });
    const boss = sim.boss!;
    expect(boss.state).toBe('enter');
    sim.damageBoss(500);
    expect(boss.hp).toBe(boss.maxHp);
  });

  it('잿불 군주는 체력과 공격력이 10배이며 기본 사격에 강화된 방어력을 적용한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt });
    const boss = sim.boss!;
    expect(boss.maxHp).toBe(105000);
    expect([BOSS_CONFIG.contactDamage, BOSS_CONFIG.ring.damage, BOSS_CONFIG.charge.damage, BOSS_CONFIG.meteor.damage]
      .map((d) => d * sim.monster.attack)).toEqual([200, 140, 260, 220]);
    boss.state = 'idle';
    sim.damageBoss(100, 'basic');
    expect(boss.maxHp - boss.hp).toBeCloseTo(37.5);
  });

  it('보통 난이도의 잿불 군주는 체력 ×6, 공격력 ×4다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt, difficulty: 'normal' });
    const boss = sim.boss!;
    expect(boss.maxHp).toBe(63000);
    expect(BOSS_CONFIG.contactDamage * sim.monster.attack).toBe(80);
  });

  it('체력이 60%가 되면 2페이즈로 전환한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt, god: true });
    runTicks(sim, 120);
    sim.damageBoss(sim.boss!.maxHp * 0.4);
    sim.step(IDLE_INPUT);
    expect(sim.boss!.phase).toBe(2);
    expect(sim.boss!.state).toBe('phaseShift');
  });
});

describe('승리와 패배', () => {
  it.each([[0, true], [85, true], [88, false]] as const)('낙화 중심에서 %dpx 떨어진 플레이어의 폭발 피해 판정은 %s이다', (distance, hit) => {
    const sim = makeSim();
    const { x, y, hp } = sim.player;
    const { radius, delay, damage } = BOSS_CONFIG.meteor;
    sim.addHazard(x + distance, y, radius, delay, damage, BOSS_CONFIG.attackNames.meteor);
    runUntil(sim, delay - 1 / RUN_CONFIG.tickRate);
    expect(sim.player.hp).toBe(hp);
    runTicks(sim, 2);
    expect(sim.player.hp).toBe(hit ? Math.max(0, hp - damage) : hp);
    expect(sim.lastDamageSource).toBe(hit ? BOSS_CONFIG.attackNames.meteor : null);
  });

  it('보스를 처치하면 즉시 승리한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.bossAt, god: true });
    runTicks(sim, 120); // 등장 연출 이후
    sim.damageBoss(sim.boss!.maxHp);
    sim.step(IDLE_INPUT);
    expect(sim.phase).toBe('ended');
    expect(sim.result?.outcome).toBe('victory');
    expect(sim.result?.cause).toBe('boss');
    expect(sim.result?.survivalTime).toBeLessThan(RUN_CONFIG.timeLimit);
    const t = sim.elapsed;
    sim.step(IDLE_INPUT);
    expect(sim.elapsed).toBe(t); // 종료 후 시간 정지
  });

  it('15:00에 보스가 살아 있으면 강화 돌격수 연장전으로 진입한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.timeLimit - 3, god: true });
    sim.player.fireCd = Infinity;
    runUntil(sim, RUN_CONFIG.timeLimit - 1 / RUN_CONFIG.tickRate);
    expect(sim.overtime).toBe(false);
    runTicks(sim, 1);
    expect(sim.overtime).toBe(true);
    expect(sim.phase).toBe('combat');
    expect(sim.result).toBeNull();
    runTicks(sim, 180);
    const spawned = sim.spawnLog.filter((entry) => entry.tick >= RUN_CONFIG.timeLimit * RUN_CONFIG.tickRate);
    expect(spawned.length).toBeGreaterThan(0);
    expect(spawned.every((entry) => entry.kind === 'charger')).toBe(true);
    const normal = createEnemy(0, 'charger', 1000, 1000, RUN_CONFIG.timeLimit - 1 / RUN_CONFIG.tickRate);
    const overtime = createEnemy(0, 'charger', 1000, 1000, RUN_CONFIG.timeLimit);
    const scaledHp = ENEMY_CONFIG.charger.hp * (1 + ENEMY_SCALING.hpPerMinute * RUN_CONFIG.timeLimit / 60);
    expect(overtime.maxHp).toBe(10 * Math.round(scaledHp * 1.5));
    expect(overtime.dmgMul).toBeCloseTo(normal.dmgMul * 2, 3);
  });

  it('연장전에서 보스를 처치해도 승리한다', () => {
    const sim = makeSim({ startTime: RUN_CONFIG.timeLimit, god: true });
    runTicks(sim, 120);
    sim.damageBoss(sim.boss!.maxHp);
    sim.step(IDLE_INPUT);
    expect(sim.result).toMatchObject({ outcome: 'victory', cause: 'boss' });
    expect(sim.result!.survivalTime).toBeGreaterThan(RUN_CONFIG.timeLimit);
  });

  it('사망하면 마지막으로 맞은 공격이 원인으로 기록된다', () => {
    const sim = makeSim();
    sim.hurtPlayer(9999, '시험용 공격');
    sim.step(IDLE_INPUT);
    expect(sim.result).toMatchObject({ outcome: 'defeat', cause: 'death', killedBy: '시험용 공격' });
  });

  it('충돌, 돌진, 투사체, 장판을 구분하고 실제로 잃은 체력만 기록한다', () => {
    const sim = makeSim({ difficulty: 'normal' });
    const p = sim.player;
    sim.relics.acquire('calmShield');
    sim.tick = 8 * RUN_CONFIG.tickRate;
    sim.hurtPlayer(9999, '막힌 투사체', 'shot');
    expect(p.hp).toBe(sim.relics.maxHp);

    const chaser = sim.spawnEnemy('chaser', p.x, p.y);
    p.invuln = 0;
    sim.step(IDLE_INPUT);
    sim.enemies.length = 0;

    const charger = sim.spawnEnemy('charger', p.x, p.y);
    charger.state = 'dash';
    charger.timer = 0; // 돌진 중 맞았으면 같은 틱에 회복 상태가 되어도 돌진으로 기록한다
    p.hp = sim.relics.maxHp;
    p.invuln = 0;
    sim.step(IDLE_INPUT);
    expect(charger.state).toBe('recover');
    sim.enemies.length = 0;

    const shot = ENEMY_CONFIG.spitter.attackNames.shot;
    sim.spawnEnemyShot(p.x, p.y, 0, 0, 9, 4, shot);
    p.hp = sim.relics.maxHp;
    p.invuln = 0;
    sim.step(IDLE_INPUT);

    const meteor = BOSS_CONFIG.attackNames.meteor;
    sim.addHazard(p.x, p.y, 40, 0, 9999, meteor);
    p.hp = 7;
    p.invuln = 0;
    sim.step(IDLE_INPUT);
    expect(sim.result).toMatchObject({
      cause: 'death', killedBy: meteor, killedByKind: 'hazard',
      receivedAttacks: [
        { kind: 'contact', source: ENEMY_CONFIG.chaser.attackNames.contact, hits: 1, damage: ENEMY_CONFIG.chaser.contactDamage * chaser.dmgMul },
        { kind: 'charge', source: ENEMY_CONFIG.charger.attackNames.dash, hits: 1, damage: ENEMY_CONFIG.charger.dashDamage * charger.dmgMul },
        { kind: 'shot', source: shot, hits: 1, damage: 9 },
        { kind: 'hazard', source: meteor, hits: 1, damage: 7 },
      ],
    });
  });

  it('회피 중에는 피해를 받지 않는다', () => {
    const sim = makeSim();
    sim.step({ ...IDLE_INPUT, dodge: true, moveX: 1 });
    expect(sim.hurtPlayer(50, 'x')).toBe(false);
    expect(sim.player.hp).toBe(sim.stats.maxHp);
  });
});

describe('난이도', () => {
  it('보통은 몬스터 체력 ×6 · 공격력 ×4, 어려움은 ×10 · ×10이다', () => {
    const normal = createEnemy(0, 'chaser', 0, 0, 0, DIFFICULTY.normal);
    const hard = createEnemy(0, 'chaser', 0, 0, 0, DIFFICULTY.hard);
    expect(normal.maxHp / hard.maxHp).toBeCloseTo(0.6);
    expect(normal.dmgMul / hard.dmgMul).toBeCloseTo(0.4);
    expect(normal.maxHp).toBe(90);
  });

  it('보통의 방어력은 ×3이라 같은 공격이 더 많이 들어간다', () => {
    const hit = (difficulty: 'normal' | 'hard') => {
      const sim = makeSim({ startTime: RUN_CONFIG.bossAt, difficulty });
      const boss = sim.boss!;
      boss.state = 'idle';
      sim.damageBoss(100, 'basic');
      return boss.maxHp - boss.hp;
    };
    expect(hit('normal')).toBeGreaterThan(hit('hard'));
  });

  it('난이도를 정하지 않은 시뮬레이션은 어려움이며 결과에 난이도를 남긴다', () => {
    expect(makeSim().difficulty).toBe('hard');
    expect(makeSim({ difficulty: 'normal' }).monster).toBe(DIFFICULTY.normal);
  });
});
