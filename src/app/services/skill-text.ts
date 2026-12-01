import { SkillConfig } from './skill-config';

/** Traductor mínimo (TranslateService.instant). */
export type Tr = (key: string, params?: object) => string;

/** Stat de un buffo → clave i18n de su nombre. */
export const BUFF_STAT_LABELS: Record<string, string> = {
  defense: 'STAT.DEFENSE',
  attack:  'STAT.ATTACK',
  hp:      'STAT.HP',
  mp:      'STAT.MANA',
  damagePercent: 'STAT.DAMAGE_PCT',
  attackSpeed: 'STAT.ATTACK_SPEED',
  hpPercent: 'ITEM_STAT.HP_PERCENT',
};

/** Nombre del stat que sube un buffo (o la clave cruda si no tiene traducción). */
export function buffStatName(cfg: SkillConfig, t: Tr): string {
  const stat = cfg.buff?.stat ?? '';
  const key = BUFF_STAT_LABELS[stat];
  return key ? t(key) : stat;
}

/** Descripción breve de qué hace una habilidad, sacada de su configuración (tipo, área,
 *  buff…), así cualquier habilidad nueva tiene la suya sin escribirla a mano. La usan la
 *  ficha de habilidad y la ficha de un buffo activo (barra de vida). */
export function skillDescription(cfg: SkillConfig | null, t: Tr): string {
  if (!cfg) return '';
  const secs = +((cfg.buffDuration ?? cfg.cooldown) / 1000).toFixed(1);
  if (cfg.descKey) return t(cfg.descKey, { s: secs, r: cfg.range });
  switch (cfg.effectType) {
    case 'dash': return t('SKILLS.DESC_DASH');
    case 'buff':
      return cfg.buff
        ? t('SKILLS.DESC_BUFF', { v: cfg.buff.value, stat: buffStatName(cfg, t), s: secs })
        : t('SKILLS.DESC_SELF');
    case 'projectile':
      return t(cfg.aoeRadius ? 'SKILLS.DESC_PROJECTILE_AREA' : 'SKILLS.DESC_PROJECTILE');
    default:
      if (cfg.target === 'self') return t('SKILLS.DESC_SELF');
      if (cfg.aoeRadius) return t('SKILLS.DESC_AREA');
      return t(cfg.playerAnim ? 'SKILLS.DESC_MELEE' : 'SKILLS.DESC_SINGLE');
  }
}
