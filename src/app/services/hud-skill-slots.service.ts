import { Injectable } from '@angular/core';
import { GlobalTalentsService } from './global-talents.service';
import { TalentService } from './talent.service';
import { AdminService } from './admin.service';

const KEY = 'hud_skill_slots';

@Injectable({ providedIn: 'root' })
export class HudSkillSlotsService {
  /** 10 ranuras: 4 en el arco de dentro (0-3) y 6 en el de fuera (4-9). */
  readonly slots: (string | null)[] = Array(10).fill(null);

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
    if (this.globalTalents.isUnlocked(GlobalTalentsService.SKILL_SLOT_NODES[index])) return true;
    return index === 0 && this.talent.hasLearnedAbility();
  }

  /** Recién aprendida una habilidad: si la primera ranura está libre, se pone ahí. */
  assignLearned(nodeId: string): void {
    if (!this.slots[0]) this.set(0, nodeId);
  }

  private load(): void {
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
