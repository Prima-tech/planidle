import { coinsText } from '../../utils/coins';
import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { SawmillOutput, SawmillService, SawmillStreakInfo, SawmillSurprise } from 'src/app/services/sawmill.service';
import { WorkbenchRecipe } from 'src/app/services/workbench.service';
import { WorkbenchWindowComponent } from '../workbench-window/workbench-window.component';

/**
 * Ventana de la MESA DE LEÑADOR: la de la mesa de trabajo (libro de recetas + detalle +
 * pestaña de mejoras) con su mecánica propia: se sierra MANTENIENDO apretado «Serrar»
 * (golpes que se aceleran; cada golpe sacude el objeto), lo serrado cae en la bandeja de
 * la mesa y se anuncia cada tronco sorpresa. La lógica está en SawmillService.
 */
@Component({
  selector: 'app-sawmill-window',
  templateUrl: '../workbench-window/workbench-window.component.html',
  styleUrls: ['../workbench-window/workbench-window.component.scss'],
  standalone: false,
})
export class SawmillWindowComponent extends WorkbenchWindowComponent implements OnInit, OnDestroy {
  protected static override service = SawmillService;
  protected static override titleKey = 'SAWMILL.TITLE';
  protected static override craftKey = 'SAWMILL.SAW';

  private translate = inject(TranslateService);
  private subs = new Subscription();
  private surpriseTimer?: ReturnType<typeof setTimeout>;
  private heatRaf = 0;

  private get saw(): SawmillService { return this.wb as SawmillService; }

  override readonly holdMode = true;
  override get streakInfo(): SawmillStreakInfo { return this.saw.streakInfo; }
  override get outputList(): SawmillOutput[] { return this.saw.outputView; }
  override collectOutput(): void { this.saw.collectOutput(); }

  override holdStart(r: WorkbenchRecipe, ev: Event): void {
    ev.preventDefault();
    // El puntero queda capturado: aunque el dedo se salga un poco del botón, sigue apretado.
    const pe = ev as PointerEvent;
    (pe.target as HTMLElement)?.setPointerCapture?.(pe.pointerId);
    this.saw.hold(r);
  }
  override holdEnd(): void { this.saw.release(); }

  /** Cambiar de app / bloquear la pantalla suelta el botón. */
  @HostListener('window:blur')
  @HostListener('document:visibilitychange')
  onLoseFocus(): void { this.saw.release(); }

  ngOnInit(): void {
    this.subs.add(this.saw.surprise$.subscribe(s => {
      this.surpriseText = this.describe(s);
      clearTimeout(this.surpriseTimer);
      this.surpriseTimer = setTimeout(() => { this.surpriseText = null; this.cdr.markForCheck(); }, 3500);
    }));
    this.subs.add(this.saw.strike$.subscribe(plank => this.hitFx(plank)));
    // Acelerador: el relleno del botón sigue el ritmo cada frame (fuera de Angular).
    this.zone.runOutsideAngular(() => {
      const el = this.host.nativeElement as HTMLElement;
      const loop = () => {
        el.style.setProperty('--saw-heat', this.saw.heat.toFixed(3));
        this.heatRaf = requestAnimationFrame(loop);
      };
      this.heatRaf = requestAnimationFrame(loop);
    });
  }

  /** Golpe: el objeto da un respingo (más fuerte si con él sale una tabla) y el móvil vibra. */
  private hitFx(plank: boolean): void {
    const root = this.host.nativeElement as HTMLElement;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const box = root.querySelector('.wbw-crucible') as HTMLElement | null;
    if (box && !reduce) {
      const d = plank ? 4 : 2;
      box.animate(
        [{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${d}px,${d}px) rotate(${d}deg)` },
         { transform: `translate(-${d / 2}px,-1px) rotate(-${d / 2}deg)` }, { transform: 'translate(0,0) rotate(0)' }],
        { duration: plank ? 170 : 90, easing: 'ease-out' });
      if (plank) box.animate([{ boxShadow: '0 0 0 2px #ffd79a, 0 0 14px rgba(255,200,80,.9)' }, { boxShadow: '0 0 0 2px #6b6357, 0 0 0 rgba(0,0,0,0)' }], { duration: 350 });
    }
    const btn = root.querySelector('.wbw-hold') as HTMLElement | null;
    if (btn && !reduce) btn.animate([{ transform: 'translateY(2px)' }, { transform: 'translateY(0)' }], { duration: 80 });
    try { navigator.vibrate?.(plank ? 18 : 6); } catch { /* sin vibración */ }
  }

  private describe(s: SawmillSurprise): string {
    const key = 'SAWMILL.SURP.' + s.kind.toUpperCase();
    const n = s.kind === 'gold' ? coinsText(s.amount, this.translate.currentLang || 'es') : s.amount;
    return this.translate.instant(key, { n, item: s.item ?? '' });
  }

  override ngOnDestroy(): void {
    super.ngOnDestroy();
    this.saw.release();
    this.subs.unsubscribe();
    clearTimeout(this.surpriseTimer);
    cancelAnimationFrame(this.heatRaf);
  }
}
