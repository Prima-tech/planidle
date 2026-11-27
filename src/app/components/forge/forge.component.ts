import { WorldThrowService } from '../../services/world-throw.service';
import { Component, inject, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, NgZone } from '@angular/core';
import { CdkDragDrop, CdkDrag } from '@angular/cdk/drag-drop';
import { ForgeService, ForgeGrid, ForgeBar, FORGE_SKILLS, FORGE_TALENT_BRANCHES, ForgeSkill } from 'src/app/services/forge.service';
import { ItemRarity } from 'src/app/services/inventory.service';
import { InventoryService } from 'src/app/services/inventory.service';
import { EquipmentService } from 'src/app/services/equipment.service';
import { GlobalTalentsService } from 'src/app/services/global-talents.service';
import { ITEM_CATALOG } from 'src/app/physics/griddrops';

/**
 * Menú de la fragua (crisol + bandeja). Arriba: mineral y combustible en columna a la
 * izquierda, crisol central que se llena de metal con el progreso de la barra actual y
 * el lote a la derecha (barras que quedan + tiempo total). Debajo: probabilidad de cada
 * rareza, bandeja de salida de 10 huecos (scroll si se desborda) y botones Fundir/Pausar
 * y Recoger todo.
 * Toda la lógica (recetas, combustible, progreso, persistencia) vive en ForgeService.
 */
@Component({
  selector: 'app-forge',
  templateUrl: './forge.component.html',
  styleUrls: ['./forge.component.scss'],
  standalone: false,
})
export class ForgeComponent implements OnInit, AfterViewInit, OnDestroy {
  private forge     = inject(ForgeService);
  worldThrow = inject(WorldThrowService);
  private inventory = inject(InventoryService);
  private equipment = inject(EquipmentService);
  private globalTalents = inject(GlobalTalentsService);
  private zone      = inject(NgZone);

  /** Pantalla de la ventana: producción o mejoras de ESTA forja (pestañas flotantes a la dcha). */
  tab: 'forja' | 'mejoras' = 'forja';
  setTab(t: 'forja' | 'mejoras'): void {
    if (this.tab === t) return;
    this.tab = t;
    this.forge.tab$.next(t);
  }

  /** Talento de cuenta: si está desbloqueado, la forja muestra las pestañas flotantes (Forja/Mejoras). */
  readonly forgeUpgradesUnlocked$ = this.globalTalents.forgeUpgradesUnlocked$;
  /** Nivel / EXP / puntos de la forja activa. */
  readonly levelInfo$ = this.forge.levelInfo$;
  /** Habilidades de forja (catálogo). */
  readonly skills = FORGE_SKILLS;
  readonly branches = FORGE_TALENT_BRANCHES;
  canUnlockSkill(id: string): boolean { return this.forge.canUnlockSkill(id); }
  unlockSkill(id: string): void { this.forge.unlockSkill(id); }

  // ── Árbol de talentos (escalera como la del personaje): una columna por stat ──
  private static readonly T_TOP = 22;    // y del primer rango
  private static readonly T_ROW = 42;    // separación entre rangos
  private static readonly T_X0  = 34;    // x de la primera columna (tablero ~250px)
  private static readonly T_COL = 60;    // separación entre columnas
  readonly treeHeight = ForgeComponent.T_TOP * 2 + (Math.max(...FORGE_TALENT_BRANCHES.map(b => b.ranks)) - 1) * ForgeComponent.T_ROW;
  readonly tree: { nodes: { s: ForgeSkill; x: number; y: number }[]; lines: { from: string; to: string; d: string }[]; heads: { icon: string; stat: string; x: number }[] } = (() => {
    const C = ForgeComponent;
    const pos = new Map<string, { x: number; y: number }>();
    FORGE_TALENT_BRANCHES.forEach((b, col) => {
      for (const s of FORGE_SKILLS.filter(x => x.stat === b.stat)) pos.set(s.id, { x: C.T_X0 + col * C.T_COL, y: C.T_TOP + (s.rank - 1) * C.T_ROW });
    });
    const nodes = FORGE_SKILLS.map(s => ({ s, ...pos.get(s.id)! }));
    const lines = FORGE_SKILLS.flatMap(s => (s.requires ?? []).map(from => {
      const a = pos.get(from)!, b = pos.get(s.id)!;
      return { from, to: s.id, d: `M${a.x} ${a.y} L${b.x} ${b.y}` };
    }));
    const heads = FORGE_TALENT_BRANCHES.map((b, col) => ({ icon: b.icon, stat: b.stat, x: C.T_X0 + col * C.T_COL }));
    return { nodes, lines, heads };
  })();

  selectedTalentId: string | null = null;
  get selectedTalent(): ForgeSkill | null { return FORGE_SKILLS.find(s => s.id === this.selectedTalentId) ?? null; }
  onTalentClick(id: string): void { this.selectedTalentId = this.selectedTalentId === id ? null : id; }

  talentOn(id: string): boolean { return this.forge.levelInfo$.value.skills.includes(id); }
  /** 'on' aprendido · 'avail' se puede aprender ya · 'reach' alcanzable sin puntos · 'locked'. */
  talentState(id: string): 'on' | 'avail' | 'reach' | 'locked' {
    if (this.talentOn(id)) return 'on';
    if (this.forge.canUnlockSkill(id)) return 'avail';
    return this.forge.skillReachable(id) ? 'reach' : 'locked';
  }
  lineOn(l: { from: string; to: string }): boolean { return this.talentOn(l.from) && this.talentOn(l.to); }
  lineNext(l: { from: string; to: string }): boolean { return this.talentOn(l.from) && this.forge.canUnlockSkill(l.to); }
  canRelockTalent(id: string): boolean { return this.forge.canRelockSkill(id); }
  relockTalent(id: string): void { this.forge.relockSkill(id); }
  talentReachable(id: string): boolean { return this.forge.skillReachable(id); }
  statTotal(stat: string): number { return this.forge.activeStat(stat as any); }
  statKey(stat: string): string { return 'BUILD.FORGE_STAT.' + stat.toUpperCase(); }
  expPct(i: { exp: number; need: number }): number { return i.need > 0 ? Math.min(100, (i.exp / i.need) * 100) : 0; }

  // Celdas de la forja ACTIVA (getters: cambian al cambiar de forja).
  get mat()  { return this.forge.mat; }
  get fuel() { return this.forge.fuel; }
  get out()  { return this.forge.out; }


  readonly producing$ = this.forge.producing$;
  readonly running$ = this.forge.running$;
  readonly progress$ = this.forge.progress$;
  /** Segundos restantes de la barra actual (cuenta atrás). */
  readonly remaining$ = this.forge.remaining$;
  /** Progreso (0..1) y tiempo restante del lote total con el stock disponible. */
  readonly totalProgress$ = this.forge.totalProgress$;
  readonly totalRemaining$ = this.forge.totalRemaining$;
  /** Barras que aún se pueden producir con el stock (contador en la fragua). */
  readonly producible$ = this.forge.producible$;
  /** Barra que saldrá según el mineral puesto (auto). */
  readonly currentBar$ = this.forge.currentBar$;
  /** true → hay mineral válido + combustible → play activable. */
  readonly ready$ = this.forge.ready$;

  /** IDs de celda del inventario a las que se puede arrastrar de vuelta. */
  inventoryCellIds: string[] = [];

  // Metal fundido del crisol (unidad) y barra total: se pintan cada frame con el
  // progreso interpolado del servicio (fuera de la zona de Angular, sin CD), así
  // van continuos y llegan al 100% aunque la lógica avance a 1 Hz.
  @ViewChild('moltenFill') moltenFill?: ElementRef<HTMLElement>;
  @ViewChild('totalFill') totalFill?: ElementRef<HTMLElement>;
  private rafId = 0;

  ngOnInit(): void {
    this.inventoryCellIds = this.equipment.inventoryCellIds;
    this.forge.setOpen(true);
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      const loop = () => {
        const molten = this.moltenFill?.nativeElement;
        if (molten) molten.style.height = (this.forge.liveUnitFraction() * 100) + '%';
        const total = this.totalFill?.nativeElement;
        if (total) total.style.width = (this.forge.liveTotalFraction() * 100) + '%';
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    });
  }

  ngOnDestroy(): void {
    this.forge.setOpen(false);
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }

  /** Predicados de arrastre: una celda solo se resalta/acepta si el item le sirve.
   *  Arrow functions para conservar `this`. `drag.data.item` = item arrastrado. */
  matEnter  = (drag: CdkDrag): boolean => this.forge.canAccept('mat',  drag.data?.item);
  fuelEnter = (drag: CdkDrag): boolean => this.forge.canAccept('fuel', drag.data?.item);
  outEnter  = (_drag: CdkDrag): boolean => false;   // la salida nunca acepta

  /** Botón único play/pausa. */
  toggle(): void { this.forge.toggle(); }

  /** Formatea segundos como HH:MM:SS. */
  fmtTime(s: number | null): string {
    const v = Math.max(0, Math.floor(s ?? 0));
    const h = Math.floor(v / 3600);
    const m = Math.floor((v % 3600) / 60);
    const sec = v % 60;
    const p = (n: number) => n.toString().padStart(2, '0');
    return `${p(h)}:${p(m)}:${p(sec)}`;
  }

  /** Doble clic (detectado por tiempo, sin depender del evento nativo que cdkDrag
   *  se traga) en una celda de la forja → pide retirar el item al inventario. */
  private lastCellClick: { grid: ForgeGrid; index: number; time: number } | null = null;
  onCellClick(grid: ForgeGrid, index: number): void {
    const now = Date.now();
    const lc = this.lastCellClick;
    if (lc && lc.grid === grid && lc.index === index && now - lc.time < 350) {
      this.lastCellClick = null;
      this.forge.requestWithdraw(grid, index);
      return;
    }
    this.lastCellClick = { grid, index, time: now };
  }

  /** Huecos de salida que caben a la vista en la bandeja (el resto, con scroll). */
  private static readonly TRAY_VISIBLE = 5;

  /** ¿Hay algo en la bandeja más allá de los huecos visibles? → se activa el scroll. */
  outOverflows(): boolean {
    return this.out.some((c, i) => !!c && i >= ForgeComponent.TRAY_VISIBLE);
  }

  hasOutput(): boolean { return this.out.some(c => !!c); }

  /** Recoger todo: pide retirar cada casilla de salida al inventario (cada una entra
   *  solo si cabe; lo que no quepa se queda en la bandeja). */
  collectAll(): void {
    this.out.forEach((c, i) => { if (c) this.forge.requestWithdraw('out', i); });
  }

  /** Probabilidad de cada rareza para la barra actual (barra de probabilidades).
   *  Cacheada por barra: la plantilla la pide en cada detección de cambios. */
  private oddsCache: { tier: number | null; bonus: number; list: { rarity: ItemRarity; pct: number }[] } | null = null;
  odds(bar: ForgeBar | null): { rarity: ItemRarity; pct: number }[] {
    const tier = bar?.tier ?? null;
    const bonus = this.forge.activeStat('rarity');
    if (!this.oddsCache || this.oddsCache.tier !== tier || this.oddsCache.bonus !== bonus) {
      this.oddsCache = { tier, bonus, list: this.forge.activeRarityOdds(bar) };
    }
    return this.oddsCache.list;
  }

  /** Clave i18n del nombre de una rareza. */
  rarityKey(r: ItemRarity): string { return 'BUILD.RARITY_' + r.toUpperCase(); }

  /** Icono de la barra = el MISMO del objeto en el catálogo (inventario/salida), así
   *  cambiar el PNG de una barra se ve también en el crisol. */
  barIcon(bar: ForgeBar): string | undefined {
    return ITEM_CATALOG.find(e => e.name === bar.name)?.icon;
  }

  /** Drop en una celda de la fundición: desde el inventario (entra) o interno. */
  onCellDrop(event: CdkDragDrop<any>, grid: ForgeGrid, index: number): void {
    if (this.worldThrow.wasThrown(event.item)) return;   // tirado al mapa
    const data = event.item.data;
    if (data.sourceContext === 'inventory') {
      // dropFromInventory acepta/apila o INTERCAMBIA (cambiar de mineral): el nuevo
      // sale de su celda del inventario y el viejo desplazado vuelve al inventario.
      const r = this.forge.dropFromInventory(grid, index, data.item);
      if (r.ok) {
        this.inventory.removeRequest$.next({ tabIndex: data.tabIndex, row: data.row, col: data.col });
        if (r.returned) this.inventory.itemDropped$.next(r.returned);
      }
      return;
    }
    if (data.sourceContext === 'forge') {
      this.forge.moveInternal({ g: data.grid, index: data.index }, { g: grid, index });
    }
  }

  // ── Iconos (mismo cálculo que inventario/tienda para sheets) ────────────────

  getSheetPos(frame = 0, cols = 12, frameSize = 32, contentSize?: number): string {
    const cs = contentSize ?? frameSize;
    const scale = 32 / cs;
    const c = frame % cols;
    const r = Math.floor(frame / cols);
    return `-${c * frameSize * scale}px -${r * frameSize * scale}px`;
  }

  getSheetBgSize(cols = 12, frameSize = 32, contentSize?: number): string {
    const cs = contentSize ?? frameSize;
    return `${cols * frameSize * (32 / cs)}px auto`;
  }

  trackByIndex(i: number): number { return i; }
}
