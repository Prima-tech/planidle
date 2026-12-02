import { Injectable } from '@angular/core';
import { GlobalTalentsService } from './global-talents.service';
import { TalentService } from './talent.service';
import { AdminService } from './admin.service';

const KEY = 'hud_skill_slots';
const PAGE_KEY = 'hud_skill_page';

@Injectable({ providedIn: 'root' })
export class HudSkillSlotsService {
  /** Ranuras por página: el HUD enseña UN arco de 4 y se cambia de página. */
  static readonly PAGE_SIZE = 4;
  /** 12 ranuras = 3 páginas de 4 (página = índice / 4, puesto en el arco = índice % 4). */
  readonly slots: (string | null)[] = Array(12).fill(null);

  private _page = 0;

  constructor(private globalTalents: GlobalTalentsService, private talent: TalentService,
              private admin: AdminService) { this.load(); }

  set(index: number, nodeId: string | null): void {
    for (let i = 0; i < this.slots.length; i++) {
      if (i !== index && this.slots[i] === nodeId) this.slots[i] = null;
    }
    this.slots[index] = nodeId;
    this.save();
  }

  /** ¿Se ve (y cuenta) la ranura `index` del HUD? Cada una la abre su talento global de
   *  Ataque (GlobalTalentsService.SKILL_SLOT_NODES); la primera, además, se abre sola al aprender la primera
   *  habilidad en el árbol de talentos. */
  isOpen(index: number): boolean {
    if (this.admin.isAdmin) return true;   // modo admin: las 10 ranuras siempre a la vista
    // Hay 10 nodos para 12 ranuras: las dos últimas se abren con el último nodo.
    const nodes = GlobalTalentsService.SKILL_SLOT_NODES;
    if (this.globalTalents.isUnlocked(nodes[Math.min(index, nodes.length - 1)])) return true;
    return index === 0 && this.talent.hasLearnedAbility();
  }

  // ── Páginas ──────────────────────────────────────────────────────────────────

  /** Páginas con alguna ranura abierta (la primera existe siempre). */
  pages(): number[] {
    const n = Math.ceil(this.slots.length / HudSkillSlotsService.PAGE_SIZE);
    const out: number[] = [];
    for (let p = 0; p < n; p++) {
      if (p === 0 || this.pageIndices(p).length > 0) out.push(p);
    }
    return out;
  }

  /** Página a la vista (si la guardada ya no existe, la primera). */
  get page(): number {
    return this.pages().includes(this._page) ? this._page : 0;
  }

  /** Ranuras ABIERTAS de una página (por defecto, la que está a la vista). */
  pageIndices(page: number = this.page): number[] {
    const size = HudSkillSlotsService.PAGE_SIZE;
    const out: number[] = [];
    for (let i = page * size; i < (page + 1) * size && i < this.slots.length; i++) {
      if (this.isOpen(i)) out.push(i);
    }
    return out;
  }

  /** Pasa a la página siguiente (da la vuelta al llegar a la última). */
  nextPage(): void {
    const pages = this.pages();
    this._page = pages[(pages.indexOf(this.page) + 1) % pages.length];
    try { localStorage.setItem(PAGE_KEY, String(this._page)); } catch { /* sin almacenamiento */ }
  }

  /** Recién aprendida una habilidad: si la primera ranura está libre, se pone ahí. */
  assignLearned(nodeId: string): void {
    if (!this.slots[0]) this.set(0, nodeId);
  }

  /** Vacía el HUD (el dispositivo pasa a OTRA cuenta: no hereda las habilidades puestas). */
  reset(): void {
    this.slots.fill(null);
    this._page = 0;
    this.save();
    try { localStorage.removeItem(PAGE_KEY); } catch { /* sin almacenamiento */ }
  }

  private load(): void {
    try { this._page = Number(localStorage.getItem(PAGE_KEY)) || 0; } catch { /* sin almacenamiento */ }
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as (string | null)[];
      for (let i = 0; i < this.slots.length; i++) this.slots[i] = saved[i] ?? null;
    } catch {}
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.slots));
  }
}
