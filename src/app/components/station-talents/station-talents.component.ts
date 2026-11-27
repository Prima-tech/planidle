import { Component, EventEmitter, Input, Output } from '@angular/core';

/** Rama del árbol (una columna): su stat, icono y nº de rangos. */
export interface StationTalentBranch { stat: string; icon: string; ranks: number; }

/** Nodo del árbol: un rango de una rama. `value` = % que suma a su stat. */
export interface StationTalent { id: string; stat: string; rank: number; value: number; icon: string; cost: number; requires?: string[]; }

/**
 * Árbol de talentos de una ESTACIÓN (fragua, mesa de trabajo…), con el mismo aspecto que
 * el árbol del personaje: contador de puntos, una columna por stat con su icono encima,
 * nodos en escalera unidos por líneas y, al tocar uno, su ficha fuera de la ventana a la
 * derecha (por fuera de las pestañas flotantes). Solo pinta: aprender/recuperar lo hace
 * el servicio de la estación vía (learn)/(relock).
 *
 * El host es `display: contents`: sus bloques entran en la columna flex del padre, y la
 * ficha (absolute) se ancla a la ventana (su :host position: relative).
 */
@Component({
  selector: 'app-station-talents',
  templateUrl: './station-talents.component.html',
  styleUrls: ['./station-talents.component.scss'],
  standalone: false,
})
export class StationTalentsComponent {
  @Input() branches: StationTalentBranch[] = [];
  @Input() skills: StationTalent[] = [];
  /** Ids aprendidos. */
  @Input() learned: string[] = [];
  /** Puntos libres. */
  @Input() points = 0;
  /** Prefijo i18n de los stats: `<prefix><STAT>` (nombre) y `<prefix><STAT>_EFFECT` ({{v}}). */
  @Input() statPrefix = '';
  @Output() learn = new EventEmitter<string>();
  @Output() relock = new EventEmitter<string>();

  // Geometría de la escalera (px, tablero ~250px de ancho interior).
  private static readonly T_TOP = 22;
  private static readonly T_ROW = 42;
  private static readonly T_X0 = 34;
  private static readonly T_COL = 60;

  get treeHeight(): number {
    const C = StationTalentsComponent;
    const maxRanks = Math.max(1, ...this.branches.map(b => b.ranks));
    return C.T_TOP * 2 + (maxRanks - 1) * C.T_ROW;
  }

  /** Posiciones, líneas y cabeceras (se recalcula solo si cambian ramas/talentos). */
  private treeCache: { key: unknown[]; v: { nodes: { s: StationTalent; x: number; y: number }[]; lines: { from: string; to: string; d: string }[]; heads: { icon: string; stat: string; x: number }[] } } | null = null;
  get tree() {
    if (this.treeCache && this.treeCache.key[0] === this.branches && this.treeCache.key[1] === this.skills) return this.treeCache.v;
    const C = StationTalentsComponent;
    const pos = new Map<string, { x: number; y: number }>();
    this.branches.forEach((b, col) => {
      for (const s of this.skills.filter(x => x.stat === b.stat)) pos.set(s.id, { x: C.T_X0 + col * C.T_COL, y: C.T_TOP + (s.rank - 1) * C.T_ROW });
    });
    const nodes = this.skills.filter(s => pos.has(s.id)).map(s => ({ s, ...pos.get(s.id)! }));
    const lines = this.skills.flatMap(s => (s.requires ?? []).filter(f => pos.has(f) && pos.has(s.id)).map(from => {
      const a = pos.get(from)!, b = pos.get(s.id)!;
      return { from, to: s.id, d: `M${a.x} ${a.y} L${b.x} ${b.y}` };
    }));
    const heads = this.branches.map((b, col) => ({ icon: b.icon, stat: b.stat, x: C.T_X0 + col * C.T_COL }));
    const v = { nodes, lines, heads };
    this.treeCache = { key: [this.branches, this.skills], v };
    return v;
  }

  selectedId: string | null = null;
  get selected(): StationTalent | null { return this.skills.find(s => s.id === this.selectedId) ?? null; }
  onNodeClick(id: string): void { this.selectedId = this.selectedId === id ? null : id; }

  isOn(id: string): boolean { return this.learned.includes(id); }
  reachable(id: string): boolean {
    const s = this.skills.find(x => x.id === id);
    return !!s && (s.requires ?? []).every(r => this.learned.includes(r));
  }
  canLearn(id: string): boolean {
    const s = this.skills.find(x => x.id === id);
    return !!s && !this.isOn(id) && this.reachable(id) && this.points >= s.cost;
  }
  canRelock(id: string): boolean {
    return this.isOn(id) && !this.skills.some(s => (s.requires ?? []).includes(id) && this.isOn(s.id));
  }
  /** 'on' aprendido · 'avail' se puede aprender ya · 'reach' alcanzable sin puntos · 'locked'. */
  state(id: string): 'on' | 'avail' | 'reach' | 'locked' {
    if (this.isOn(id)) return 'on';
    if (this.canLearn(id)) return 'avail';
    return this.reachable(id) ? 'reach' : 'locked';
  }
  lineOn(l: { from: string; to: string }): boolean { return this.isOn(l.from) && this.isOn(l.to); }
  lineNext(l: { from: string; to: string }): boolean { return this.isOn(l.from) && this.canLearn(l.to); }
  statTotal(stat: string): number {
    return this.skills.filter(s => s.stat === stat && this.isOn(s.id)).reduce((n, s) => n + s.value, 0);
  }
  statKey(stat: string): string { return this.statPrefix + stat.toUpperCase(); }
}
