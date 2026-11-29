import { Component, inject, OnInit } from '@angular/core';
import { SaveService } from 'src/app/services/save.service';
import { GlobalTalentsService, GtNode, GT_TREES, GT_NODES } from 'src/app/services/global-talents.service';

/** Nodo colocado en el tablero (px dentro de la escalera). */
interface GtPlaced { n: GtNode; x: number; y: number; }
interface GtLine { from: string; to: string; d: string; }

// Ventana de TALENTOS GLOBALES de la cuenta, con el mismo aspecto que el árbol de talentos
// de la fragua y la mesa (app-station-talents): contador de puntos, una columna por árbol
// (Ataque / Skills / Exploración) con su icono encima, niveles de arriba abajo unidos por
// líneas y las ramas como nodos pequeños al lado de su nivel. Al tocar un nodo, su ficha
// sale fuera de la ventana, a la derecha. Se desbloquean con puntos de cuenta.
@Component({
  selector: 'app-global-talents',
  templateUrl: './global-talents.component.html',
  styleUrls: ['./global-talents.component.scss'],
  standalone: false,
})
export class GlobalTalentsComponent implements OnInit {
  private save = inject(SaveService);
  private gt = inject(GlobalTalentsService);

  // Geometría de la escalera (tablero ~244px de ancho interior).
  private static readonly T_TOP = 22;    // centro del primer nivel
  private static readonly T_ROW = 42;    // separación entre niveles
  private static readonly T_X0 = 46;     // centro de la primera columna
  private static readonly T_COL = 76;    // separación entre columnas
  private static readonly T_BRANCH = 30; // desplazamiento lateral de una rama

  /** Suma de niveles de todos los personajes; null mientras carga. */
  totalLevel: number | null = null;

  readonly available$ = this.gt.available$;

  /** Nodo seleccionado (abre la ficha). */
  selectedId: string | null = null;

  async ngOnInit(): Promise<void> {
    this.totalLevel = await this.save.getGlobalLevels();
  }

  // ── Tablero ──────────────────────────────────────────────────────────────────

  private treeCache: { heads: { icon: string; id: string; x: number }[]; nodes: GtPlaced[]; lines: GtLine[]; height: number } | null = null;

  /** Posiciones de nodos, líneas y cabeceras. Las etiquetas se leen en vivo (cambio de idioma). */
  get tree() {
    if (this.treeCache) return this.treeCache;
    const C = GlobalTalentsComponent;
    const pos = new Map<string, { x: number; y: number }>();
    GT_TREES.forEach((t, col) => {
      const cx = C.T_X0 + col * C.T_COL;
      for (const n of GT_NODES.filter(x => x.tree === t.id)) {
        pos.set(n.id, { x: cx + n.branch * C.T_BRANCH, y: C.T_TOP + (n.level - 1) * C.T_ROW });
      }
    });
    const nodes = GT_NODES.filter(n => pos.has(n.id)).map(n => ({ n, ...pos.get(n.id)! }));
    const lines = GT_NODES.flatMap(n => n.requires.filter(r => pos.has(r)).map(from => {
      const a = pos.get(from)!, b = pos.get(n.id)!;
      return { from, to: n.id, d: `M${a.x} ${a.y} L${b.x} ${b.y}` };
    }));
    const levels = Math.max(...GT_NODES.map(n => n.level));
    this.treeCache = {
      heads: GT_TREES.map((t, col) => ({ icon: t.icon, id: t.id, x: C.T_X0 + col * C.T_COL })),
      nodes, lines,
      height: C.T_TOP * 2 + (levels - 1) * C.T_ROW,
    };
    return this.treeCache;
  }

  treeLabel(id: string): string { return GT_TREES.find(t => t.id === id)?.label ?? ''; }

  // ── Estado / interacción ─────────────────────────────────────────────────────

  /** 'on' cogido · 'avail' se puede coger ya · 'reach' alcanzable sin puntos · 'locked'. */
  state(n: GtNode): 'on' | 'avail' | 'reach' | 'locked' {
    if (this.gt.isUnlocked(n.id)) return 'on';
    if (this.gt.canUnlock(n)) return 'avail';
    return this.gt.prereqsMet(n) ? 'reach' : 'locked';
  }
  lineOn(l: GtLine): boolean { return this.gt.isUnlocked(l.from) && this.gt.isUnlocked(l.to); }
  lineNext(l: GtLine): boolean {
    const to = this.gt.node(l.to);
    return this.gt.isUnlocked(l.from) && !!to && this.gt.canUnlock(to);
  }

  onNodeClick(n: GtNode): void {
    this.selectedId = this.selectedId === n.id ? null : n.id;
  }

  get selectedNode(): GtNode | null { return this.selectedId ? (this.gt.node(this.selectedId) ?? null) : null; }
  selectedUnlocked(): boolean { return !!this.selectedId && this.gt.isUnlocked(this.selectedId); }
  selectedReachable(): boolean { const n = this.selectedNode; return !!n && this.gt.prereqsMet(n); }
  selectedCanUnlock(): boolean { const n = this.selectedNode; return !!n && this.gt.canUnlock(n); }
  selectedCanRelock(): boolean { const n = this.selectedNode; return !!n && this.gt.canRelock(n); }

  unlockSelected(): void { if (this.selectedId) { this.gt.unlock(this.selectedId); } }
  relockSelected(): void { if (this.selectedId) { this.gt.relock(this.selectedId); } }
}
