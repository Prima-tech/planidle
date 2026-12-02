import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { WorkbenchService, WorkbenchRecipe, WORKBENCH_TALENTS, WORKBENCH_TALENT_BRANCHES } from 'src/app/services/workbench.service';
import { QuestService } from 'src/app/services/quest.service';
import { InventoryItem, ItemRarity } from 'src/app/services/inventory.service';
import { hydrateItem } from 'src/app/physics/griddrops';

/**
 * Ventana de la MESA DE TRABAJO (diseño B2, «libro de recetas»): pestañas flotantes a la
 * derecha (Mesa / Mejoras); a la izquierda una columna con todas las recetas (scroll
 * vertical) y a la derecha el detalle de la elegida: objeto que se «forja» de abajo
 * arriba, probabilidades de rareza, tiempo por objeto, materiales (tengo/necesito),
 * chapitas de talentos y EXP, barra de progreso con el estado y Fabricar. Una cosa a la vez.
 */
@Component({
  selector: 'app-workbench-window',
  templateUrl: './workbench-window.component.html',
  styleUrls: ['./workbench-window.component.scss'],
  standalone: false,
})
export class WorkbenchWindowComponent implements AfterViewInit, OnDestroy {
  /** Servicio y título de la estación: las estaciones hermanas (mesa de leñador) los
   *  cambian en su subclase; el resto de la ventana es idéntico. */
  protected static service: typeof WorkbenchService = WorkbenchService;
  protected static titleKey = 'WORKBENCH.TITLE';
  protected static craftKey = 'WORKBENCH.CRAFT';
  wb: WorkbenchService = inject((this.constructor as typeof WorkbenchWindowComponent).service);
  readonly titleKey = (this.constructor as typeof WorkbenchWindowComponent).titleKey;
  readonly craftKey = (this.constructor as typeof WorkbenchWindowComponent).craftKey;

  /** Racha de la estación (solo la mesa de leñador la tiene): null = no se pinta. */
  get streakInfo(): { streak: number; mult: number; pct: number; chance: number; multShown: number; chanceShown: number; bestShown: number } | null { return null; }
  /** Aviso del último premio sorpresa (solo la mesa de leñador): null = no se pinta. */
  surpriseText: string | null = null;
  /** Mesa de leñador: se sierra MANTENIENDO apretado el botón (no con un toque). */
  readonly holdMode: boolean = false;
  holdStart(_r: WorkbenchRecipe, _ev: Event): void { /* solo la mesa de leñador */ }
  holdEnd(): void { /* solo la mesa de leñador */ }
  /** Bandeja de la estación (lo fabricado, por recoger): null = no tiene. */
  get outputList(): { name: string; qty: number; icon: string; rarity?: ItemRarity }[] | null { return null; }
  collectOutput(): void { /* solo la mesa de leñador */ }
  private quests = inject(QuestService);
  protected zone = inject(NgZone);
  protected cdr = inject(ChangeDetectorRef);
  protected host = inject(ElementRef);

  /** Nivel / EXP / puntos de la mesa. */
  readonly levelInfo$ = this.wb.levelInfo$;
  readonly talents = WORKBENCH_TALENTS;
  readonly talentBranches = WORKBENCH_TALENT_BRANCHES;
  expPct(i: { exp: number; need: number }): number { return i.need > 0 ? Math.min(100, (i.exp / i.need) * 100) : 0; }

  /** Pantalla: fabricar o mejoras (pestañas flotantes a la derecha). */
  tab: 'mesa' | 'mejoras' = 'mesa';
  setTab(t: 'mesa' | 'mejoras'): void {
    if (this.tab === t) return;
    this.tab = t;
    this.wb.tab$.next(t);
    if (t === 'mesa') setTimeout(() => this.restoreSwipe());
  }

  // Rellenos pintados cada frame fuera de Angular (como el crisol de la fragua).
  @ViewChild('unitFill') unitFill?: ElementRef<HTMLElement>;
  @ViewChild('swipe') swipe?: ElementRef<HTMLElement>;
  private rafId = 0;
  private changesSub?: Subscription;

  ngAfterViewInit(): void {
    this.changesSub = this.wb.changes$.subscribe(() => this.cdr.markForCheck());
    this.zone.runOutsideAngular(() => {
      const loop = () => {
        const u = this.unitFill?.nativeElement;
        if (u) u.style.height = (this.wb.liveUnitFraction() * 100) + '%';
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    });
    setTimeout(() => { this.restoreSwipe(); this.placeInfo(); });
  }

  // ── Ficha de información del objeto elegido (versión COMÚN), a la derecha de la ventana ──
  infoStyle: { [key: string]: string } = {};
  private infoCache: { id: string; item: InventoryItem } | null = null;
  /** Objeto de la receta elegida, como sale de la mesa (rareza común). null si está bloqueada. */
  infoItem(r: WorkbenchRecipe): InventoryItem | null {
    if (!this.wb.isUnlocked(r)) return null;
    if (this.infoCache?.id !== r.id) {
      this.infoCache = { id: r.id, item: { ...hydrateItem({ id: 'wb-' + r.id, name: r.result } as InventoryItem), rarity: 'common' } };
    }
    return this.infoCache.item;
  }
  /** Arriba del todo, pegada al borde derecho de la ventana (por fuera de las pestañas). */
  private placeInfo(): void {
    const rect = (this.host.nativeElement as HTMLElement).getBoundingClientRect();
    this.infoStyle = { top: Math.max(8, rect.top) + 'px', left: (rect.right + 52) + 'px', 'z-index': '210' };
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.rafId);
    this.changesSub?.unsubscribe();
    this.wb.saveCarousel(this.lastScroll, this.selectedId);
  }

  // ── Carrusel de recetas: recuerda dónde estaba (ver WorkbenchService.savedCarousel) ──
  private lastScroll = 0;
  onSwipeScroll(): void {
    const el = this.swipe?.nativeElement;
    if (el) this.lastScroll = el.scrollTop;
  }
  /** Al abrir: vuelve a la posición y receta de la última vez (mismo personaje y mapa). */
  private restoreSwipe(): void {
    const saved = this.wb.savedCarousel();
    if (!saved) {
      // Sin posición guardada: el libro se desplaza hasta la receta elegida (que se vea).
      const el = this.swipe?.nativeElement;
      const sel = el?.querySelector('.wbw-rcell.is-selected') as HTMLElement | null;
      if (el && sel) el.scrollTop = Math.max(0, sel.offsetTop - el.offsetTop - (el.clientHeight - sel.offsetHeight) / 2);
      if (el) this.lastScroll = el.scrollTop;
      return;
    }
    if (saved.selectedId && !this.selectedId) this.selectedId = saved.selectedId;
    const el = this.swipe?.nativeElement;
    if (!el) return;
    el.style.scrollBehavior = 'auto';   // sin animación al restaurar
    el.scrollTop = saved.scroll;
    el.style.scrollBehavior = '';
    this.lastScroll = el.scrollTop;
    this.cdr.markForCheck();
  }

  /** Probabilidad de cada rareza (barra horizontal), cacheada por receta. */
  private oddsCache: { id: string; list: { rarity: ItemRarity; pct: number }[] } | null = null;
  odds(r: WorkbenchRecipe): { rarity: ItemRarity; pct: number }[] {
    if (!this.oddsCache || this.oddsCache.id !== r.id) this.oddsCache = { id: r.id, list: this.wb.rarityOdds(r) };
    return this.oddsCache.list;
  }
  rarityKey(r: ItemRarity): string { return 'BUILD.RARITY_' + r.toUpperCase(); }



  /** m:ss */
  fmtTime(s: number | null): string {
    const t = Math.max(0, Math.round(s ?? 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  /** Receta elegida a mano (por id). */
  private selectedId: string | null = null;

  get recipes(): WorkbenchRecipe[] { return this.wb.recipes; }

  /** Receta por defecto: la que pide la guía, si no la primera desbloqueada, si no la primera. */
  private get defaultRecipe(): WorkbenchRecipe | null {
    const list = this.recipes;
    return list.find(r => this.isGuide(r)) ?? list.find(r => this.wb.isUnlocked(r)) ?? list[0] ?? null;
  }

  /** Seleccionada (la que se fabrica, la elegida, la de la guía o la primera desbloqueada). */
  get selected(): WorkbenchRecipe | null {
    const running = this.wb.runningRecipeId;
    if (running) return this.recipes.find(r => r.id === running) ?? null;
    const list = this.recipes;
    return list.find(r => r.id === this.selectedId)
      ?? list.find(r => this.isGuide(r))
      ?? list.find(r => this.wb.isUnlocked(r))
      ?? list[0] ?? null;
  }

  select(r: WorkbenchRecipe): void {
    if (this.wb.running) return;
    this.selectedId = r.id;
  }

  /** Fabrica UNA unidad (con tiempo, como la forja). En esta mesa, una cosa a la vez. */
  craft(r: WorkbenchRecipe): void { this.wb.start(r, 1); }

  /** Estado de la ficha: bloqueada, lista para fabricar o le falta material. */
  status(r: WorkbenchRecipe): 'locked' | 'ready' | 'missing' {
    if (!this.wb.isUnlocked(r)) return 'locked';
    return this.wb.canCraft(r) ? 'ready' : 'missing';
  }

  trackRecipe(_: number, r: WorkbenchRecipe): string { return r.id; }

  /** Guía: la misión en curso pide equipar este resultado y aún no lo tienes → brilla
   *  su ficha y su botón Fabricar (al fabricarlo la guía pasa a la mochila). */
  isGuide(r: WorkbenchRecipe): boolean {
    return this.quests.pendingEquipItems().includes(r.result) && this.wb.have(r.result) === 0;
  }
}
