import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { WorkbenchService, WorkbenchRecipe, WORKBENCH_TALENTS, WORKBENCH_TALENT_BRANCHES } from 'src/app/services/workbench.service';
import { QuestService } from 'src/app/services/quest.service';
import { ItemRarity } from 'src/app/services/inventory.service';

/**
 * Ventana de la MESA DE TRABAJO (a la izquierda, junto al inventario), con el diseño de
 * la fragua: pestañas flotantes a la derecha por tipo; banco con los materiales de la
 * receta (tengo/necesito) → núcleo donde el objeto se «forja» de abajo arriba con su
 * cuenta atrás → lote (rareza en vertical, ×N, tiempo total y barra). Debajo, las
 * recetas en un carrusel con swipe nativo y Fabricar / ×5.
 */
@Component({
  selector: 'app-workbench-window',
  templateUrl: './workbench-window.component.html',
  styleUrls: ['./workbench-window.component.scss'],
  standalone: false,
})
export class WorkbenchWindowComponent implements AfterViewInit, OnDestroy {
  wb = inject(WorkbenchService);
  private quests = inject(QuestService);
  private zone = inject(NgZone);
  private cdr = inject(ChangeDetectorRef);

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
    if (t === 'mesa') setTimeout(() => this.onSwipeScroll());
  }

  // Rellenos pintados cada frame fuera de Angular (como el crisol de la fragua).
  @ViewChild('unitFill') unitFill?: ElementRef<HTMLElement>;
  @ViewChild('totalFill') totalFill?: ElementRef<HTMLElement>;
  @ViewChild('swipe') swipe?: ElementRef<HTMLElement>;
  private rafId = 0;
  private changesSub?: Subscription;

  ngAfterViewInit(): void {
    this.changesSub = this.wb.changes$.subscribe(() => this.cdr.markForCheck());
    this.zone.runOutsideAngular(() => {
      const loop = () => {
        const u = this.unitFill?.nativeElement;
        if (u) u.style.height = (this.wb.liveUnitFraction() * 100) + '%';
        const t = this.totalFill?.nativeElement;
        if (t) t.style.width = (this.wb.liveTotalFraction() * 100) + '%';
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    });
    setTimeout(() => this.onSwipeScroll());
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.rafId);
    this.changesSub?.unsubscribe();
  }

  // ── Carrusel de recetas: página actual según el scroll (para los puntitos) ──
  page = 0;
  pages = 1;
  get pageList(): number[] { return Array.from({ length: this.pages }, (_, i) => i); }
  onSwipeScroll(): void {
    const el = this.swipe?.nativeElement;
    if (!el) return;
    const pages = Math.max(1, Math.ceil(el.scrollWidth / Math.max(1, el.clientWidth) - 0.05));
    const page = Math.min(pages - 1, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    if (pages !== this.pages || page !== this.page) { this.pages = pages; this.page = page; }
  }

  /** Probabilidad de cada rareza (barra vertical), cacheada por receta. */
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

  /** Fabrica `count` unidades por lote (con tiempo, como la forja). */
  craft(r: WorkbenchRecipe, count = 1): void { this.wb.start(r, count); }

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
