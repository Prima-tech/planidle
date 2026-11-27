
import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { GameApiService } from 'src/app/services/game-api.service';
import { StorageService } from 'src/app/services/storage.service';
import { SupabaseService } from 'src/app/services/supabase.service';
import { ConnectionService } from 'src/app/services/connection.service';
import { AdminService } from 'src/app/services/admin.service';
import { SaveService } from 'src/app/services/save.service';
import { APP_VERSION } from 'src/app/version';

@Component({
    selector: 'app-login',
    templateUrl: './login.page.html',
    styleUrls: ['./login.page.scss'],
    standalone: false,
})
export class LoginPage implements OnInit, AfterViewInit, OnDestroy {
    @ViewChild('sky', { static: true }) private skyRef: ElementRef<HTMLCanvasElement>;
    private skyRaf = 0;
    private skyObserver: ResizeObserver;

    email = '';
    password = '';
    loading = false;
    error = '';
    /** Toggle: true = conectar a Supabase · false = jugar en local. */
    // Por defecto, Supabase (ngOnInit lo pisa con lo guardado, si hay algo).
    useSupabase = true;
    /** Vista del toggle "Local": ON = jugar en local (inverso de useSupabase). */
    get localMode(): boolean { return !this.useSupabase; }
    set localMode(v: boolean) { this.useSupabase = !v; }
    /** Toggle: true = modo admin (todo desbloqueado) · false = juego normal (oculta lo no desbloqueado). */
    admin = false;
    readonly appVersion = APP_VERSION;
    /** ID de la sesión de invitado local pendiente de reanudar (tras cerrar sesión). Si
     *  no es null, el botón de invitado pasa a "Continuar como invitado (ID)". */
    guestId: string | null = null;

    constructor(
        private router: Router,
        private toastCtrl: ToastController,
        private api: GameApiService,
        private storageService: StorageService,
        private supabaseService: SupabaseService,
        private connection: ConnectionService,
        private adminService: AdminService,
        private saveService: SaveService,
        private translate: TranslateService,
        private zone: NgZone,
    ) { }

    async ngOnInit() {
        await this.connection.load();
        this.useSupabase = this.connection.useSupabase;
        this.admin = this.adminService.isAdmin;

        // Auto-entrada: si hay una sesión VÁLIDA (confirmada por el servidor), el jugador
        // nunca "inició sesión" de nuevo — la revivimos y entramos directos, saltándonos
        // el login. La autenticación requiere red: sin conexión, o si la cuenta ya no
        // existe (p. ej. wipe del admin), hasValidServerSession() da false → se queda en
        // el login en vez de entrar como un "invitado fantasma" con datos locales.
        const skipAuto = await this.connection.consumeAutoLoginSuppression();
        if (!skipAuto && this.useSupabase && await this.supabaseService.hasValidServerSession()) {
            if (await this.blockIfRestricted()) return;
            this.router.navigate(['/globalposition']);
            return;
        }

        // No hubo auto-entrada: ¿hay una sesión de invitado local que reanudar? (queda
        // viva tras "Cerrar sesión" porque el invitado no tiene credenciales con que
        // volver). Si la hay, el botón ofrecerá "Continuar como invitado (ID)".
        this.guestId = await this.supabaseService.getLocalGuestId();
    }

    /** Cuenta con acceso BLOQUEADO (baneada por el admin, o soft-delete de "Borrar
     *  cuenta (nube)"): cierra la sesión, pinta el error y devuelve true. Se comprueba
     *  en TODAS las vías de entrada (auto-entrada, invitado y email). */
    private async blockIfRestricted(): Promise<boolean> {
        const block = await this.supabaseService.accessBlock();
        if (!block) return false;
        await this.supabaseService.signOut();
        this.guestId = null;
        this.error = this.translate.instant('LOGIN.ERR.BANNED');
        return true;
    }

    /** Reanuda la MISMA cuenta invitada guardada localmente: valida contra el servidor
     *  (requiere red), reactiva el modo Supabase y entra SIN crear otra cuenta ni borrar
     *  el progreso. */
    async resumeGuest() {
        if (this.loading) return;
        this.error = '';
        this.loading = true;
        try {
            if (!await this.supabaseService.hasValidServerSession()) {
                // Sin red, o la cuenta invitada ya no existe (p. ej. wipe del admin).
                this.error = this.translate.instant('LOGIN.ERR.CONNECTION');
                return;
            }
            if (await this.blockIfRestricted()) return;
            await this.connection.setUseSupabase(true);
            this.adminService.setAdmin(this.admin);
            this.router.navigate(['/globalposition']);
        } catch (e: any) {
            this.error = e?.message ?? this.translate.instant('LOGIN.ERR.CONNECTION');
        } finally {
            this.loading = false;
        }
    }

    /** Entra como INVITADO: crea (o revive) una cuenta anónima y va al juego.
     *  Fuerza modo Supabase para que la sesión anónima se sincronice y persista. */
    async loginAsGuest() {
        if (this.loading) return;
        this.error = '';
        this.loading = true;
        try {
            // 1. Crear la cuenta invitada (anónima). Si el alta falla (p. ej. "Anonymous
            //    sign-ins disabled"), NO tocamos nada local: el usuario conserva sus datos.
            const { data, error } = await this.supabaseService.signInAnonymously();
            if (error) {
                this.error = error.message;
                return;
            }

            // 2. Alta OK → empezar LIMPIO. Una cuenta invitada nueva no debe heredar datos
            //    locales previos del dispositivo (p. ej. una partida en modo local, con IDs
            //    negativos y equipo puesto). Borramos el local y repoblamos el roster fresco
            //    de la cuenta recién creada. (El re-fetch cubre también el caso en que el
            //    fetch interno de signInAnonymously fallara y dejara el roster viejo.)
            await this.saveService.wipeAllData();
            await this.connection.setUseSupabase(true);   // re-fija el modo tras el wipe
            this.adminService.setAdmin(this.admin);         // re-fija admin tras el wipe
            if (data?.user) await this.supabaseService.fetchAndSaveLocalData(data.user.id);

            this.router.navigate(['/globalposition']);
        } catch (e: any) {
            this.error = e?.message ?? this.translate.instant('LOGIN.ERR.CONNECTION');
        } finally {
            this.loading = false;
        }
    }

    async login() {
        if (this.loading) return;
        this.error = '';

        // Persiste el modo elegido (lo respeta el botón Guardar dentro del juego).
        await this.connection.setUseSupabase(this.useSupabase);
        // Persiste el modo admin (lo lee TalentService/paneles para mostrar u ocultar lo no desbloqueado).
        this.adminService.setAdmin(this.admin);

        // Modo local: sin autenticación, directo al juego (datos solo en local).
        if (!this.useSupabase) {
            this.router.navigate(['/globalposition']);
            return;
        }

        const email = this.email.trim();
        const password = this.password;
        if (!email || !password) {
            this.error = this.translate.instant('LOGIN.ERR.CREDENTIALS');
            return;
        }

        this.loading = true;
        try {
            // 1. Intenta iniciar sesión (esto dispara fetchAndSaveLocalData)
            let { error } = await this.supabaseService.signIn(email, password);
            let accountCreated = false;

            // 2. Si las credenciales no existen, crea la cuenta y reintenta.
            //    (requiere que "Confirm email" esté DESACTIVADO en Supabase Auth)
            if (error && /invalid login credentials/i.test(error.message)) {
                const { data, error: signUpError } = await this.supabaseService.signUp(email, password);
                if (signUpError) { this.error = signUpError.message; return; }
                // Sin sesión tras el alta → "Confirm email" está activado en Supabase
                if (!data?.session) {
                    this.error = this.translate.instant('LOGIN.ERR.CONFIRM_EMAIL');
                    return;
                }
                accountCreated = true;
                ({ error } = await this.supabaseService.signIn(email, password));
            }

            if (error) { this.error = error.message; return; }

            // 2.5. Cuenta bloqueada (baneo del admin o soft-delete) → cerrar sesión
            //      y bloquear el acceso.
            if (await this.blockIfRestricted()) return;

            // Alta nueva → toast verde "Cuenta creada" (overlay de Ionic: sobrevive a la navegación).
            if (accountCreated) this.showAccountCreatedToast();

            // 3. Sesión activa + datos en local → al juego
            this.router.navigate(['/globalposition']);
        } catch (e: any) {
            this.error = e?.message ?? this.translate.instant('LOGIN.ERR.CONNECTION');
        } finally {
            this.loading = false;
        }
    }

    /** Toast de confirmación tras crear la cuenta (pequeño, arriba-izquierda). */
    private async showAccountCreatedToast(): Promise<void> {
        const toast = await this.toastCtrl.create({
            message: this.translate.instant('LOGIN.ACCOUNT_CREATED'),
            icon: 'checkmark-circle',
            cssClass: 'toast-account-created',   // estilo en global.scss
            position: 'top',
            duration: 2500,
        });
        await toast.present();
    }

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
            img.src = LoginPage.OBJ + n + '.png';
            this.sprites[n] = img;
        }
        this.sizeSky();
        // ion-content puede medir 0 en el primer frame: se re-mide al tener tamaño real.
        this.skyObserver = new ResizeObserver(() => this.sizeSky());
        this.skyObserver.observe(this.skyRef.nativeElement);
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
        const cv = this.skyRef.nativeElement;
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
        g.fillStyle = LoginPage.GRASS;
        g.fillRect(0, 0, aw, ah);

        const R = this.rng(7);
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
        const cv = this.skyRef.nativeElement;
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
