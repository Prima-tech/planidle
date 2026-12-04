import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { COIN_METALS, COIN_SHEETS, CoinMetal, coinWindow, compactCoinInt, splitCoins } from '../../utils/coins';

/**
 * Cantidad de dinero estilo WoW: [morado] [azul] [oro] [plata] [cobre], cada uno con su
 * moneda. Solo enseña los metales que no son 0 (0 → «0» de cobre).
 * `size` = lado del icono en px. `max` = cuántos metales como mucho (los más altos).
 * `metals` = N → SIEMPRE N metales seguidos (ver coinWindow); los que están a 0, atenuados.
 */
@Component({
  selector: 'app-coins',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="cn" [class.cn-after]="iconAfter" [style.--cn-size.px]="size">
    <span *ngIf="negative" class="cn-sign">-</span>
    <span class="cn-part" *ngFor="let p of parts" [attr.data-metal]="p.metal" [class.cn-zero]="p.zero">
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
    .cn-part.cn-zero { opacity: .45; }
    .cn-after .cn-part { flex-direction: row-reverse; }
  `],
})
export class CoinsComponent {
  @Input() size = 14;
  @Input() max = 3;
  /** Número delante y moneda detrás («12 ●»), como la bolsa del inventario. */
  @Input() iconAfter = false;
  parts: { metal: CoinMetal; sheet: string; text: string; zero: boolean }[] = [];
  negative = false;
  private _amount = 0;
  private _window: number | null = null;

  @Input() set metals(v: number | null | undefined) {
    this._window = v ? Math.max(1, Math.floor(v)) : null;
    this.build();
  }

  @Input() set amount(v: number | null | undefined) {
    this._amount = Number(v) || 0;
    this.build();
  }

  private build(): void {
    const n = this._amount;
    this.negative = n < 0;
    let shown: { metal: CoinMetal; value: number }[];
    if (this._window) {
      shown = coinWindow(n, this._window);
    } else {
      const s = splitCoins(n);
      shown = COIN_METALS.map(m => ({ metal: m.metal, value: s[m.metal] })).filter(p => p.value > 0);
      if (!shown.length) shown = [{ metal: 'copper', value: 0 }];
      shown = shown.slice(0, this.max);
    }
    this.parts = shown.map(p => ({
      metal: p.metal, sheet: COIN_SHEETS[p.metal], zero: !!this._window && p.value === 0,
      text: p.metal === 'purple' ? compactCoinInt(p.value) : String(p.value),
    }));
  }
}
