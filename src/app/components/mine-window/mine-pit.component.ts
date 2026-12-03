import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { activeCharacterName } from 'src/app/services/asgard';
import { bodySpriteFor } from 'src/app/pnj/player/body-config';
import { AudioService } from 'src/app/services/audio.service';
import { GOLD_ROCK_CHANCE, MINE_DUST_ICON, MineService, ROCK_VEIN_EVERY, RockKind, mineFmt } from 'src/app/services/mine.service';

// ── El minero: el personaje que juega, con el pico de hierro ─────────────────────
const PICK_SHEET = 'assets/sprites/player/equip/tools/picks/pick_01.png';
/** Fotogramas del golpe con pico (cuerpo fila 15, pico fila de 128 px en y 3840) en orden:
 *  recoger, levantar, arriba, bajar, impacto, rematar. */
const SWING_ORDER = [3, 4, 5, 0, 1, 2];
const FRAMES = 6;
const IMPACT = 4;
/** Ms por fotograma del golpe sin combo (con combo va más deprisa, hasta MIN_FRAME_MS). */
const FRAME_MS = 70;
const MIN_FRAME_MS = 34;

// ── La roca ──────────────────────────────────────────────────────────────────────
const ROCK_HP = 100;
const DMG = 20;
const CRIT_MULT = 2.5;
const BASE_CRIT = 10;
const VEIN_HP_MULT = 4;

// ── Combo (tocar seguido) ────────────────────────────────────────────────────────
/** Ms sin tocar antes de que el combo empiece a bajar; luego baja uno cada COMBO_DRAIN_MS. */
const COMBO_KEEP_MS = 900;
const COMBO_DRAIN_MS = 70;
const COMBO_MAX = 40;
/** Daño extra por punto de combo (40 → ×3). */
const COMBO_STEP = 0.05;
const COMBO_TIERS = [10, 20, 30, 40];

/** Escena dibujada para 260×200 (suelo en y 172); se centra abajo en la cantera y se ESCALA a su
 *  alto (la cantera es una franja baja de la ventana de la mina): ver pt(). */
const SCENE_W = 260;
const SCENE_H = 200;
const FLOOR_Y = 172;
const HIT_X = 132;
const HIT_Y = 148;
const ROCK_CX = 176;
const ROCK_CY = 140;

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; color: string;
  kind: 'chip' | 'spark' | 'puff' | 'mote';
  bounced?: boolean;
}

/**
 * CANTERA de la mina: el personaje del jugador pica la roca del piso. Cada golpe de minero es
 * un golpe suyo; tocar la cantera le hace pegar al momento y sube el COMBO (más daño y golpes
 * más rápidos, se va gastando si dejas de tocar). La roca tiene vida; al romperse da polvo
 * (×5 si es de oro, ×10 el FILÓN que sale cada ROCK_VEIN_EVERY rocas), el polvo vuela al
 * contador de la ventana y cae una roca nueva.
 * Todo lo que se mueve se pinta a mano en un bucle por fotograma, fuera de Angular: sprite y
 * roca por CSS, y chispas/lascas/polvo en un canvas con física simple.
 */
@Component({
  selector: 'app-mine-pit',
  templateUrl: './mine-pit.component.html',
  styleUrls: ['./mine-pit.component.scss'],
  standalone: false,
})
export class MinePitComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly mine = inject(MineService);
  private audio = inject(AudioService);
  private cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  private host: HTMLElement = inject(ElementRef).nativeElement;

  @ViewChild('pit', { static: true }) pitRef!: ElementRef<HTMLElement>;
  @ViewChild('scene', { static: true }) sceneRef!: ElementRef<HTMLElement>;
  @ViewChild('hero', { static: true }) heroRef!: ElementRef<HTMLElement>;
  @ViewChild('rock', { static: true }) rockRef!: ElementRef<HTMLElement>;
  @ViewChild('hp', { static: true }) hpRef!: ElementRef<HTMLElement>;
  @ViewChild('fx', { static: true }) fxRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('txt', { static: true }) txtRef!: ElementRef<HTMLElement>;
  @ViewChild('flash', { static: true }) flashRef!: ElementRef<HTMLElement>;
  @ViewChild('combo', { static: true }) comboRef!: ElementRef<HTMLElement>;
  @ViewChild('comboN', { static: true }) comboNRef!: ElementRef<HTMLElement>;
  @ViewChild('comboBar', { static: true }) comboBarRef!: ElementRef<HTMLElement>;

  readonly dustIcon = MINE_DUST_ICON;
  readonly pips = Array.from({ length: ROCK_VEIN_EVERY }, (_, i) => i);

  private subs = new Subscription();
  private raf = 0;
  private last = 0;
  private unlisten?: () => void;

  // Golpe en curso
  private swingT = -1;          // ms dentro del golpe (−1 = quieto)
  private swingManual = false;
  private impactDone = false;
  private queue: boolean[] = [];   // golpes en cola (true = de un toque)
  private freeze = 0;           // ms de «hit-stop» que quedan
  private heroFrame = -1;

  // Roca
  private hpNow = ROCK_HP;
  private hpMax = ROCK_HP;
  private kind: RockKind = 'normal';
  private squash = 0;           // 0..1, se relaja solo
  private flashRock = 0;

  // Combo
  private combo = 0;
  private lastTap = 0;
  private drainAcc = 0;
  private comboTier = 0;

  // Cámara
  private trauma = 0;

  // Partículas
  private parts: Particle[] = [];
  private ctx: CanvasRenderingContext2D | null = null;
  private dpr = 1;
  private moteAcc = 0;
  /** Escala de la escena (alto de la cantera / SCENE_H, como mucho 1). */
  private scale = 1;

  // ── Ciclo de vida ──────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.subs.add(this.mine.changes$.subscribe(() => this.cdr.markForCheck()));
    // Cada golpe de minero es un golpe del personaje (los toques ya pegaron por su cuenta).
    this.subs.add(this.mine.hit$.subscribe(h => { if (!h.manual) this.enqueue(false); }));
  }

  ngAfterViewInit(): void {
    this.newRock(false);
    void this.heroSheet();
    this.zone.runOutsideAngular(() => {
      const pit = this.pitRef.nativeElement;
      const onDown = (e: PointerEvent) => { e.preventDefault(); this.tap(); };
      pit.addEventListener('pointerdown', onDown);
      this.unlisten = () => pit.removeEventListener('pointerdown', onDown);
      this.last = performance.now();
      const loop = (t: number) => { this.frame(t); this.raf = requestAnimationFrame(loop); };
      this.raf = requestAnimationFrame(loop);
    });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    cancelAnimationFrame(this.raf);
    this.unlisten?.();
  }

  get veinCount(): number { return this.mine.rocks % ROCK_VEIN_EVERY; }
  fmt(v: number): string { return mineFmt(v); }

  /** Tira del golpe del personaje activo (cuerpo + pico), montada en un canvas. */
  private async heroSheet(): Promise<void> {
    const load = (src: string) => new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
    try {
      const [body, pick] = await Promise.all([load(bodySpriteFor(activeCharacterName())), load(PICK_SHEET)]);
      const W = 54, H = 55;
      const cv = document.createElement('canvas');
      cv.width = W * FRAMES; cv.height = H;
      const ctx = cv.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      SWING_ORDER.forEach((f, i) => {
        ctx.save();
        ctx.beginPath(); ctx.rect(i * W, 0, W, H); ctx.clip();
        ctx.drawImage(body, f * 64, 15 * 64, 64, 64, i * W - 18, -11, 64, 64);
        ctx.drawImage(pick, f * 128 + 51, 3840 + 44, 52, 53, i * W + 1, 1, 52, 53);
        ctx.restore();
      });
      this.heroRef.nativeElement.style.backgroundImage = `url(${cv.toDataURL()})`;
    } catch { /* sin hoja: se queda el orco de mine_orc.png */ }
  }

  // ── Entrada ────────────────────────────────────────────────────────────────

  private tap(): void {
    const now = performance.now();
    this.combo = now - this.lastTap < COMBO_KEEP_MS || this.combo === 0 ? Math.min(COMBO_MAX, this.combo + 1) : 1;
    this.lastTap = now;
    this.drainAcc = 0;
    this.checkComboTier();
    this.mine.tap(0);
    this.enqueue(true);
    this.bump(this.comboRef.nativeElement);
  }

  private enqueue(manual: boolean): void {
    if (this.swingT < 0) this.startSwing(manual);
    else if (this.queue.length < (manual ? 3 : 2)) this.queue.push(manual);
  }

  private startSwing(manual: boolean): void { this.swingT = 0; this.swingManual = manual; this.impactDone = false; }

  private get frameMs(): number { return Math.max(MIN_FRAME_MS, FRAME_MS / (1 + this.combo * 0.03)); }
  private get comboMult(): number { return 1 + this.combo * COMBO_STEP; }

  private checkComboTier(): void {
    const tier = COMBO_TIERS.filter(t => this.combo >= t).length;
    if (tier > this.comboTier) {
      const label = this.pitRef.nativeElement.dataset['tier' + tier] ?? '';
      this.bigText(label, 'is-tier is-tier' + tier);
      this.flash(0.35);
      this.trauma = Math.min(1, this.trauma + 0.3);
      this.audio.play('unlock', 0.5, 1 + tier * 0.08);
    }
    this.comboTier = tier;
  }

  // ── Bucle ──────────────────────────────────────────────────────────────────

  private frame(t: number): void {
    const dt = Math.min(50, t - this.last);
    this.last = t;
    this.stepSwing(dt);
    this.stepCombo(dt);
    this.stepRock(dt);
    this.stepCamera(dt);
    this.stepParticles(dt / 1000);
  }

  private stepSwing(dt: number): void {
    if (this.freeze > 0) { this.freeze -= dt; return; }   // hit-stop: todo quieto un instante
    let frame = 0;
    const hero = this.heroRef.nativeElement;
    if (this.swingT >= 0) {
      this.swingT += dt;
      const f = Math.floor(this.swingT / this.frameMs);
      if (f >= IMPACT && !this.impactDone) { this.impactDone = true; this.impact(this.swingManual); frame = IMPACT; }
      else if (f >= FRAMES) {
        this.swingT = -1;
        const next = this.queue.shift();
        if (next !== undefined) this.startSwing(next);
      } else frame = f;
    }
    if (frame !== this.heroFrame) { this.heroFrame = frame; hero.style.backgroundPosition = `-${frame * 162}px 0`; }
    // Quieto: respira (sube y baja un pelín).
    hero.style.transform = this.swingT < 0 ? `translateY(${(Math.sin(performance.now() / 400) * 1.5).toFixed(1)}px)` : '';
  }

  private stepCombo(dt: number): void {
    if (this.combo > 0 && performance.now() - this.lastTap > COMBO_KEEP_MS) {
      this.drainAcc += dt;
      while (this.drainAcc >= COMBO_DRAIN_MS && this.combo > 0) { this.drainAcc -= COMBO_DRAIN_MS; this.combo--; }
      this.comboTier = COMBO_TIERS.filter(t => this.combo >= t).length;
    }
    const box = this.comboRef.nativeElement;
    box.classList.toggle('is-on', this.combo >= 2);
    box.dataset['tier'] = String(this.comboTier);
    const txt = '×' + this.comboMult.toFixed(this.comboMult < 10 ? 2 : 1).replace('.', ',');
    const n = this.comboNRef.nativeElement;
    if (n.textContent !== txt) n.textContent = txt;
    const keep = this.combo > 0 ? Math.max(0, 1 - (performance.now() - this.lastTap) / COMBO_KEEP_MS) : 0;
    this.comboBarRef.nativeElement.style.width = (keep * 100).toFixed(1) + '%';
  }

  private stepRock(dt: number): void {
    this.squash = Math.max(0, this.squash - dt / 140);
    this.flashRock = Math.max(0, this.flashRock - dt / 90);
    const rock = this.rockRef.nativeElement;
    const s = this.squash;
    // Aplastado con rebote: se ensancha y baja al recibir, y vuelve elástico.
    const e = Math.sin(s * Math.PI) * s;
    rock.style.transform = `translateX(${(s * 3).toFixed(1)}px) scale(${(1 + e * 0.12).toFixed(3)}, ${(1 - e * 0.1).toFixed(3)})`;
    rock.style.setProperty('--flash', this.flashRock.toFixed(2));
    const pct = Math.max(0, this.hpNow / this.hpMax);
    this.hpRef.nativeElement.style.width = (pct * 100).toFixed(1) + '%';
    rock.dataset['crack'] = String(pct > 0.75 ? 0 : pct > 0.5 ? 1 : pct > 0.25 ? 2 : 3);
  }

  private stepCamera(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt / 600);
    const k = this.trauma * this.trauma, sh = 7 * k;
    const x = (Math.random() * 2 - 1) * sh, y = (Math.random() * 2 - 1) * sh, r = (Math.random() * 2 - 1) * k * 1.5;
    this.sceneRef.nativeElement.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    this.sceneRef.nativeElement.style.rotate = `${r.toFixed(2)}deg`;
  }

  // ── Golpe en la roca ───────────────────────────────────────────────────────

  private impact(manual: boolean): void {
    const crit = Math.random() * 100 < BASE_CRIT + this.mine.critChance();
    const mult = manual ? this.comboMult : 1;
    const dmg = Math.round(DMG * mult * (crit ? CRIT_MULT : 1));
    this.hpNow -= dmg;
    this.squash = 1;
    this.flashRock = 1;
    this.freeze = crit ? 110 : 55;
    this.trauma = Math.min(1, this.trauma + (crit ? 0.45 : 0.22));
    const hit = this.pt(HIT_X, HIT_Y);
    // Chispas que salen del pico y lascas de roca que caen al suelo.
    for (let i = 0; i < (crit ? 14 : 7); i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.7) * 1.6;
      const v = 140 + Math.random() * (crit ? 260 : 160);
      this.spawn({ x: hit.x, y: hit.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.25 + Math.random() * 0.2, size: 2, color: crit ? '#ffb347' : '#fff3b0', kind: 'spark' });
    }
    for (let i = 0; i < (crit ? 6 : 3); i++) this.chip(hit.x + 8 * this.scale, hit.y, 0.4);
    this.damageText(dmg, crit);
    this.audio.play(crit ? 'pick_gem' : 'pick', crit ? 0.9 : 0.7, 0.92 + Math.random() * 0.12 + this.combo * 0.006);
    if (this.hpNow <= 0) this.breakRock();
  }

  private breakRock(): void {
    const mult = this.kind === 'vein' ? 10 : this.kind === 'gold' ? 5 : 1;
    const bonus = this.zone.run(() => this.mine.breakRock(mult));
    const c = this.pt(ROCK_CX, ROCK_CY);
    // Estallido: muchas lascas en todas direcciones, polvo y un destello.
    for (let i = 0; i < 26; i++) this.chip(c.x, c.y, 1);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, v = 20 + Math.random() * 60;
      this.spawn({ x: c.x, y: c.y + 20 * this.scale, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - 20, life: 0, max: 0.7, size: (10 + Math.random() * 10) * this.scale, color: 'rgba(180,150,120,', kind: 'puff' });
    }
    this.trauma = Math.min(1, this.trauma + (mult > 1 ? 0.9 : 0.6));
    this.freeze = mult > 1 ? 160 : 90;
    this.flash(mult > 1 ? 0.7 : 0.4);
    this.bigText('+' + mineFmt(bonus), 'is-bonus is-' + this.kind);
    this.audio.play('mine', 0.9, mult > 1 ? 0.85 : 1);
    this.flyDust(mult >= 10 ? 18 : mult > 1 ? 12 : 7);
    this.newRock(true);
  }

  /** Roca nueva: cada ROCK_VEIN_EVERY rocas sale el FILÓN; si no, a veces una de oro. */
  private newRock(animate: boolean): void {
    const n = this.mine.rocks + 1;
    this.kind = n % ROCK_VEIN_EVERY === 0 ? 'vein' : Math.random() * 100 < GOLD_ROCK_CHANCE ? 'gold' : 'normal';
    this.hpMax = this.hpNow = ROCK_HP * (this.kind === 'vein' ? VEIN_HP_MULT : 1);
    const rock = this.rockRef.nativeElement;
    rock.classList.toggle('is-gold', this.kind === 'gold');
    rock.classList.toggle('is-vein', this.kind === 'vein');
    if (!animate) return;
    this.restart(rock, 'is-new');
    // Al tocar el suelo, una nube de polvo.
    setTimeout(() => {
      const g = this.pt(ROCK_CX, FLOOR_Y - 2);
      for (let i = 0; i < 8; i++) {
        const dir = i % 2 ? 1 : -1;
        this.spawn({ x: g.x + dir * 30 * this.scale, y: g.y, vx: dir * (30 + Math.random() * 60), vy: -10 - Math.random() * 20, life: 0, max: 0.5, size: (8 + Math.random() * 6) * this.scale, color: 'rgba(170,140,110,', kind: 'puff' });
      }
      this.trauma = Math.min(1, this.trauma + 0.2);
      if (this.kind !== 'normal') this.bigText(this.pitRef.nativeElement.dataset[this.kind] ?? '', 'is-kind is-' + this.kind);
    }, 330);
  }

  // ── Efectos ────────────────────────────────────────────────────────────────

  /** Punto (x, y) de la escena de 260×200 en coordenadas de la cantera: la escena va centrada
   *  abajo y escalada desde su borde inferior central. */
  private pt(x: number, y: number): { x: number; y: number } {
    const pit = this.pitRef.nativeElement, s = this.scale;
    return { x: pit.clientWidth / 2 + (x - SCENE_W / 2) * s, y: pit.clientHeight - (SCENE_H - y) * s };
  }

  private chip(x: number, y: number, power: number): void {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * (power > 0.5 ? 2.6 : 1.4);
    const v = (80 + Math.random() * 180) * (0.6 + power);
    const cols = this.kind === 'gold' ? ['#ffd24a', '#e0a020', '#fff0a0'] : this.kind === 'vein' ? ['#c084fc', '#7e3fd0', '#e9d5ff'] : ['#8b6f5a', '#6b5240', '#a3876e', '#4a3628'];
    this.spawn({ x, y, vx: Math.cos(a) * v + 30, vy: Math.sin(a) * v, life: 0, max: 1.4, size: 2 + Math.floor(Math.random() * (power > 0.5 ? 4 : 3)), color: cols[(Math.random() * cols.length) | 0], kind: 'chip' });
  }

  private spawn(p: Particle): void { if (this.parts.length < 260) this.parts.push(p); }

  private stepParticles(dt: number): void {
    const cv = this.fxRef.nativeElement;
    const pit = this.pitRef.nativeElement;
    const w = pit.clientWidth, h = pit.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr) || !this.ctx) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      this.ctx = cv.getContext('2d');
      this.dpr = dpr;
    }
    const ctx = this.ctx!;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // La escena se encoge al alto de la cantera (franja baja): misma cuenta que pt().
    const scale = Math.min(1, h / SCENE_H);
    if (Math.abs(scale - this.scale) > 0.001 || !this.sceneRef.nativeElement.style.transform) {
      this.scale = scale;
      this.sceneRef.nativeElement.style.transform = 'scale(' + scale.toFixed(3) + ')';
    }
    const floor = this.pt(0, FLOOR_Y + 4).y;
    // Motas de polvo flotando en el aire de la cueva (ambiente).
    this.moteAcc += dt;
    if (this.moteAcc > 0.25) {
      this.moteAcc = 0;
      this.spawn({ x: Math.random() * w, y: h * (0.2 + Math.random() * 0.6), vx: 4 + Math.random() * 6, vy: -3 - Math.random() * 4, life: 0, max: 4 + Math.random() * 3, size: 1 + Math.random(), color: 'rgba(255,220,170,', kind: 'mote' });
    }
    // Sin hit-stop para las partículas de ambiente; las demás también se congelan.
    const frozen = this.freeze > 0;
    const keep: Particle[] = [];
    for (const p of this.parts) {
      const step = frozen && p.kind !== 'mote' ? 0 : dt;
      p.life += step;
      if (p.life >= p.max) continue;
      if (p.kind === 'chip') {
        p.vy += 900 * step;
        p.x += p.vx * step; p.y += p.vy * step;
        if (p.y > floor) { p.y = floor; p.vy *= p.bounced ? -0.15 : -0.4; p.vx *= 0.6; p.bounced = true; }
        ctx.globalAlpha = Math.min(1, (p.max - p.life) * 3);
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      } else if (p.kind === 'spark') {
        p.vy += 500 * step;
        const px = p.x, py = p.y;
        p.x += p.vx * step; p.y += p.vy * step;
        ctx.globalAlpha = 1 - p.life / p.max;
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(px - p.vx * 0.02, py - p.vy * 0.02); ctx.lineTo(p.x, p.y); ctx.stroke();
      } else if (p.kind === 'puff') {
        p.x += p.vx * step; p.y += p.vy * step; p.vx *= 0.95; p.vy *= 0.95;
        const k = p.life / p.max;
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color + (0.45 * (1 - k)).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + k), 0, Math.PI * 2); ctx.fill();
      } else {
        p.x += p.vx * step; p.y += p.vy * step;
        const k = p.life / p.max;
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color + (0.5 * Math.sin(k * Math.PI)).toFixed(2) + ')';
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      keep.push(p);
    }
    ctx.globalAlpha = 1;
    this.parts = keep;
  }

  /** Número de daño que salta de la roca. */
  private damageText(dmg: number, crit: boolean): void {
    const c = this.pt(ROCK_CX, ROCK_CY - 40);
    const el = document.createElement('span');
    el.className = 'mp-dmg' + (crit ? ' is-crit' : '') + (this.comboTier ? ' is-hot' : '');
    el.textContent = crit ? `${dmg}!` : String(dmg);
    el.style.left = c.x + (-10 + Math.random() * 30) * this.scale + 'px';
    el.style.top = c.y + 'px';
    el.style.setProperty('--dx', ((Math.random() - 0.3) * 40).toFixed(0) + 'px');
    this.txtRef.nativeElement.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  /** Texto grande en el centro (premio, combo, roca especial). */
  private bigText(text: string, cls: string): void {
    if (!text) return;
    const el = document.createElement('span');
    el.className = 'mp-big ' + cls;
    el.textContent = text;
    // Si ya hay textos grandes en pantalla, este sale más abajo para no pisarlos.
    const busy = this.txtRef.nativeElement.querySelectorAll('.mp-big').length;
    if (busy) el.style.marginTop = Math.min(3, busy) * 26 + 'px';
    this.txtRef.nativeElement.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  private flash(strength: number): void {
    const f = this.flashRef.nativeElement;
    f.style.setProperty('--a', strength.toFixed(2));
    this.restart(f, 'is-on');
  }

  private restart(el: HTMLElement, cls: string): void { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  private bump(el: HTMLElement): void { this.restart(el, 'is-bump'); }

  /** Motas de polvo que vuelan de la roca al contador de polvo de la ventana; cada una que llega
   *  lo hace latir y suena con un tono un poco más agudo. */
  private flyDust(count: number): void {
    const win = this.host.closest('app-mine-window') as HTMLElement | null;
    const target = win?.querySelector<HTMLElement>('.mw-dust-ico');
    if (!win || !target) return;
    const base = win.getBoundingClientRect();
    const rock = this.rockRef.nativeElement.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const sx = rock.left + rock.width / 2 - base.left, sy = rock.top + rock.height / 2 - base.top;
    const tx = to.left + to.width / 2 - base.left, ty = to.top + to.height / 2 - base.top;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('img');
      el.src = MINE_DUST_ICON;
      el.className = 'mine-fly-dust';
      el.alt = '';
      win.appendChild(el);
      const spread = (Math.random() - 0.5) * 70, up = 60 + Math.random() * 70;
      const mid = { x: (sx + tx) / 2 + spread, y: Math.min(sy, ty) - up };
      const dur = 520 + Math.random() * 260, delay = i * 45;
      const anim = el.animate([
        { transform: `translate(${sx}px, ${sy}px) scale(0.4)`, opacity: 0 },
        { transform: `translate(${sx + spread * 0.5}px, ${sy - 30}px) scale(1.4)`, opacity: 1, offset: 0.15 },
        { transform: `translate(${mid.x}px, ${mid.y}px) scale(1.1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${tx}px, ${ty}px) scale(0.7)`, opacity: 0.9 },
      ], { duration: dur, delay, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'both' });
      anim.onfinish = () => {
        el.remove();
        this.restart(target, 'is-bump');
        this.audio.play('coin', 0.35, 0.9 + i * 0.04);
      };
    }
  }
}
