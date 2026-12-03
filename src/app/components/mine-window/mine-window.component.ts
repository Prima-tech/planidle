import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { MINERS, MINE_DUST_ICON, MINE_MILESTONE, MINE_PERMS, MINE_UPGRADES, MineDigReward, MineHit, MinePermId, MineService, MineUpgradeId, mineFmt } from 'src/app/services/mine.service';

type MineTab = 'mineros' | 'capataz' | 'excavar' | 'permanentes';
type BuyMode = 1 | 10 | 'max';

/** Icono de un objeto del catálogo: imagen suelta o recorte de una hoja. */
interface OreIcon { img: string | null; sheet: string | null; cols: number; frame: number; }

/** Caras de los mineros: la cabeza del cuerpo mirando al frente (fila 10 de la hoja LPC). */
const FACES = ['orc', 'guts', 'rake', 'kugo', 'italien'];

/**
 * Ventana de la MINA (idle con reinicio, ver MineService), en UNA sola ventana (diseño B «Corte de
 * la mina»): la cantera arriba (MinePitComponent), debajo el pozo con las galerías de los mineros o
 * la pestaña elegida, y a la derecha el profundímetro (progreso y botón de bajar). Pestañas flotantes:
 *  - Mineros: cada minero es una barra que se llena y suelta polvo. Se contratan uno tras
 *    otro y se suben de nivel con polvo; tocar a un minero le adelanta el golpe.
 *  - Capataz: mejoras para todos los mineros (ritmo, crítico, toque), también con polvo.
 *  - Bajar de piso (desde el profundímetro): el reinicio. Da fósiles y las MENAS del piso; borra polvo, mineros y capataz.
 *  - Permanentes: lo que se compra con fósiles.
 * Las barras y el contador de polvo se pintan POR FOTOGRAMA, fuera de Angular (sin detección
 * de cambios 60 veces por segundo); el resto se repinta cuando el servicio avisa.
 */
@Component({
  selector: 'app-mine-window',
  templateUrl: './mine-window.component.html',
  styleUrls: ['./mine-window.component.scss'],
  standalone: false,
})
export class MineWindowComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly mine = inject(MineService);
  private cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private subs = new Subscription();
  private raf = 0;
  /** Polvo que enseña el contador: persigue al real para que se vea subir. */
  private shownDust = 0;
  private lastFloat: number[] = [];
  private offlineTimer?: ReturnType<typeof setTimeout>;

  tab: MineTab = 'mineros';
  buyMode: BuyMode = 1;
  /** Mejora permanente elegida (su ficha sale abajo). */
  permSel: MinePermId = 'prod';
  /** Confirmación de bajar: el primer toque pregunta, el segundo baja. */
  digArmed = false;
  /** Aviso del polvo juntado con el juego cerrado (unos segundos al abrir). */
  offline: string | null = null;
  /** Lo ganado en la última bajada (se enseña en Mineros hasta que se toca). */
  lastDig: MineDigReward | null = null;

  readonly dustIcon = MINE_DUST_ICON;
  readonly milestone = MINE_MILESTONE;
  readonly minerDefs = MINERS;
  readonly upgrades = MINE_UPGRADES;
  readonly perms = MINE_PERMS;
  readonly buyModes: BuyMode[] = [1, 10, 'max'];
  /** «Bajar de piso» no tiene pestaña: lo abre el botón del profundímetro. */
  readonly tabs: { id: MineTab; icon: string; key: string }[] = [
    { id: 'mineros',     icon: 'people-outline',            key: 'MINE.TAB_MINERS' },
    { id: 'capataz',     icon: 'hammer-outline',            key: 'MINE.TAB_FOREMAN' },
    { id: 'permanentes', icon: 'diamond-outline',           key: 'MINE.TAB_PERM' },
  ];

  ngOnInit(): void {
    this.shownDust = this.mine.dust;
    this.subs.add(this.mine.changes$.subscribe(() => this.cdr.markForCheck()));
    this.subs.add(this.mine.hit$.subscribe(h => this.onHit(h)));
    const off = this.mine.takeOffline();
    if (off && off.dust >= 1) {
      this.offline = mineFmt(off.dust);
      this.offlineTimer = setTimeout(() => { this.offline = null; this.cdr.markForCheck(); }, 6000);
    }
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => { const loop = () => { this.paint(); this.raf = requestAnimationFrame(loop); }; loop(); });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.offlineTimer);
  }

  // ── Pintado por fotograma ──────────────────────────────────────────────────

  private paint(): void {
    const m = this.mine;
    // Contador de polvo: se acerca al valor real un poco cada fotograma (se le ve subir).
    const real = m.dust, gap = real - this.shownDust;
    this.shownDust = Math.abs(gap) < 0.5 ? real : this.shownDust + gap * 0.18;
    const dust = this.host.querySelector<HTMLElement>('[data-dust]');
    if (dust) { const t = mineFmt(this.shownDust); if (dust.textContent !== t) dust.textContent = t; }
    this.host.querySelectorAll<HTMLElement>('[data-prog]').forEach(el => { el.style.width = (m.liveProg(+el.dataset['prog']!) * 100).toFixed(1) + '%'; });
    const pct = Math.min(100, (m.mined / m.digNeed) * 100);
    const dig = this.host.querySelector<HTMLElement>('[data-dig-h]');
    if (dig) dig.style.height = pct.toFixed(1) + '%';
    const pctEl = this.host.querySelector<HTMLElement>('[data-dig-pct]');
    if (pctEl) { const t = Math.floor(pct) + ' %'; if (pctEl.textContent !== t) pctEl.textContent = t; }
  }

  /** Un golpe: número que salta del minero y latido de su cara. */
  private onHit(h: MineHit): void {
    if (this.tab !== 'mineros') return;
    const fx = this.host.querySelector<HTMLElement>(`[data-fx="${h.miner}"]`);
    if (!fx) return;
    const now = performance.now();
    // Con golpes muy rápidos no se llena la ventana de números: uno cada 180 ms por minero
    // (los críticos y los golpes a mano salen siempre).
    if (!h.crit && !h.manual && now - (this.lastFloat[h.miner] ?? 0) < 180) return;
    this.lastFloat[h.miner] = now;
    const el = document.createElement('span');
    el.className = 'mw-float' + (h.crit ? ' is-crit' : '');
    el.textContent = '+' + mineFmt(h.dust);
    el.style.left = 38 + Math.random() * 34 + '%';
    fx.appendChild(el);
    setTimeout(() => el.remove(), 900);
    const cell = this.host.querySelector<HTMLElement>(`[data-cell="${h.miner}"]`);
    if (cell) { cell.classList.remove('is-hit'); void cell.offsetWidth; cell.classList.add('is-hit'); }
  }

  // ── Acciones ───────────────────────────────────────────────────────────────

  setTab(t: MineTab): void { this.tab = t; this.digArmed = false; }
  trackIdx = (_: number, i: number) => i;
  tap(i: number): void { this.lastDig = null; this.zone.runOutsideAngular(() => this.mine.tap(i)); }

  /** Niveles que compraría el botón de un minero con el modo elegido (al menos 1, para el precio). */
  levels(i: number): number {
    return this.buyMode === 'max' ? Math.max(1, this.mine.levelsAffordable(i)) : this.buyMode;
  }
  canLevel(i: number): boolean { return this.mine.levelsAffordable(i, 1) > 0; }
  levelUp(i: number, ev: Event): void {
    ev.stopPropagation();
    this.mine.levelUp(i, this.buyMode === 'max' ? Infinity : this.buyMode);
  }

  upCount(id: MineUpgradeId): number {
    return this.buyMode === 'max' ? Math.max(1, this.mine.upgradesAffordable(id)) : this.buyMode;
  }
  canUp(id: MineUpgradeId): boolean { return this.mine.upgradesAffordable(id, 1) > 0; }
  buyUp(id: MineUpgradeId): void { this.mine.upgrade(id, this.buyMode === 'max' ? Infinity : this.buyMode); }

  dig(): void {
    if (!this.mine.canDig) return;
    if (!this.digArmed) { this.digArmed = true; return; }
    this.digArmed = false;
    this.lastDig = this.mine.digDeeper();
    this.shownDust = 0;
    this.tab = 'mineros';
  }

  // ── Texto y dibujo ─────────────────────────────────────────────────────────

  fmt(v: number): string { return mineFmt(v); }
  /** Con decimales mientras sea pequeño (ritmos por segundo). */
  fmt1(v: number): string { return v < 10 ? v.toFixed(2).replace('.', ',') : v < 100 ? v.toFixed(1).replace('.', ',') : mineFmt(v); }

  /** Cara del minero `i`: recorte de la hoja de un cuerpo; a partir del sexto, con otro tono. */
  face(i: number): Record<string, string> {
    return {
      'background-image': `url(assets/sprites/player/character/body/${FACES[i % FACES.length]}.png)`,
      'background-position': '-15px -646px',
      filter: i >= FACES.length ? `hue-rotate(${90 * Math.floor(i / FACES.length)}deg)` : 'none',
    };
  }

  oreIcon(): OreIcon {
    const e: any = this.mine.oreEntry;
    return { img: e?.iconSheet == null ? (e?.icon ?? null) : null, sheet: e?.iconSheet ?? null, cols: e?.iconFrameCols ?? 1, frame: e?.iconFrame ?? 0 };
  }
  /** Estilo del recorte de una hoja de iconos a `size` px. */
  sheetStyle(ic: OreIcon, size: number): Record<string, string> {
    return {
      'background-image': `url(${ic.sheet})`,
      'background-size': `${ic.cols * size}px auto`,
      'background-position': `-${(ic.frame % ic.cols) * size}px -${Math.floor(ic.frame / ic.cols) * size}px`,
      width: `${size}px`, height: `${size}px`,
    };
  }

  /** «Ahora → después» de una mejora del capataz, subiendo `n` niveles. */
  effect(id: MineUpgradeId, n: number): { now: string; next: string } {
    const m = this.mine, l = m.upLevel(id), to = l + n;
    const pct = (v: number) => Math.round(v) + ' %';
    if (id === 'speed') return { now: '+' + pct(5 * l), next: '+' + pct(5 * to) };
    if (id === 'crit')  return { now: pct(m.critChance(l)), next: pct(m.critChance(to)) };
    return { now: pct(m.tapBoost(l) * 100), next: pct(m.tapBoost(to) * 100) };
  }
}
