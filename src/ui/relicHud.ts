import { RELICS, type RelicId } from '../config/relics';
import type { RelicIndicators } from '../core/relicIndicators';
import { relicChargeColor } from '../render/relicEffects';
import { el } from './dom';
import { relicArt } from './art';

interface IndicatorLabel {
  id: RelicId;
  value: string;
  stacks?: number;
  progress?: number;
  detail?: string;
}

const chargeNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

function description({ value, stacks, detail }: IndicatorLabel): string {
  return [value, stacks === undefined ? '' : `${stacks}중첩`, detail].filter(Boolean).join(' · ');
}

class IndicatorStrip {
  readonly root: HTMLElement;
  private readonly tiles = new Map<RelicId, HTMLButtonElement>();
  private readonly overflow: HTMLButtonElement;
  labels: IndicatorLabel[] = [];
  private displayed = '';

  constructor(
    className: string,
    readonly name: string,
    testId: string,
    private readonly compact: boolean,
    inspect: (id?: RelicId) => void,
  ) {
    this.root = el('div', { class: `hud-indicator-strip ${className} hidden`, role: 'group', 'aria-label': name, 'data-testid': testId });
    this.overflow = el('button', { type: 'button', class: 'hud-indicator hud-indicator-more ui-frame' });
    this.overflow.addEventListener('click', () => inspect());
    this.inspect = inspect;
  }

  private readonly inspect: (id?: RelicId) => void;

  render(labels: IndicatorLabel[]): void {
    const active = new Map(labels.map((label) => [label.id, label]));
    this.labels = [...this.labels.flatMap(({ id }) => active.has(id) ? [active.get(id)!] : []),
      ...labels.filter(({ id }) => !this.labels.some((prior) => prior.id === id))];
    const priority = this.compact
      ? [...this.labels].sort((a, b) => Number(b.progress === 1) - Number(a.progress === 1)
        || Number((b.progress ?? 0) > 0) - Number((a.progress ?? 0) > 0))
      : this.labels;
    const count = this.compact && priority.length > 3 ? 2 : priority.length;
    const visible = priority.slice(0, count);
    const shown = new Set(visible.map(({ id }) => id));
    for (const id of this.tiles.keys()) {
      if (!shown.has(id)) this.tiles.delete(id);
    }
    for (const { id, value, stacks, progress, detail } of visible) {
      let tile = this.tiles.get(id);
      if (!tile) {
        tile = el('button', { type: 'button', class: 'hud-indicator ui-frame', 'data-relic': id }, [
          relicArt(id), el('span', { class: 'hud-indicator-value' }), el('span', { class: 'hud-indicator-stacks' }),
        ]);
        tile.addEventListener('click', () => this.inspect(id));
        if (progress !== undefined) tile.style.setProperty('--charge-color', `#${relicChargeColor(id).toString(16).padStart(6, '0')}`);
        this.tiles.set(id, tile);
      }
      const text = tile.querySelector('.hud-indicator-value')!;
      const countNode = tile.querySelector('.hud-indicator-stacks')!;
      const stackText = stacks === undefined ? '' : `×${stacks}`;
      if (countNode.textContent !== stackText) countNode.textContent = stackText;
      if (text.textContent !== value) {
        text.textContent = value;
        if (progress !== undefined) tile.style.setProperty('--charge-fill', `${Math.floor(progress * 100)}%`);
      }
      const label = `${RELICS[id].name} · ${description({ id, value, stacks, detail })}`;
      if (tile.title !== label) {
        tile.title = label;
        tile.setAttribute('aria-label', label);
      }
    }
    const hidden = priority.length - visible.length;
    const visibleKey = `${visible.map(({ id }) => id).join(',')}:${hidden}`;
    if (this.displayed !== visibleKey) {
      this.displayed = visibleKey;
      if (hidden) {
        this.overflow.textContent = `+${hidden}`;
        this.overflow.setAttribute('aria-label', `${this.name} 전체 보기 (${priority.length}개)`);
      }
      this.root.replaceChildren(...visible.map(({ id }) => this.tiles.get(id)!), ...(hidden ? [this.overflow] : []));
    }
    this.root.classList.toggle('hidden', labels.length === 0);
  }
}

export class RelicHud {
  private readonly buffs: IndicatorStrip;
  private readonly charges: IndicatorStrip;
  private readonly detailTitle = el('strong');
  private readonly detailRows = el('dl');
  private readonly detail = el('section', { class: 'hud-indicator-detail ui-frame hidden', 'data-testid': 'hud-indicator-detail' });
  private selection?: { strip: IndicatorStrip; id?: RelicId };
  readonly root: HTMLElement;

  constructor(touch: boolean) {
    this.buffs = new IndicatorStrip('hud-buffs', '활성 유물 버프', 'hud-buffs', touch, (id) => this.open(this.buffs, id));
    this.charges = new IndicatorStrip('hud-charges', '유물 충전 진행률', 'hud-charges', touch, (id) => this.open(this.charges, id));
    const close = el('button', { type: 'button', text: '닫기' });
    close.addEventListener('click', () => this.close());
    this.detail.append(el('header', {}, [this.detailTitle, close]), this.detailRows);
    this.root = el('div', { class: 'hud-relic-indicators' }, [this.buffs.root, this.charges.root, this.detail]);
    document.addEventListener('pointerdown', (event) => {
      if (this.selection && event.target instanceof Node && !this.root.contains(event.target)) this.close();
    });
  }

  reset(): void {
    this.close();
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
    if (this.selection) this.updateDetail();
  }

  private open(strip: IndicatorStrip, id?: RelicId): void {
    this.selection = { strip, id };
    this.detailTitle.textContent = id ? RELICS[id].name : strip.name;
    this.detailRows.replaceChildren();
    this.detail.classList.remove('hidden');
    this.updateDetail();
  }

  private updateDetail(): void {
    if (!this.selection) return;
    const { id, strip } = this.selection;
    const shown = id ? strip.labels.filter((label) => label.id === id) : strip.labels;
    if (!shown.length) {
      this.close();
      return;
    }
    if (this.detailRows.childElementCount !== shown.length || shown.some((label, i) =>
      (this.detailRows.children[i] as HTMLElement).dataset.relic !== label.id)) {
      this.detailRows.replaceChildren(...shown.map(({ id: relic }) => el('div', { 'data-relic': relic }, [
        el('dt', { text: RELICS[relic].name }), el('dd'),
      ])));
    }
    shown.forEach((label, i) => {
      const node = this.detailRows.children[i].lastElementChild!;
      const text = description(label);
      if (node.textContent !== text) node.textContent = text;
    });
  }

  private close(): void {
    this.selection = undefined;
    this.detail.classList.add('hidden');
  }
}
