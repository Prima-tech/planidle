import { Component, inject, Input } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { TalentService, TalentNodeConfig } from 'src/app/services/talent.service';
import { SkillEquipService } from 'src/app/services/skill-equip.service';
import { SKILL_REGISTRY, SkillConfig } from 'src/app/services/skill-config';

@Component({
  selector: 'app-skill-detail',
  templateUrl: './skill-detail.component.html',
  styleUrls: ['../item-detail/item-detail.component.scss', './skill-detail.component.scss'],
  standalone: false
})
export class SkillDetailComponent {
  private talentService     = inject(TalentService);
  private skillEquipService = inject(SkillEquipService);
  private translate         = inject(TranslateService);

  /** Posición fija (top/right) que calcula la ventana de habilidades. */
  @Input() panelStyle: { [key: string]: string } = {};

  get ability(): TalentNodeConfig | null {
    const id = this.skillEquipService.selectedAbilityId;
    return id ? (this.talentService.nodes.find(n => n.id === id) ?? null) : null;
  }

  get iconPath(): string | null {
    return SKILL_REGISTRY[this.ability?.effect.ability ?? '']?.iconPath ?? null;
  }

  private readonly STAT_LABELS: Record<string, string> = {
    defense: 'STAT.DEFENSE',
    attack:  'STAT.ATTACK',
    hp:      'STAT.HP',
    mp:      'STAT.MANA',
    damagePercent: 'STAT.DAMAGE_PCT',
  };

  get cfg(): SkillConfig | null {
    return SKILL_REGISTRY[this.ability?.effect.ability ?? ''] ?? null;
  }

  /** Tipo de habilidad (subtítulo bajo el nombre). */
  get kindKey(): string | null {
    const t = this.cfg?.effectType;
    return t ? `SKILLS.KIND_${t.toUpperCase()}` : null;
  }

  /** Fila principal: el stat que sube (buffs) o el poder base. */
  get powerName(): string {
    const cfg = this.cfg;
    if (cfg?.effectType === 'buff' && cfg.buff) {
      const key = this.STAT_LABELS[cfg.buff.stat];
      return key ? this.translate.instant(key) : cfg.buff.stat;
    }
    return this.translate.instant('STAT.BASE_POWER');
  }

  get powerValue(): string {
    const cfg = this.cfg;
    if (cfg?.effectType === 'buff' && cfg.buff) return `+${cfg.buff.value}${cfg.buff.stat.endsWith('Percent') ? '%' : ''}`;
    return String(this.ability?.effect.base ?? 0);
  }

  /** Descripción breve de qué hace, sacada de su configuración (tipo, área, buff…), así
   *  cualquier habilidad nueva tiene la suya sin escribirla a mano. */
  get description(): string {
    const cfg = this.cfg;
    if (!cfg) return '';
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    if (cfg.descKey) return t(cfg.descKey, { s: +((cfg.buffDuration ?? cfg.cooldown) / 1000).toFixed(1), r: cfg.range });
    switch (cfg.effectType) {
      case 'dash': return t('SKILLS.DESC_DASH');
      case 'buff':
        return cfg.buff
          ? t('SKILLS.DESC_BUFF', { v: cfg.buff.value, stat: this.powerName, s: +(cfg.cooldown / 1000).toFixed(1) })
          : t('SKILLS.DESC_SELF');
      case 'projectile':
        return t(cfg.aoeRadius ? 'SKILLS.DESC_PROJECTILE_AREA' : 'SKILLS.DESC_PROJECTILE');
      default:
        if (cfg.target === 'self') return t('SKILLS.DESC_SELF');
        if (cfg.aoeRadius) return t('SKILLS.DESC_AREA');
        return t(cfg.playerAnim ? 'SKILLS.DESC_MELEE' : 'SKILLS.DESC_SINGLE');
    }
  }

  /** «1 casilla» / «N casillas». */
  tilesKey(n: number): string { return n === 1 ? 'SKILLS.TILE_ONE' : 'SKILLS.TILES'; }

  /** Enfriamiento en segundos (sin ceros de sobra: 1.5s, 5s). */
  get cooldownLabel(): string {
    const ms = this.cfg?.cooldown ?? 0;
    return `${+(ms / 1000).toFixed(1)}s`;
  }

  get activeSlot(): number | null {
    return this.skillEquipService.activeSlot;
  }

  equip() {
    const slot = this.activeSlot;
    const id   = this.skillEquipService.selectedAbilityId;
    if (!slot || !id) return;
    this.skillEquipService.equip(slot, id);
  }
}
