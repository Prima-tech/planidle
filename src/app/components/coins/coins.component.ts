import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { COIN_METALS, COIN_SHEETS, CoinMetal, compactCoinInt, splitCoins } from '../../utils/coins';

/**
 * Cantidad de dinero estilo WoW: [morado] [azul] [oro] [plata] [cobre], cada uno con su
 * moneda. Solo enseña los metales que no son 0 (0 → «0» de cobre).
 * `size` = lado del icono en px. `max` = cuántos metales como mucho (los más altos).
 */
@Component({
  selector: 'app-coins',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="cn" [style.--cn-size.px]="size">
    <span *ngIf="negative" class="cn-sign">-</span>
    <span class="cn-part" *ngFor="let p of parts" [attr.data-metal]="p.metal">
      <span class="cn-icon" [style.background-image]="'url(' + p.sheet + ')'"></span><span class="cn-num">{{ p.text }}</span>
    </span>
  </span>`,
  styles: [`
    :host { display: inline-flex; vertical-align: middle; }
    .cn { display: inline-flex; align-items: center; gap: .35em; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .cn-part { display: inline-flex; align-items: center; gap: .15em; }
    .cn-icon {
      width: var(--cn-size, 14px); height: var(--cn-size, 14px); flex: 0 0 auto;
      background-size: calc(var(--cn-size, 14px) * 5) var(--cn-size, 14px);
      background-position: 0 0; background-repeat: no-repeat; image-rendering: pixelated;
    }
    .cn-part[data-metal="silver"] .cn-num { color: inherit; }
  `],
})
export class CoinsComponent {
  @Input() size = 14;
  @Input() max = 3;
  parts: { metal: CoinMetal; sheet: string; text: string }[] = [];
  negative = false;

  @Input() set amount(v: number | null | undefined) {
    const n = Number(v) || 0;
    this.negative = n < 0;
    const s = splitCoins(n);
    const all = COIN_METALS.map(m => ({ metal: m.metal, value: s[m.metal] }));
    let shown = all.filter(p => p.value > 0);
    if (!shown.length) shown = [{ metal: 'copper', value: 0 }];
    this.parts = shown.slice(0, this.max).map(p => ({
      metal: p.metal, sheet: COIN_SHEETS[p.metal],
      text: p.metal === 'purple' ? compactCoinInt(p.value) : String(p.value),
    }));
  }
}
