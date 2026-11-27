import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';

/** Prado pixel-art con los sprites del mapa del juego (fondo del login y de la
 *  selección de personaje). Ocupa todo su contenedor: el padre lo posiciona. */
@Component({
  selector: 'app-pixel-meadow',
  standalone: true,
  template: '<canvas #cv></canvas>',
  styles: [':host { display: block; } canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; }'],
})
export class PixelMeadowComponent implements AfterViewInit, OnDestroy {
    /** Semilla del prado: cada pantalla puede tener el suyo (siempre igual para la misma). */
    @Input() seed = 7;
    @ViewChild('cv', { static: true }) private cv: ElementRef<HTMLCanvasElement>;
    private zone = inject(NgZone);
    private skyRaf = 0;
    private skyObserver: ResizeObserver;

    // ── Fondo: prado en pixel-art con los sprites del propio juego ──────────────
    // Se pinta UNA vez en una capa (hierba, matas, flores, rocas, ruinas, árboles) a
    // escala entera (2 px CSS por píxel de arte, × DPR) y luego, a ~15 fps y fuera
    // de Angular, solo se mueven las sombras de las nubes por encima.

    private static readonly OBJ = 'assets/tilemaps/biomas/grasslands/Objects_separated/';
    private static readonly GRASS = '#a0b35a';   // mismo verde que el mapa del juego
    private sprites: Record<string, HTMLImageElement> = {};
    private layer: HTMLCanvasElement | null = null;
    private clouds: { x: number; y: number; r: number; v: number }[] = [];

    ngAfterViewInit(): void {
        const names = ['Tree1', 'Tree2', 'Tree3', 'Tree4', 'Tree5', 'Bush3', 'Bush4', 'Bush7', 'Bush8', 'Bush10',
            'Flower1', 'Flower2', 'Flower3', 'Flower4', 'Flower5', 'Flower6', 'grass_element1', 'grass_element2', 'grass_element3',
            'Rpck_grass1', 'Rpck_grass3', 'Stone2_grass_shadow', 'Stone4_grass_shadow', 'Ruin1_grass_shadow', 'Ruin3_grass_shadow'];
        let pending = names.length;
        for (const n of names) {
            const img = new Image();
            img.onload = img.onerror = () => { if (--pending === 0) this.sizeSky(); };
            img.src = PixelMeadowComponent.OBJ + n + '.png';
            this.sprites[n] = img;
        }
        this.sizeSky();
        // ion-content puede medir 0 en el primer frame: se re-mide al tener tamaño real.
        this.skyObserver = new ResizeObserver(() => this.sizeSky());
        this.skyObserver.observe(this.cv.nativeElement);
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        this.zone.runOutsideAngular(() => {
            let last = 0;
            const loop = (t: number) => {
                this.skyRaf = requestAnimationFrame(loop);
                if (t - last < 66 || document.hidden) return;
                const dt = last ? (t - last) / 1000 : 0;
                last = t;
                this.drawSky(dt);
            };
            this.skyRaf = requestAnimationFrame(loop);
        });
    }

    ngOnDestroy(): void {
        cancelAnimationFrame(this.skyRaf);
        this.skyObserver?.disconnect();
    }

    /** Aleatorio con semilla: el prado sale siempre igual (no «salta» al redimensionar). */
    private rng(seed: number): () => number {
        let s = seed >>> 0;
        return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    }

    private sizeSky(): void {
        const cv = this.cv.nativeElement;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const W = cv.width = Math.max(1, Math.round(cv.clientWidth * dpr));
        const H = cv.height = Math.max(1, Math.round(cv.clientHeight * dpr));
        const px = Math.max(1, Math.round(2 * dpr));   // tamaño de un píxel de arte
        const aw = Math.ceil(W / px), ah = Math.ceil(H / px);   // lienzo en píxeles de arte

        // Capa estática a resolución de arte; se escala sin suavizado al pintar.
        const L = document.createElement('canvas');
        L.width = aw; L.height = ah;
        const g = L.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.fillStyle = PixelMeadowComponent.GRASS;
        g.fillRect(0, 0, aw, ah);

        const R = this.rng(this.seed);
        const put: { n: string; x: number; y: number }[] = [];
        const ok = (n: string) => this.sprites[n]?.complete && this.sprites[n].naturalWidth > 0;
        const add = (n: string, x: number, y: number) => { if (ok(n)) put.push({ n, x: Math.round(x), y: Math.round(y) }); };
        const pick = <T>(a: T[]) => a[Math.floor(R() * a.length)];

        // Suelo: matas de hierba y flores por todo el prado.
        for (let i = 0, k = Math.round(aw * ah / 380); i < k; i++) {
            add(pick(['grass_element1', 'grass_element1', 'grass_element2', 'grass_element3', 'Flower1', 'Flower2', 'Flower3', 'Flower4', 'Flower5', 'Flower6']), R() * aw - 8, R() * ah - 8);
        }
        // Rocas, piedras rúnicas y ruinas sueltas.
        for (let i = 0, k = Math.max(3, Math.round(aw * ah / 9000)); i < k; i++) {
            add(pick(['Rpck_grass1', 'Rpck_grass3', 'Stone2_grass_shadow', 'Stone4_grass_shadow', 'Bush7', 'Bush8', 'Bush10']), R() * aw - 32, R() * ah - 32);
        }
        add('Ruin1_grass_shadow', aw * 0.50 - 64, ah * 0.86 - 64);
        add('Ruin3_grass_shadow', aw * 0.62 - 64, ah * 0.12 - 64);
        // Árboles: enmarcan los bordes (arriba y abajo, y las esquinas).
        for (let x = -40; x < aw; x += 46 + R() * 34) {
            add(pick(['Tree1', 'Tree2', 'Tree3', 'Tree4']), x, -78 + R() * 18);
            add(pick(['Tree1', 'Tree2', 'Tree3', 'Tree4', 'Bush3', 'Bush4']), x + R() * 20, ah - 58 - R() * 20);
        }
        for (let y = 10; y < ah - 60; y += 44 + R() * 30) {
            add(pick(['Tree1', 'Tree2', 'Tree5', 'Bush3']), -70 + R() * 14, y);
            add(pick(['Tree1', 'Tree3', 'Tree4', 'Bush4']), aw - 58 - R() * 14, y);
        }
        // De atrás adelante: lo que está más abajo tapa a lo de arriba.
        put.sort((a, b) => (a.y + this.sprites[a.n].naturalHeight) - (b.y + this.sprites[b.n].naturalHeight));
        for (const p of put) g.drawImage(this.sprites[p.n], p.x, p.y);

        // Viñeta suave hacia los bordes (en píxeles de arte, por bandas → sigue siendo pixel-art).
        for (let i = 0; i < 6; i++) {
            g.fillStyle = `rgba(30, 40, 10, ${0.05})`;
            g.fillRect(0, 0, aw, i * 2); g.fillRect(0, ah - i * 2, aw, i * 2);
            g.fillRect(0, 0, i * 2, ah); g.fillRect(aw - i * 2, 0, i * 2, ah);
        }

        this.layer = L;
        if (!this.clouds.length) {
            this.clouds = Array.from({ length: 4 }, (_, i) => ({ x: R() * aw, y: R() * ah, r: 40 + R() * 40, v: 3 + R() * 3 + i }));
        }
        this.drawSky(0);
    }

    private drawSky(dt: number): void {
        const cv = this.cv.nativeElement;
        const g = cv.getContext('2d');
        if (!g || !this.layer) return;
        const L = this.layer;
        g.imageSmoothingEnabled = false;
        const px = cv.width / L.width;
        g.drawImage(L, 0, 0, L.width * px, L.height * px);

        // Sombras de nubes que cruzan el prado despacio (círculos de píxeles gruesos).
        g.fillStyle = 'rgba(20, 30, 10, 0.10)';
        for (const c of this.clouds) {
            c.x += c.v * dt;
            if (c.x - c.r * 2 > L.width) { c.x = -c.r * 2; c.y = Math.random() * L.height; }
            {
                const r = c.r, cx = c.x, cy = c.y;
                for (let y = -r; y < r; y += 4) {
                    const hw = Math.sqrt(r * r - y * y) * 1.6;
                    g.fillRect(Math.round(cx - hw) * px, Math.round(cy + y) * px, Math.round(hw * 2) * px, 4 * px);
                }
            }
        }
    }

}
