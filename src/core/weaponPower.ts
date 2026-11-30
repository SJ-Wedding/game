/** 발동한 무기에 귀속되는 일회성 유물 배율 */
export interface WeaponPower {
  readonly damage: number;
  readonly area: number;
}

export const NORMAL_POWER: WeaponPower = { damage: 1, area: 1 };
export const OVERCHARGED_POWER: WeaponPower = { damage: 2.5, area: 1.3 };
