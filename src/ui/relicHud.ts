import { RELICS, type RelicId } from '../config/relics';
import type { RelicIndicators } from '../core/relicIndicators';
import { relicChargeColor } from '../render/relicEffects';
import { el } from './dom';
import { relicArt } from './art';

interface IndicatorTile {
  node: HTMLElement;
  value: HTMLElement;
  stacks: HTMLElement;
}

interface IndicatorLabel {
  id: RelicId;
  value: string;
  stacks?: number;
  progress?: number;
  detail?: string;
}

const chargeNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

class IndicatorStrip {
  readonly root: HTMLElement;
  private readonly tiles = new Map<RelicId, IndicatorTile>();

  constructor(className: string, label: string, testId: string) {
    this.root = el('div', { class: `hud-indicator-strip ${className} hidden`, role: 'group', 'aria-label': label, 'data-testid': testId });
  }

  render(labels: IndicatorLabel[]): void {
    for (const [id, tile] of this.tiles) {
      if (!labels.some((label) => label.id === id)) {
        tile.node.remove();
        this.tiles.delete(id);
      }
    }
    for (const { id, value, stacks, progress, detail } of labels) {
      let tile = this.tiles.get(id);
      if (!tile) {
        const valueNode = el('span', { class: 'hud-indicator-value' });
        const stacksNode = el('span', { class: 'hud-indicator-stacks' });
        const node = el('div', { class: 'hud-indicator ui-frame', role: 'img', 'data-relic': id }, [relicArt(id), valueNode, stacksNode]);
        if (progress !== undefined) node.style.setProperty('--charge-color', `#${relicChargeColor(id).toString(16).padStart(6, '0')}`);
        this.root.append(node);
        tile = { node, value: valueNode, stacks: stacksNode };
        this.tiles.set(id, tile);
      }
      const count = stacks === undefined ? '' : `×${stacks}`;
      if (tile.stacks.textContent !== count) tile.stacks.textContent = count;
      const label = `${RELICS[id].name} · ${value}${count ? ` · ${stacks}중첩` : ''}${detail ? ` · ${detail}` : ''}`;
      if (tile.value.textContent !== value) {
        tile.value.textContent = value;
        if (progress !== undefined) tile.node.style.setProperty('--charge-fill', `${Math.floor(progress * 100)}%`);
      }
      if (tile.node.title !== label) {
        tile.node.title = label;
        tile.node.setAttribute('aria-label', label);
      }
    }
    this.root.classList.toggle('hidden', labels.length === 0);
  }
}

export class RelicHud {
  private readonly buffs = new IndicatorStrip('hud-buffs', '활성 유물 버프', 'hud-buffs');
  private readonly charges = new IndicatorStrip('hud-charges', '유물 충전 진행률', 'hud-charges');
  readonly root = el('div', { class: 'hud-relic-indicators' }, [this.buffs.root, this.charges.root]);

  reset(): void {
    this.buffs.render([]);
    this.charges.render([]);
  }

  update(indicators: RelicIndicators): void {
    this.buffs.render(indicators.buffs.map(({ id, seconds, stacks }) => ({
      id, value: seconds === undefined ? '활성' : `${(Math.ceil(seconds * 10) / 10).toFixed(1)}초`, stacks,
    })));
    this.charges.render(indicators.charges.map(({ id, value, target, progress }) => ({
      id, value: progress === 1 ? '준비' : `${Math.floor(progress * 100)}%`, progress,
      detail: `${chargeNumber.format(value)} / ${chargeNumber.format(target)}`,
    })));
  }
}
