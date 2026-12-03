import { COIN_SHEETS, coinMetalFor, coinsText } from '../../utils/coins';
import { Component, ElementRef, inject, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { AchievementService } from 'src/app/services/achievement.service';
import { QuestReward, QuestService } from 'src/app/services/quest.service';
import { UnlockService } from 'src/app/services/unlock.service';
import { ITEM_CATALOG } from 'src/app/physics/griddrops';
import { sheetBgSize, sheetPos } from 'src/app/utils/item-icon.util';

/** Diseño del toast: 'medal' = medalla forjada (logros) · 'gold' = placa de oro
 *  (desbloqueos) · 'quest' = banda de forja arriba cuyas recompensas vuelan a su sitio
 *  (misiones; diseño D del canvas «Misión completada»). */
type ToastVariant = 'medal' | 'gold' | 'quest';

/** Casilla de recompensa de misión. `target` = adónde vuela: anillo de EXP del avatar
 *  o botón de la mochila (oro e items). */
interface RewardCell {
  target: 'xp' | 'bag';
  text?: string;       // "+10" (EXP/oro) o "x2" (items con qty > 1)
  sub?: string;        // "EXP" bajo el número
  src?: string;        // icono suelto
  sheet?: string;      // icono dentro de un spritesheet
  sheetPos?: string;
  sheetSize?: string;
  ion?: string;
}

interface Toast {
  icon: string;
  name: string;
  label: string;   // texto superior ("Logro desbloqueado" / "¡Misión completada!")
  cells?: RewardCell[]; // recompensas de la misión (vuelan a la EXP / mochila)
  desc?: string;   // descripción ya traducida; solo logros (medalla)
  marks?: number;  // marcas de recompensa del logro; solo logros (medalla)
  variant: ToastVariant;
  id: number;
  leaving: boolean;
}

const DURATION_MS = 6000;
const LEAVE_MS    = 400;
/** Misiones: las casillas asoman bajo la banda y, pasado este rato, salen volando. */
const QUEST_FLY_AT_MS   = 1700;
const QUEST_FLY_GAP_MS  = 220;  // desfase entre casillas
const QUEST_FLY_MS      = 650;
const QUEST_DURATION_MS = 4200;

@Component({
  selector: 'app-achievement-toast',
  templateUrl: './achievement-toast.component.html',
  styleUrls: ['./achievement-toast.component.scss'],
  standalone: false,
})
export class AchievementToastComponent implements OnInit, OnDestroy {
  private achievements = inject(AchievementService);
  private quests = inject(QuestService);
  private unlocks = inject(UnlockService);
  private translate = inject(TranslateService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private subs: Subscription[] = [];
  private nextId = 0;

  toasts: Toast[] = [];

  ngOnInit(): void {
    this.subs.push(
      // Logros → medalla forjada (cae de golpe) + placa con nombre, descripción y marcas.
      this.achievements.unlocked$.subscribe(def =>
        this.show(def.icon, def.name, 'TOAST.ACHIEVEMENT_UNLOCKED', 'medal', {
          desc: this.translate.instant(def.desc, def.descParams),
          marks: this.achievements.rewardMarks(def),
        })),
      // Misiones → banda de forja arriba; sus recompensas vuelan a la EXP y a la mochila.
      this.quests.completed$.subscribe(def =>
        this.show(def.icon, def.name, 'TOAST.QUEST_COMPLETED', 'quest', { cells: this.rewardCells(def.reward) })),
      // Solo las features con `toast` definido muestran pastilla (p.ej. mapas). Usan
      // el diseño de placa (desbloqueo genérico).
      this.unlocks.unlocked$.subscribe(def => {
        if (!def.toast) return;
        const toast = def.toast;
        // Los avisos no se acumulan (el nuevo sustituye al anterior) y un desbloqueo por
        // misión llega justo ANTES que su «¡Misión completada!» (mismo cobro): se mira un
        // instante después y, si hay aviso de misión, espera a que termine.
        setTimeout(() => {
          const wait = this.toasts.some(t => t.variant === 'quest') ? 4500 : 0;
          setTimeout(() => this.show(toast.icon, def.name ?? '', toast.label, 'gold'), wait);
        }, 0);
      }),
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  /** Casillas de recompensa: EXP (→ anillo del avatar), oro e items (→ mochila). */
  private rewardCells(reward?: QuestReward): RewardCell[] {
    if (!reward) return [];
    const cells: RewardCell[] = [];
    if (reward.exp)   cells.push({ target: 'xp',  text: `+${reward.exp}`, sub: this.translate.instant('STAT.EXP_SHORT') });
    // coin.png es una tira de 5 frames de 16px: se muestra el primero a 32px.
    if (reward.coins) cells.push({ target: 'bag', text: `+${coinsText(reward.coins, this.translate.currentLang || 'es')}`,
      sheet: COIN_SHEETS[coinMetalFor(reward.coins)], sheetSize: '160px 32px', sheetPos: '0 0' });
    for (const it of reward.items ?? []) {
      const e = ITEM_CATALOG.find(c => c.name === it.name);
      const cell: RewardCell = { target: 'bag', text: it.qty > 1 ? `x${it.qty}` : undefined };
      if (e?.iconSheet != null) {
        cell.sheet = e.iconSheet;
        cell.sheetPos = sheetPos(e.iconFrame, e.iconFrameCols, e.iconFrameSize);
        cell.sheetSize = sheetBgSize(e.iconFrameCols, e.iconFrameSize);
      } else if (e?.icon) {
        cell.src = e.icon;
      } else {
        cell.ion = 'cube';
      }
      cells.push(cell);
    }
    return cells;
  }

  /** Lanza cada casilla hacia su destino del HUD (Web Animations: el destino se mide en
   *  vivo) y, al llegar, el destino da un bote con destello. Si el destino no está a la
   *  vista (o se pide menos movimiento), la casilla solo se apaga. */
  private flyCells(toast: Toast): void {
    if (!this.toasts.includes(toast)) return;
    const els = Array.from(this.host.nativeElement
      .querySelectorAll<HTMLElement>(`[data-quest="${toast.id}"] .quest-cell`));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targets = {
      xp:  document.querySelector<HTMLElement>('.avatar-ring'),
      bag: document.querySelector<HTMLElement>('.minimap-btn--bag'),
    };
    els.forEach((el, i) => {
      const cell = toast.cells?.[i];
      const dest = cell ? targets[cell.target] : null;
      setTimeout(() => {
        const r = dest?.getBoundingClientRect();
        if (!dest || !r || r.width === 0 || r.height === 0 || reduce) {
          el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
          return;
        }
        const from = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - (from.left + from.width / 2);
        const dy = r.top + r.height / 2 - (from.top + from.height / 2);
        const fly = el.animate([
          { transform: 'translate(0, 0) scale(1)' },
          { transform: `translate(${dx}px, ${dy}px) scale(0.45)` },
        ], { duration: QUEST_FLY_MS, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' });
        fly.onfinish = () => {
          el.style.visibility = 'hidden';
          dest.animate([
            { transform: 'scale(1)',    filter: 'drop-shadow(0 0 0 rgba(185, 242, 138, 0))' },
            { transform: 'scale(1.25)', filter: 'drop-shadow(0 0 8px rgba(185, 242, 138, .95))' },
            { transform: 'scale(.95)',  filter: 'drop-shadow(0 0 4px rgba(185, 242, 138, .5))' },
            { transform: 'scale(1)',    filter: 'drop-shadow(0 0 0 rgba(185, 242, 138, 0))' },
          ], { duration: 480, easing: 'ease-out' });
        };
      }, i * QUEST_FLY_GAP_MS);
    });
  }

  private show(
    icon: string, name: string, label: string, variant: ToastVariant,
    extra?: { desc?: string; marks?: number; cells?: RewardCell[] },
  ): void {
    // name/label pueden ser claves i18n (logros/misiones) o texto ya literal
    // (unlocks); instant() traduce las claves y deja el texto plano intacto.
    const toast: Toast = {
      icon,
      name: this.translate.instant(name),
      label: this.translate.instant(label),
      variant,
      cells: extra?.cells,
      desc: extra?.desc,
      marks: extra?.marks,
      id: this.nextId++, leaving: false,
    };
    // No se acumulan: el nuevo SUSTITUYE al que hubiera (el anterior se quita al momento,
    // sin animación de salida, para que no se vean dos a la vez).
    this.toasts = [toast];

    if (variant === 'quest' && toast.cells?.length) {
      setTimeout(() => this.flyCells(toast), QUEST_FLY_AT_MS);
    }

    setTimeout(() => {
      toast.leaving = true;
      setTimeout(() => {
        this.toasts = this.toasts.filter(t => t.id !== toast.id);
      }, LEAVE_MS);
    }, variant === 'quest' ? QUEST_DURATION_MS : DURATION_MS);
  }
}
