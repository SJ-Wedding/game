/**
 * 플레이어 시작 능력치 (영구 강화 0 기준).
 * 계산 순서: 시작 능력치 → 영구 강화(meta.ts, 토큰 상점) → 이번 판 강화(upgrades.ts × 등급)
 * v0.3.0 에서 시작 능력치를 낮추고, 영구 강화로 되찾도록 바꿨다.
 */
export const PLAYER_BASE_STATS = {
  /** 최대 체력 */
  maxHp: 100,
  /** 이동 속도(px/초) */
  moveSpeed: 190,
  /** 투사체 1발 피해량 */
  damage: 9,
  /** 초당 공격 횟수 */
  fireRate: 1.2,
  /** 한 번 공격할 때 나가는 투사체 수 */
  projectileCount: 1,
  /** 여러 발일 때 투사체 사이 각도(도) */
  spreadDeg: 9,
  /** 투사체 속도(px/초) */
  projectileSpeed: 660,
  /** 투사체 사거리(px). 사거리 / 속도 = 투사체 수명 */
  projectileRange: 580,
  /** 투사체 반지름(px) */
  projectileRadius: 6,
  /** 회피 재사용 대기시간(초) */
  dodgeCooldown: 3.0,
  /** 회피(대시) 지속 시간(초) */
  dodgeDuration: 0.2,
  /** 회피 중 이동 속도(px/초) */
  dodgeSpeed: 680,
  /** 회피 시작부터 무적인 시간(초). 회피 지속시간보다 약간 길게 둔다. */
  dodgeInvuln: 0.32,
  /** 피격 후 무적 시간(초) */
  hurtInvuln: 0.6,
  /** 초당 체력 재생량 */
  regen: 0,
  /** 받는 피해 배율 (1 = 100%) */
  damageTaken: 1,
  /** 경험치 보석을 끌어당기는 거리(px) */
  pickupRadius: 110,
  /** 경험치 획득 배율 (1 = 100%) */
  xpGain: 1,
  luck: 0,
};

export type StatKey = keyof typeof PLAYER_BASE_STATS;
export type PlayerStats = Record<StatKey, number>;

/** 능력치와 무관한 플레이어 고정 값 */
export const PLAYER_BODY = {
  /** 충돌 반지름(px) */
  radius: 14,
} as const;

/**
 * 자동 전투. enabled 가 true 면 마우스 조준·클릭 없이
 * 사거리(range) 안의 가장 가까운 적(보스 포함)을 자동으로 조준하고 계속 공격한다.
 * false 로 바꾸면 마우스 조준 + 좌클릭 유지 공격 방식으로 돌아간다.
 */
export const AUTO_COMBAT = {
  enabled: true,
  /** 자동 조준 거리(px, 적 몸 가장자리 기준). 투사체 사거리보다 약간 짧게 둔다. */
  range: 540,
};

/** 원거리 공격은 중반부터 화면 너머까지 점차 닿는다. */
export const COMBAT_REACH = {
  start: 180,
  peak: 420,
  bonus: 510,
  pierceAt: 300,
} as const;
