import Phaser from 'phaser';
import { Player } from 'src/app/pnj/player/player';
import { Direction } from 'src/app/pnj/interfaces/Direction';
import { Enemy } from 'src/app/enemy/enemy';
import { rollDamageVariance } from 'src/app/enemy/enemy-config';
import { Ally } from 'src/app/services/ally.service';
import { SkillConfig } from 'src/app/services/skill-config';
import { TilePoint, findTilePath, lineClear } from './auto-path';

// ── Aliado en el mapa ────────────────────────────────────────────────────────
// Otro personaje de la cuenta que se quedó en este mapa. Está quieto EXACTAMENTE donde
// se le dejó (su «casa»). Con el poder «¡Al ataque!» activo sale a luchar: va a por el
// enemigo más cercano rodeando obstáculos, le pega con su golpe básico y lanza, en
// orden, las habilidades que tenía equipadas; si el jugador anda mal de vida, lo cura.
// Al acabarse el poder (o sin enemigos cerca) vuelve andando a su casa.
//
// Se pinta con un Player propio (Player.useBody): mismo cuerpo, equipo y animaciones
// que cuando lo juegas. No recibe daño ni lo persiguen los enemigos.

/** Habilidad que un aliado puede lanzar, ya resuelta. */
export interface AllySkill { cfg: SkillConfig; damage: number; }

/** Lo que el aliado necesita de la escena. */
export interface AllyHost {
  readonly scene: Phaser.Scene;
  readonly tileSize: number;
  enemies(): readonly Enemy[];
  blockedPx(x: number, y: number): boolean;
  /** Lanza la habilidad desde `from` contra `target`. */
  castSkill(cfg: SkillConfig, damage: number, from: TilePoint, target: Enemy): void;
  /** Golpe básico a distancia (bastón): proyectil desde `from`. */
  rangedHit(damage: number, from: TilePoint, target: Enemy): void;
  /** Dónde está el jugador (los aliados acuden también a los enemigos que lo rodean). */
  playerPos(): TilePoint;
  /** ¿Le falta vida al jugador como para curarlo? */
  playerNeedsHeal(): boolean;
  /** Cura al jugador (efecto incluido) desde `from`. */
  healPlayer(from: TilePoint): void;
}

export class AllyFighter {
  /** Casillas por segundo al andar (el jugador va a 8). */
  private static readonly SPEED_TILES = 6.5;
  /** Va a por enemigos a esta distancia de él o del jugador (casillas), sin alejarse de
   *  casa más que LEASH. */
  private static readonly AGGRO_TILES = 11;
  private static readonly NEAR_PLAYER_TILES = 7;
  private static readonly LEASH_TILES = 24;
  private static readonly MELEE_TILES = 1.7;
  private static readonly RANGED_TILES = 5;
  /** Pausa entre acciones (golpe o habilidad) y entre curas. */
  private static readonly ACTION_MS = 950;
  private static readonly HEAL_MS = 8000;
  private static readonly REPATH_MS = 400;

  private target: Enemy | null = null;
  private ignore = new Map<Enemy, number>();     // inalcanzables: hasta cuándo se ignoran
  private path: TilePoint[] | null = null;
  private pathIdx = 0;
  private pathAt = 0;
  private pathGoal: unknown = null;
  private walking = false;
  private walkDir: Direction = Direction.DOWN;
  private nextActionAt = 0;
  private healAt = 0;
  private skillIdx = 0;
  private cooldowns = new Map<string, number>();
  private away = false;                          // fuera de casa

  constructor(
    private host: AllyHost,
    readonly ally: Ally,
    readonly player: Player,
    private home: TilePoint,
    private skills: AllySkill[],
  ) {
    // Que los aliados no actúen todos en el mismo fotograma.
    this.nextActionAt = host.scene.time.now + Math.random() * AllyFighter.ACTION_MS;
    this.healAt = host.scene.time.now + Math.random() * 2000;
  }

  get x(): number { return this.player.sprite.x; }
  get y(): number { return this.player.sprite.y; }
  /** Punto del pecho: de ahí salen proyectiles y curas. */
  chest(): TilePoint { return { x: this.x, y: this.y - this.player.sprite.displayHeight * 0.4 }; }

  update(delta: number, rally: boolean): void {
    const sprite = this.player.sprite;
    if (!sprite?.active) return;
    const now = this.host.scene.time.now;
    const T = this.host.tileSize;

    if (rally) {
      if (now >= this.healAt && this.host.playerNeedsHeal()) {
        this.healAt = now + AllyFighter.HEAL_MS;
        this.host.healPlayer(this.chest());
      }
      const t = this.pickTarget(now);
      if (t) {
        this.fight(t, delta, now);
        this.finish();
        return;
      }
    }
    this.target = null;

    // Sin nada que hacer: de vuelta a casa, y allí quieto mirando al frente.
    const dx = this.home.x - this.x, dy = this.home.y - this.y;
    if (this.away && dx * dx + dy * dy > 9) {
      if (!this.player.isAttacking && !this.walkTo(this.home.x, this.home.y, delta, now, this.home)) {
        this.player.setPositionXY(this.home.x, this.home.y);   // sin camino: reaparece en casa
      }
    } else if (this.away || this.walking || (this.player.getDirection() !== Direction.DOWN && !this.player.isAttacking)) {
      if (this.away) this.player.setPositionXY(this.home.x, this.home.y);
      this.away = false;
      this.stop(Direction.DOWN);
    }
    this.finish();
  }

  /** Tras moverlo: capas de equipo y profundidad al día (como la escena hace con el jugador). */
  private finish(): void {
    this.player.sprite.setDepth(this.y);
    this.player.syncLayers();
  }

  private pickTarget(now: number): Enemy | null {
    const T = this.host.tileSize;
    const leash = (AllyFighter.LEASH_TILES * T) ** 2;
    const inLeash = (e: Enemy) => {
      const p = e.getPixelPos();
      return (p.x - this.home.x) ** 2 + (p.y - this.home.y) ** 2 <= leash;
    };
    const cur = this.target;
    if (cur && !cur.isDead && this.host.enemies().includes(cur) && inLeash(cur)) return cur;

    let best: Enemy | null = null;
    let bestSq = Infinity;
    const aggro = (AllyFighter.AGGRO_TILES * T) ** 2, nearPlayer = (AllyFighter.NEAR_PLAYER_TILES * T) ** 2;
    const pp = this.host.playerPos();
    for (const e of this.host.enemies()) {
      if (e.isDead || !inLeash(e)) continue;
      const until = this.ignore.get(e);
      if (until) { if (until > now) continue; this.ignore.delete(e); }
      const p = e.getPixelPos();
      const d = (p.x - this.x) ** 2 + (p.y - this.y) ** 2;
      if (d > aggro && (p.x - pp.x) ** 2 + (p.y - pp.y) ** 2 > nearPlayer) continue;
      if (d < bestSq) { bestSq = d; best = e; }
    }
    this.target = best;
    return best;
  }

  private fight(t: Enemy, delta: number, now: number): void {
    const T = this.host.tileSize;
    const ep = t.getPixelPos();
    const dx = ep.x - this.x, dy = ep.y - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (this.player.isAttacking) return;             // a mitad de golpe: quieto

    const skill = this.readySkill(dist, now);
    const reach = (this.ally.ranged ? AllyFighter.RANGED_TILES : AllyFighter.MELEE_TILES) * T;
    if (!skill && dist > reach) {
      this.away = true;
      if (!this.walkTo(ep.x, ep.y, delta, now, t)) {
        this.ignore.set(t, now + 5000);              // no se puede llegar: a por otro
        this.target = null;
        this.stop(this.walkDir);
      }
      return;
    }

    // A tiro: se para, encara y actúa cuando le toca.
    const dir = cardinal(dx, dy);
    if (this.walking || this.player.getDirection() !== dir) this.stop(dir);
    if (now < this.nextActionAt) return;
    this.nextActionAt = now + AllyFighter.ACTION_MS;

    if (skill) {
      this.cooldowns.set(skill.cfg.abilityId, now + skill.cfg.cooldown);
      this.skillIdx = (this.skills.indexOf(skill) + 1) % this.skills.length;
      this.player.playerAttack(this.ally.ranged);
      this.host.castSkill(skill.cfg, skill.damage, this.chest(), t);
      return;
    }
    const dmg = Math.max(1, Math.floor(this.ally.damage * rollDamageVariance()));
    this.player.playerAttack(this.ally.ranged);
    const anim = this.player.sprite.anims.currentAnim;
    const delay = anim ? Math.round(anim.duration * (this.ally.ranged ? 0.6 : 0.4)) : 240;
    this.host.scene.time.delayedCall(delay, () => {
      if (t.isDead || !this.player.sprite?.active) return;
      if (this.ally.ranged) this.host.rangedHit(dmg, this.chest(), t);
      else t.takeDamage(dmg);
    });
  }

  /** La siguiente habilidad en orden que esté lista y llegue al enemigo (las demás se
   *  saltan hasta que les toque). */
  private readySkill(dist: number, now: number): AllySkill | null {
    const T = this.host.tileSize;
    for (let i = 0; i < this.skills.length; i++) {
      const s = this.skills[(this.skillIdx + i) % this.skills.length];
      if ((this.cooldowns.get(s.cfg.abilityId) ?? 0) > now) continue;
      if (dist > Math.max(AllyFighter.MELEE_TILES, s.cfg.range * 3) * T) continue;
      return s;
    }
    return null;
  }

  private stop(dir: Direction): void {
    this.walking = false;
    this.player.stopAnimation(dir);
  }

  /** Da un paso hacia (gx, gy) rodeando obstáculos. `false` si no hay camino. */
  private walkTo(gx: number, gy: number, delta: number, now: number, goal: unknown): boolean {
    const T = this.host.tileSize;
    const px = this.x, py = this.y;
    const blocked = (x: number, y: number) => this.host.blockedPx(x, y);
    const clear = (x: number, y: number) => lineClear(blocked, px, py, x, y, T / 4, T * 0.3);

    if (this.pathGoal !== goal || now >= this.pathAt) {
      this.pathGoal = goal;
      this.pathAt = now + AllyFighter.REPATH_MS + Math.random() * 120;
      if (clear(gx, gy)) {
        this.path = null;
      } else {
        const tiles = findTilePath((tx, ty) => blocked((tx + 0.5) * T, (ty + 0.5) * T),
          Math.floor(px / T), Math.floor(py / T), Math.floor(gx / T), Math.floor(gy / T));
        if (!tiles) { this.path = null; this.pathGoal = null; return false; }
        this.path = tiles.map(t => ({ x: (t.x + 0.5) * T, y: (t.y + 0.5) * T }));
        this.pathIdx = Math.min(1, this.path.length - 1);
      }
    }
    let wx = gx, wy = gy;
    const path = this.path;
    if (path) {
      const reached = (p: TilePoint) => (p.x - px) ** 2 + (p.y - py) ** 2 < (T * 0.35) ** 2;
      while (this.pathIdx < path.length - 1 && reached(path[this.pathIdx])) this.pathIdx++;
      for (let k = Math.min(this.pathIdx + 4, path.length - 1); k > this.pathIdx; k--) {
        if (clear(path[k].x, path[k].y)) { this.pathIdx = k; break; }
      }
      const wp = path[this.pathIdx];
      if (!(this.pathIdx === path.length - 1 && reached(wp))) { wx = wp.x; wy = wp.y; }
    }

    const dx = wx - px, dy = wy - py;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.5) return true;
    const step = Math.min(len, AllyFighter.SPEED_TILES * T * delta / 1000);
    const nx = px + (dx / len) * step, ny = py + (dy / len) * step;
    if (!blocked(nx, ny)) this.player.setPositionXY(nx, ny);
    else if (!blocked(nx, py)) this.player.setPositionXY(nx, py);
    else if (!blocked(px, ny)) this.player.setPositionXY(px, ny);

    const dir = cardinal(dx, dy);
    if (!this.walking || dir !== this.walkDir) {
      this.walking = true;
      this.walkDir = dir;
      this.player.startAnimation(dir);
    }
    return true;
  }
}

function cardinal(dx: number, dy: number): Direction {
  return Math.abs(dx) >= Math.abs(dy)
    ? (dx > 0 ? Direction.RIGHT : Direction.LEFT)
    : (dy > 0 ? Direction.DOWN : Direction.UP);
}
