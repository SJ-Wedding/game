import type { RelicId } from '../config/relics';
import { clamp } from './math';

export interface RelicBuff {
  id: RelicId;
  seconds?: number;
  stacks?: number;
}

export interface RelicCharge {
  id: RelicId;
  value: number;
  target: number;
  progress: number;
}

/** 현재 전투 시간 기준으로 읽은 유물 효과. 표시를 읽어도 전투 상태는 바뀌지 않는다. */
export class RelicIndicators {
  readonly buffs: RelicBuff[] = [];
  readonly charges: RelicCharge[] = [];

  constructor(private readonly now: number) {}

  active(id: RelicId, stacks?: number): void {
    this.buffs.push({ id, stacks });
  }

  timed(id: RelicId, until: number, stacks?: number): void {
    if (until > this.now) this.buffs.push({ id, seconds: until - this.now, stacks });
  }

  charge(id: RelicId, value: number, target: number): void {
    const current = clamp(value, 0, target);
    this.charges.push({ id, value: current, target, progress: current / target });
  }

  cooldown(id: RelicId, readyAt: number, interval: number): void {
    this.charge(id, this.now - (readyAt - interval), interval);
  }
}
