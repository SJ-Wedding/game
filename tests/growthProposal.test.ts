import { describe, expect, it } from 'vitest';
import { PLAYER_BASE_STATS } from '../src/config/player';
import { PROGRESSION_CONFIG, levelGrowth } from '../src/config/progression';
import { FUSION_DAMAGE_MULTIPLIER } from '../src/config/weapons';
import { IDLE_INPUT } from '../src/core/types';
import { attackPicks } from '../src/core/upgrades';
import { makeSim } from './helpers';

const levelUp = (sim: ReturnType<typeof makeSim>) => {
  sim.gainXp((sim.xpNeeded - sim.xp) / sim.xpGainMultiplier);
  sim.step(IDLE_INPUT);
};

describe('성장·합체 개선', () => {
  it('기본 경험치 흡수 범위는 110, 합체 피해 배율은 ×2.2다', () => {
    expect(PLAYER_BASE_STATS.pickupRadius).toBe(110);
    expect(FUSION_DAMAGE_MULTIPLIER).toBe(2.2);
    for (const loadout of [undefined, { character: 'lumen', weapon: 'chain' } as const, { character: 'roan' } as const]) {
      expect(makeSim({ loadout }).stats.pickupRadius).toBe(110);
    }
  });

  it('레벨당 공격력 +1.5%, 최대 체력 +1%가 오르고 늘어난 최대 체력만큼 현재 체력도 찬다', () => {
    expect(levelGrowth(1)).toEqual({ damage: 1, maxHp: 1 });
    expect(levelGrowth(11).damage).toBeCloseTo(1.15);
    expect(levelGrowth(11).maxHp).toBeCloseTo(1.1);
    for (const loadout of [undefined, { character: 'lumen', weapon: 'turret' } as const, { character: 'roan' } as const]) {
      const sim = makeSim({ loadout, god: true });
      const damage = sim.stats.damage;
      const maxHp = sim.stats.maxHp;
      sim.player.hp = maxHp - 20;
      sim.gainXp(1e9 / sim.xpGainMultiplier);
      expect(sim.level).toBeGreaterThan(5);
      expect(sim.stats.damage).toBeCloseTo(damage * levelGrowth(sim.level).damage);
      expect(sim.stats.maxHp).toBeCloseTo(maxHp * levelGrowth(sim.level).maxHp);
      expect(sim.player.hp).toBeCloseTo(sim.stats.maxHp - 20);
    }
    expect(makeSim({ presetLevel: 21 }).stats.damage / makeSim().stats.damage).toBeCloseTo(1.3);
  });

  it('레벨업 선택을 마치고 전투가 재개되면 0.5초 무적, 연속 레벨업은 마지막에 한 번만 준다', () => {
    for (const loadout of [undefined, { character: 'lumen', weapon: 'chain' } as const]) {
      const sim = makeSim({ loadout });
      sim.gainXp(sim.xpFor(1) + sim.xpFor(2) + 1);
      sim.step(IDLE_INPUT);
      expect(sim.phase).toBe('levelup');
      expect(sim.pendingLevels).toBe(2);
      sim.choose(0);
      expect(sim.phase).toBe('levelup');
      expect(sim.player.invuln).toBe(0);
      while (sim.phase === 'levelup') sim.choose(0);
      expect(sim.player.invuln).toBe(PROGRESSION_CONFIG.levelUpInvuln);
      const hp = sim.player.hp;
      sim.hurtPlayer(10, '시험');
      expect(sim.player.hp).toBe(hp);
    }
    const longer = makeSim();
    levelUp(longer);
    longer.player.invuln = 1.2;
    while (longer.phase === 'levelup') longer.choose(0);
    expect(longer.player.invuln).toBe(1.2);
  });

  it('균열 사수는 3레벨부터 매 레벨 일반 2장 + 특수 무기 1장을 받는다', () => {
    const sim = makeSim({ seed: 5 });
    levelUp(sim);
    expect(sim.choices.every((c) => c.kind === 'upgrade' && c.def.weapon)).toBe(true);
    sim.choose(0);
    for (let level = 3; level <= 12; level++) {
      levelUp(sim);
      while (sim.phase === 'levelup' && sim.choices[0]?.kind !== 'upgrade') sim.choose(0);
      const weapons = sim.choices.filter((c) => c.kind === 'upgrade' && c.def.weapon);
      expect(weapons).toHaveLength(1);
      expect(sim.choices).toHaveLength(3);
      // 합체 카드가 뜨는 경우는 없어야 하는 초반 구간이므로 일반 카드만 고른다
      sim.choose(0);
      while (sim.phase === 'levelup') sim.choose(0);
    }
  });

  it('합체 짝은 두 무기 레벨 합이 높은(합체에 가까운) 쪽을 먼저 내고, 카드에 합체 재료 표시를 붙인다', () => {
    const sim = makeSim({ presetUpgrades: { chain: 3, mark: 1, mine: 1 } });
    expect(sim.fusionPartners()).toEqual(['mark']);
    expect(sim.fusionMaterialLabel('mark')).toBe('합체 재료: 뇌광 연쇄 (연쇄 번개 Lv 3)');
    expect(sim.fusionMaterialLabel('turret')).toBe('합체 재료: 빙결 지뢰진 (균열 지뢰 Lv 1)');
    expect(sim.fusionMaterialLabel('axe')).toBeNull();
    expect(makeSim({ loadout: { character: 'lumen', weapon: 'chain' } }).fusionMaterialLabel('mark')).toBeNull();
    const both = makeSim({ presetUpgrades: { chain: 1, mine: 1 } });
    expect(both.fusionPartners().sort()).toEqual(['chain', 'mark', 'mine', 'turret']);
  });

  it('공격 강화를 레벨 ÷ 4 개보다 적게 골랐으면 일반 카드 1장이 공격 강화로 보장된다', () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = makeSim({ seed, presetLevel: 11, presetUpgrades: { chain: 1 } });
      expect(attackPicks(sim.stacks)).toBe(0);
      levelUp(sim);
      const general = sim.choices.filter((c) => c.kind === 'upgrade' && !c.def.weapon);
      expect(general.some((c) => c.kind === 'upgrade' && c.def.category === 'attack')).toBe(true);
      checked++;
    }
    expect(checked).toBe(40);
    // 이미 충분히 골랐으면 보장하지 않는다 (공격 카드가 없는 후보도 나온다)
    const free = Array.from({ length: 40 }, (_, i) => {
      const sim = makeSim({ seed: i + 1, presetLevel: 11, presetUpgrades: { chain: 1, power: 3 } });
      levelUp(sim);
      return sim.choices.filter((c) => c.kind === 'upgrade' && !c.def.weapon).some((c) => c.kind === 'upgrade' && c.def.category === 'attack');
    });
    expect(free.some((hasAttack) => !hasAttack)).toBe(true);
  });
});
