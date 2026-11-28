import { Component, EventEmitter, Input, Output } from '@angular/core';
import { OfflineGains, OfflineGainsService, AfkItemGain, MAX_OFFLINE_HOURS } from 'src/app/services/offline-gains.service';
import { sheetPos, sheetBgSize } from 'src/app/utils/item-icon.util';
import { enemySpriteStyle } from 'src/app/utils/enemy-sprite.utils';

/** Lado del retrato de la chapa de bajas (px) y escala del sprite dentro (se recorta el borde vacío). */
const PORTRAIT_PX = 28;
const PORTRAIT_SPRITE_PX = 36;

@Component({
  selector: 'app-offline-gains-modal',
  templateUrl: './offline-gains-modal.component.html',
  styleUrls: ['./offline-gains-modal.component.scss'],
  standalone: false,
})
export class OfflineGainsModalComponent {
  @Input()  gains!: OfflineGains;
  @Output() collected = new EventEmitter<OfflineGains>();

  readonly maxHours = MAX_OFFLINE_HOURS;

  constructor(private offlineGainsService: OfflineGainsService) {}

  get elapsedText(): string {
    return this.offlineGainsService.formatElapsed(this.gains.elapsedMs);
  }

  /** Relleno (0..1) de cada una de las casillas de tiempo: una por hora del tope AFK. */
  get pipFills(): number[] {
    if (this._pipsFor !== this.gains.elapsedMs) {
      this._pipsFor = this.gains.elapsedMs;
      const hours = Math.min(this.gains.elapsedMs / 3_600_000, MAX_OFFLINE_HOURS);
      this._pips = Array.from({ length: MAX_OFFLINE_HOURS }, (_, i) => Math.max(0, Math.min(1, hours - i)));
    }
    return this._pips;
  }
  private _pipsFor = -1;
  private _pips: number[] = [];

  /** Clave i18n de la actividad que estaba haciendo el personaje (cabecera del modal). */
  get activityLabelKey(): string {
    if (this.gains.kind === 'exploring') return 'ACTIVITY.EXPLORING';
    if (this.gains.kind === 'gathering') {
      return this.gains.gatherSkill === 'woodcutting' ? 'ACTIVITY.CHOPPING' : 'ACTIVITY.MINING';
    }
    return 'ACTIVITY.KILLING';
  }

  /** Primer frame (mirando abajo) del idle del enemigo, centrado en la chapa. */
  portraitStyle(enemyType: string): Record<string, string> {
    const off = `${-(PORTRAIT_SPRITE_PX - PORTRAIT_PX) / 2}px`;
    return { ...enemySpriteStyle(enemyType, PORTRAIT_SPRITE_PX), 'background-position': '0 0', left: off, top: off };
  }

  // Iconos del botín: recorte de spritesheet (iconSheet) o PNG suelto.
  dropSheetPos(d: AfkItemGain) { return sheetPos(d.entry.iconFrame, d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }
  dropSheetBg(d: AfkItemGain)  { return sheetBgSize(d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }

  collect() {
    this.collected.emit(this.gains);
  }
}
