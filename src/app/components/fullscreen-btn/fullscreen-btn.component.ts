import { Component, NgZone, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Capacitor } from '@capacitor/core';

/** Botón de pantalla completa para el NAVEGADOR (login, selección de personaje…).
 *  En la APK no sale (ya va a pantalla completa), ni si el navegador no lo soporta
 *  (iPhone Safari). Al maximizar intenta bloquear el giro en horizontal.
 *  Estilo del patrón de menús (src/theme/_menus.scss). Sin maximizar lleva el brillo
 *  dorado de la mochila (.guide-glow, global.scss). Lo posiciona el padre. */
@Component({
  selector: 'app-fullscreen-btn',
  standalone: true,
  imports: [CommonModule, IonicModule, TranslateModule],
  template: `
    <button *ngIf="canFullscreen" type="button" class="fsb" [class.guide-glow]="!isFullscreen"
            [attr.aria-label]="(isFullscreen ? 'COMMON.FULLSCREEN_EXIT' : 'COMMON.FULLSCREEN') | translate"
            [title]="(isFullscreen ? 'COMMON.FULLSCREEN_EXIT' : 'COMMON.FULLSCREEN') | translate"
            (click)="toggle()">
      <ion-icon [name]="isFullscreen ? 'contract-outline' : 'expand-outline'"></ion-icon>
    </button>`,
  styleUrls: ['./fullscreen-btn.component.scss'],
})
export class FullscreenBtnComponent implements OnDestroy {
  private zone = inject(NgZone);
  readonly canFullscreen = !Capacitor.isNativePlatform() && !!document.documentElement.requestFullscreen;
  isFullscreen = !!document.fullscreenElement;
  private onFsChange = () => this.zone.run(() => { this.isFullscreen = !!document.fullscreenElement; });

  constructor() { document.addEventListener('fullscreenchange', this.onFsChange); }
  ngOnDestroy(): void { document.removeEventListener('fullscreenchange', this.onFsChange); }

  async toggle(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        (screen.orientation as any)?.unlock?.();
      } else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        await (screen.orientation as any)?.lock?.('landscape').catch((): void => undefined);
      }
    } catch { /* el navegador lo rechazó: no pasa nada */ }
  }
}
