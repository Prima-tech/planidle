# CLAUDE.md — Idle RPG Incremental

## Reglas

- **NUNCA preguntes si enviar al móvil.** Solo deploy si el usuario lo pide explícitamente.
- **Al ejecutar una skill**, muestra qué skill y con qué argumentos antes de empezar.
- **i18n automático:** cada literal de UI nuevo va SIEMPRE con clave i18n traducida en `en.json` Y `es.json` (nunca texto suelto sin traducir). Al añadir cualquier feature con texto visible, crear ambas traducciones en el mismo cambio, sin que haga falta pedirlo.

## Stack

| Capa | Tecnología |
|------|-----------|
| UI | Angular 19 + Ionic 8 |
| Juego | Phaser 3.88.2 |
| Backend | Supabase 2.93.3 |
| Mobile | Capacitor 7.4.4 |
| Lenguaje | TypeScript 5.6 (strictNullChecks **OFF**) |
| i18n | ngx-translate (`assets/i18n/en.json`, `es.json`) |

## Comandos

```bash
npm start       # Dev server (ng serve)
npm run build   # Build → www/
npm test        # Karma unit tests
```

## Servicios clave

| Servicio | API importante |
|----------|---------------|
| `PlayerStateService` | Fuente de verdad: coins, exp, lvl, hp, mp. `collectCoins()`, `setHp()`, `setMp()` |
| `PlayerBridgeService` | Puente Phaser: `healPlayer(n)` (sprite+state), `restartGameScene()` |
| `CharacterStatsService` | Observables: `damage$`, `hp$`, `mp$`, `defense$`, `evasion$`, `critChance$`, `critDamage$`, `hpRegen$`, `mpRegen$`, `dropRate$`, `freePoints$`. `increment()`/`decrement()`/`restoreStats()` para BaseStats |
| `SaveService` | Persistencia. `isRestoring` bloquea auto-save. `pendingGains$` para offline |
| `InventoryService` | Grid 4×4×5. `addDroppedItem()`, `changes$` |
| `AsgardService` | Sesión: roster, personaje seleccionado. NO maneja Phaser |
| `WorldService` | `currentMap$` — mapa actual |
| `RegenService` | Timer 10s. `start()`/`stop()` en LayoutComponent ngOnInit/ngOnDestroy |
| `KillService` | `charKills` + `globalKills` por mapa/tipo |
| `GameLogService` | Pestañas Progreso/Combate del chat. Escucha botín/oro/nivel/recetas/misiones/bajas; Phaser empuja golpes con `reg.gameLog.playerHit/playerHurt/playerAvoid` |
| `MapStatsService` | `activeGroups$`, `sessionKills$` (se resetea en cada `create()`) |

## Bridge Angular ↔ Phaser

**GameRegistry** (`scenes/game-registry.ts`) — wrapper tipado. Usar siempre en lugar de `game.registry.get()` raw.

```typescript
// En preload() de escena Phaser:
this.reg = new GameRegistry(this.game);
// .playerBridge  .world  .inventory  .playerState  .kill  .map  .mapStats
```

**Reglas críticas:**
- Clases `Phaser.Scene` **nunca `@Injectable`** — Phaser las gestiona, Angular no.
- `LayoutComponent.registerServices()` registra servicios al arrancar (solo una vez).
- Cambio de personaje → `playerBridge.restartGameScene()` (Phaser ya corre).
- Usar `REGISTRY_KEYS`, nunca strings raw en registry.

## Persistencia (SaveService)

```typescript
interface GameSnapshot {
  playerState: PlayerState;           // coins, exp, lvl, hp, hpMax, mp, mpMax
  inventory: (InventoryItem|null)[][][];
  equipment: EquipmentSnapshot;       // set ACTIVO (roster/mapa leen el sprite de aquí)
  equipmentLoadouts?: { active: number; sets: (EquipmentSnapshot|null)[] }; // 3 sets por personaje
  mapId: string;
  kills: KillMap;                     // { mapId: { enemyType: count } }
  talents?: TalentSnapshot;
  skillSlots?: SkillSlotsSnapshot;
  baseStats?: BaseStats;              // STR/DEX/CONST/INT/MAG/CHR
  lastSeen: string;                   // ISO — última actividad real
}
```

- `isRestoring = true` durante `loadCharacter()` → bloquea auto-save (debounce 2s)
- Drops: `currency` → `playerState.collectCoins()` | `item` → `inventoryService.addDroppedItem()`

## HP vs MP — fuentes de verdad

- **Barra HP** lee `playerBridge.player.status$` (sprite Phaser), **NO** playerState
- **Barra MP** lee `playerState.state$`
- Curar HP: `playerBridge.healPlayer(amount)` — actualiza sprite + playerState
- Curar MP: `playerState.setMp(newMp, mpMax)` directamente

## Stats (BaseStats: STR/DEX/CONST/INT/MAG/CHR, base 0)

| Stat | Derivado | Fórmula |
|------|----------|---------|
| STR | Daño físico / crít / recolección | (10 + STR + equipo) × (1 + damagePercent/100) · +1% daño crít cada 5 · +1 eficiencia de minería Y tala cada 5 |
| DEX | Vel. de ataque | +1%/punto (+ equipo `attackSpeed` + talentos + buffs), cap +100% — es lo ÚNICO de DEX |
| CONST | HP máx / regen / defensa | (50 + ×10 + equipo) × (1 + hpPercent/100) · regen=[CONST/2, CONST] · defensa floor(CONST/10) |
| INT | Daño mágico / exploración | (10 + INT + equipo) × (1 + magicDamagePercent/100) · +1% metros AFK por punto |
| MAG | MP máx / regen | 50 + ×5 / regen=[MAG/2, MAG] |
| CHR | Probabilidades y EXP | evasión y prob. crít: floor(CHR/10) · drop, +% EXP de kills y +exp de skills (minería/tala, individuales): floor(CHR/2) |

- Stats arrancan en **0** (mín 0). HP/MP base 50, daño base 10 con todo a 0.
- Puntos: `(lvl−1)` totales (0 al nivel 1, +1 por nivel), gastados = `sum(stats)`
- Combate: `effectiveDmg = max(0, dmg − defense)`. Evasión: roll < evasion% → "EVADE". Crítico base 10%. Daño de jugador Y enemigos con varianza ±15% (`rollDamageVariance()` en enemy-config). Golpe básico: cono ~90° al enemigo más cercano (3 tiles).
- Poder de combate: `combatPowerScore(dps, ehp)` (media geométrica) en character-stats; `charStats.combatPower` para el jugador; el top-bar lo compara con el del enemigo base del mapa en el panel de info de mapa
- **Sin decimales**: daño (con % de arma y crítico) y demás stats se truncan con `Math.floor` (jugador y enemigo).

## Enemigos

- Jerarquía: `enemy1` → `enemy1_elite` (tras N kills) → `enemy1_oblivion` (tras N kills elite)
- Cada tipo tiene entrada en `ENEMY_REGISTRY` y en `LOOT_TABLES`
- **Progresión por `tier`** (2026-12-03; mundo 1 se termina a nivel 20): tablas `TIER_HP`/`TIER_DAMAGE`/`TIER_EXP`/`TIER_LEVEL` en enemy-config. Mundo 1: mapa 1-N = tier N (vida 30→420, nivel recomendado 1,3,5,7,10,12,15,17). Dunaris: tiers 9-16 (nv 20-40) con `enemyTier` en el mapa, que reescala vida/daño/EXP/oro de los tipos reutilizados (`enemyConfigForMap`/`mapEnemyScale` en map-config; lo usan gamescene al nacer, griddrops, AFK y el panel de poder). Regla: al entrar en un mapa un normal cae en ~4-5 golpes y al irte en 2-3. Élite ×3 vida/×2 daño, EXP ×5; oblivion ×8/×3, EXP ×14; oro `COIN_TIER(t)`. No poner números a mano: asignar tier. EXP para subir: `expNeeded` = 100 a nv 1, luego 50·nv^2,2+50 (simulado activo: nv 5 ≈ 20 min, nv 10 ≈ 2 h, nv 20 ≈ 8 h)
- **Armas = salto de poder**: espadas con daño plano + % (Daga +4 · Cimitarra +6/+15 % · Hoja Ardiente +9/+35 % · Sable Rúnico +13/+60 % · Colmillo +18/+90 % · Matadragones +25/+130 %), recetas de la mesa de trabajo con barras + materiales de los mapas previos
- **Habilidades**: pegan `skillDamagePercent(base)` = 100 % + 8 %×potencia del daño físico/mágico (gamescene.skillDamageFor); su potencia YA NO suma al ataque base. Las «Custom» de todos se desbloquean por nivel (`CUSTOM_SKILL_LEVELS`, nv 3→20; aviso «Nueva habilidad» en el registro). Filas del árbol de talentos a nv 1,3,5,8,12,16
- Bonus de botín (CHR/equipo/mapa) con desbordamiento: chance×mult > 1 → floor copias + decimal% de otra (solo items, no oro)
- **Guard crítico:** `if (this.isDead) return` en `takeDamage()` y `die()` — evita doble muerte
- Spawn escalonado al entrar al mapa: 1 cada min(2s, respawn); respawn por mapa `respawnMs` (1-1: 1 s ×10 · 1-2/1-3: 1,5 s ×10 · 1-4: 2 s ×10 · 1-5: 2 s ×8 · 1-6/1-7: 2,5 s ×8 · 1-8: 3 s ×8 · Dunaris 2,5 s ×8); sin él, `ENEMY_RESPAWN_MS` (20 s)
- Slimes de 1-1 agresivos con visión 2,5 tiles (te atacan si te acercas a 2 casillas); en Asgard los del arranque dan 6 de EXP por `killExp` del mapa
- Esquiva posicional: si el jugador sale del rango durante el wind-up del golpe enemigo → "MISS". Leash 12 tiles: abandona la caza y se cura al máximo (`dropChase()`)
- Arquetipos de ataque (`attackKind` en config): `melee` (default), `ranged` (proyectil desde 4 tiles + kiting: retrocede si te acercas, ej. gnoll1), `slam` (área telegrafiada, ej. golem1), `charge` (embestida en línea telegrafiada con empujón, ej. lizard1). `windUpMs` = telegrafía hasta el impacto (la anim se sincroniza vía timeScale). Efectos procedurales; con arte propio usar `projectileSpriteKey`/`slamSpriteKey` (keys ya cargadas)
- Élite/oblivion (por sufijo, automático en `enemy.ts`): wind-up ×0.85/×0.75, aplomo (`noFlinch`: sin hurt/retroceso; golem también por config); élite melee → slam cada 3 golpes; oblivion melee → slam cada 4 + proyectil si el jugador está lejos
- Enrage (opt-in con `enrages: true`, solo orc1): bajo 30% de vida → wind-up y cooldown ×0.8, "ENRAGE" + tinte rojizo; se le pasa al curarse por leash
- Portales: detectados en `GameScene.checkPortals()` cada frame → fade → `WorldService.setCurrentMap()` → `scene.restart()`

## Paneles del footer

- Abrir un panel cierra el del **mismo lado**. Método: `closeOtherOnSide(side, except)` en FooterBarComponent
- Panel nuevo → registrarlo en `groups` de `closeOtherOnSide()`
- `bottom: 53-54px` en paneles laterales (altura del footer: botones 40px + padding + viga de piedra 5px ≈ 51px)
- **Ventanas de la izquierda: SIEMPRE de arriba hasta abajo** (como la forja). En `modal-container.component.scss`: `top: 10px; bottom: 61px; left: calc(10px + var(--safe-left, 0px))`; y el `:host` del componente `box-sizing: border-box; height: calc(100% - 4px)` (alto FIJO, nunca `min-height`) con la zona de contenido como única zona con scroll. Nunca alto según contenido
- **Cambiar de pestaña NUNCA cambia el tamaño de la ventana, ni el ANCHO ni el ALTO.** Los modales son `width: fit-content`, así que el componente fija su ancho en `:host` (292px es el estándar: equipo, tienda, fragua, construir, talentos globales). Nunca `min-width`, que deja crecer al contenido. El alto también fijo (`height`, no `min-height`): `:host` en flex columna, cabecera fija y el contenido de cada pestaña `flex: 1; min-height: 0; overflow-y: auto`
- **Botones de pestaña todos del MISMO tamaño.** La pestaña activa solo cambia de color/brillo, nunca de ancho ni alto

## Patrón de menús (pantallas completas y menús nuevos)

- **Todo menú/pantalla nueva usa `src/theme/_menus.scss`** (`@use '../../../theme/menus' as m;`), con la paleta **`wood` (madera normal: madera+piedra del inventario)** por defecto — el usuario quiere TODOS los diseños en madera normal: `@include m.menu-palette(wood)` en el contenedor y las piezas leen `--m-*`. La paleta `slate` (negro grisáceo) existe con las mismas piezas, solo si se pide
- Piezas: `m.menu-frame` (panel con marco biselado + contorno), `m.menu-plate` (cabeceras, nombres, chips), `m.menu-cell` (campos, retratos, ranuras hundidas), `m.hanging-sign` (título de pantalla en cartel colgado de cadenas, texto dorado con contorno a píxel), `m.menu-btn-iron` (paleta de `.rpg-btn` en hierro con letra dorada para la acción principal), `m.pixel-text-outline`
- Fuente Pixelify Sans; botones SIEMPRE `.rpg-btn` (salir/destructivo: `.rpg-btn--danger`); dorado `m.$gold` para títulos, nivel y lo elegido (marco dorado + brillo); texto crema `m.$cream` sobre oscuro
- Fondo de pantallas completas: `<app-pixel-meadow [seed]="n">` (prado con los sprites del mapa, standalone: importarlo en el módulo de la página). Cada pantalla con su semilla
- Referencias: `pages/login` y `pages/globalposition`

## Casillas de objeto (SIEMPRE)

- **Toda casilla que muestra un objeto (inventario, mesa, fragua, recompensas, fichas…) lleva el fondo de METAL CÁLIDO de la fragua, nunca negro**: `radial-gradient(circle at 50% 32%, rgba(255,180,90,.12), transparent 70%), linear-gradient(180deg, #7c6650, #594434)` + aro fino `inset 0 0 0 1px #b4b4b8` (el mismo de `[data-rarity]` en global.scss; si el objeto tiene rareza, usar `[attr.data-rarity]` y el filo sale del color). Vale también para TODOS los diseños/mockups que se le enseñen al usuario. Solo una casilla VACÍA o bloqueada puede ir oscura

## Convenciones

- Estado de juego: `PlayerStateService` | Player Phaser: `PlayerBridgeService` | Inventario: `InventoryService`
- Mapa: `WorldService` | Persistencia: `SaveService` (nunca `StorageService` directo)
- Bridge: `GameRegistry` + `REGISTRY_KEYS`, nunca strings raw
- Suscripciones: `ngOnDestroy` + `unsubscribe()` o `takeUntil`
- Páginas: lazy-loaded con `loadChildren` (excepto login y globalposition)
- `sprite.once(ANIMATION_COMPLETE, ...)` en ataques — nunca `on()` (acumula listeners)

## Notas activas

- **Fuera del mapa se ve el BIOMA, no el parallax** (`scenes/gamescene/biome-surround.ts`): suelo = la casilla más repetida de la capa Base en un TileSprite que sigue a la vista; decorado (árboles, matas, flores / cactus, rocas, huesos) sembrado con semilla fija por mapa en una franja alrededor, con cull manual. Bioma por tileset (`biomeOf`: «desert» → desierto; si no, bosque). Bioma nuevo = entrada en `BIOMES` con su carpeta de PNG sueltos. Si existe `surround`, el parallax queda oculto (el ajuste de tema de parallax no tiene efecto en esos mapas)
- **Supabase es el modo por defecto** (`OFFLINE_MODE = false`; `ConnectionService` solo cae a local si está guardado `'local'` explícitamente, vía el toggle del login)
- **Ámbito por defecto: PERSONAJE.** `setFlag(id, 'char')` salvo que algo sea de cuenta por diseño. Hoy el único `'global'` es reclutar un NPC (el roster es de cuenta). Los flags de personaje viajan en `GameSnapshot.unlocks`; los de cuenta, en `global_data.account.unlocksGlobal`
- **Botones del hub bloqueados**: clase `.locked` en el `.icon-menu-wrapper` (footer-bar) y el icono se sustituye por `lock-closed` — bloqueado NO desvela qué hay detrás. Acero frío, sin reflejo ni feedback al pulsar; el handler sale con un guard. Patrón reutilizable para cualquier botón aún no desbloqueado — hoy lo usa Construir, bloqueado hasta aprender la primera receta (`cityBuild.hasAnyRecipe()`)
- **Construir: todo tras receta.** Ningún `BUILDABLE` está disponible de serie (`requiresRecipe: true` en todos). Cada uno tiene su item en `RECIPES_CATALOG` (griddrops) con `teachesBuild`; se aprende con el botón **Aprender** de su ficha del inventario → `CityBuildService.learn()` (clave global `build_recipes`). El panel Construir tiene 2 pestañas: Desbloqueadas (lo aprendido) y Admin (el catálogo entero)
- **Misiones del arco 1 (`arc: 1`, onboarding de Mordekai) solo para el PRIMER personaje de la cuenta.** El dueño es el flag global `arc1.owner.<charId>` (lo reclama el primero que carga sin dueño; `QuestService.resolveArc1Owner()` tras cargar los flags). El resto no ve el arco y recibe de serie las recetas de sus `startFlags`
- **Arranque sin tutorial** (cadena `QUESTS_NO_EXPLORATION`): NINGUNA misión se fija sola (2026-12-04, lo pidió el usuario): todas, también la primera, las da su NPC al hablarle («!» dorado → `talkToGiver` → intro + `activate`); `autoStart` ya no se usa. Las 5 primeras se cobran SOLAS (`autoClaim`) solo una vez dadas (fijadas); las bajas solo cuentan en misiones ya dadas (`QuestService.autoClaimed$` → el layout dice su `claimDialogue`). Orden: `intro_slimes` (5 slimes en Asgard → daga + 100 EXP = nivel 2 seguro; al cobrarla dejan de salir slimes en Asgard) → `intro_equipar` → `noexp_nivel_talento` (nivel 2 + talento; se cobra en silencio, sin frase de Mordekai) → hablar con Mordekai, que da `caza_slimes`: SOLO entonces se abre el portal a 1-1 (`requiresQuestGiven` del portal, `QuestService.missionGiven`; al tocarlo cerrado avisa «Habla con Mordekai») → `caza_slimes` (10 en 1-1 → auto-ataque, feature `hud.autoAttack`) → `caza_elite` (slime gigante `slime4_big` → suelta los planos del banco) → Mordekai: `noexp_mesa_trabajo`, `noexp_pico`, `noexp_armas` (solo coraza) → `noexp_kugo` → arco 2: refugio, forja, barra, `kugo_ratas` (15 ratas en 1-2). `recoge_materiales` ya NO está en esta cadena. Enemigos de misión = `questSpawns` del mapa (`untilQuest`, opcional `fromQuest`, `fromQuestGiven` y `untilLevel`): slimes pasivos en `hogar` (no salen hasta que Mordekai da `intro_slimes`: `fromQuestGiven`; entran andando desde el borde derecho de la pantalla: `enterFromRight`), gigante en 1-1. Bocadillos de NPC: z-index 40, por debajo de TODOS los menús; se cierran al alejarte del que habla (`dialogueSpeakerInRange`), no por el «NPC cercano» del botón. La interfaz aparece cuando toca: mochila oculta hasta tener algo (`layout.bagUnlocked`), botones bloqueados del hub ocultos hasta abrir el portal (`footer-bar.introDone`), primer toque al auto-ataque → Kugo cuenta lo de pelear con el juego cerrado. Diálogos de NPC = historia, nunca instrucciones de botones (para eso están los brillos de guía). Al intercalar misiones, `backfillChain()` da por hechas las previas de lo ya cobrado
- **Tala = los árboles del propio mapa** (`scenes/gamescene/tree-species.ts`): todo árbol de la capa «Objetos» cuyo dibujo esté en `TREE_SPECIES` es talable; el TIPO de árbol fija su tier (1-8) y `WOOD_TIERS` da el nivel de Tala que pide, su vida, XP y madera («Madera»…«Madera Tier 8»). Ya no hay árboles esmeralda ni se plantan sueltos (solo los 5 sitios fijos de Asgard); las zonas «arboles» de dradis y las mejoras de mapa de árboles no hacen nada. Lo limita la **energía de tala** (`ChopEnergyService`, por personaje en `GameSnapshot.chopEnergy`): 5 puntos de inicio (`ChopEnergyService.max` = 5 + `setBonus()` para futuros desbloqueos), 1 por árbol, +1 cada 3 min también con el juego cerrado; placa bajo el personaje al talar (`chop-plate.ts`: «Nv. N» arriba, temporizador del siguiente punto a la derecha, barra de XP y tramos FINOS de energía). Talado → tocón (`Broken_tree*`) y vuelve a crecer a los 5 min (`fellMapTree`); los árboles del mapa son `HarvestNode` con `mapTree` y no reservan huella (su colisión va en «Colisiones»). Con un enemigo persiguiéndote a <5 casillas el botón ataca, no tala. AFK talando = tier del último árbol talado, tantos como dé la energía. Sin `efficiency`: la tala no falla golpes
- **Claro de Asgard** (`scenes/gamescene/asgard-grove.ts`, 2026-12-04): el arranque es un claro (elipse centrada en 100,69) cerrado por un bosque espeso generado en código, NO pintado en dradis: 3 filas pegadas por tier (`GROVE_RINGS`, ~560 árboles), tier 1 (Tree5) dentro, tier 2 (Tree2), tier 3 (Tree1) fuera; los de fuera de cámara se ocultan cada 150 ms (`cullGrove`, por FPS); se cortan en los muros del castillo y se abren a la derecha (`GROVE_PATH`), por donde va el camino de tierra (pintado en dradis) hasta el portal de 1-1. Cada árbol bloquea un tramo seguido del anillo (cierra de verdad). Se talan como los del mapa pero NO vuelven: flag de personaje `asgard.grove.<idx>` y su hueco queda libre. `initAsgardGrove` corre tras edificios, recogibles, corral y nodos fijos y se salta los árboles que pisarían algo. Cambiar la geometría cambia los índices (los flags guardados apuntarían a otros árboles)
- **Rareza de objetos** (`rarity` en ITEM_CATALOG, sin definir = `'common'`): pinta la casilla con marco neón (fondo de metal cálido como las casillas de la fragua + filo del color) y perfila el sprite con 1px del color (gris/verde/azul/morado/naranja; común sin perfil). Estilos globales `[data-rarity]` en global.scss; lo lleva el objeto (`.inventory-item`/`.equip-item` con `[attr.data-rarity]`: inventario, cofre y huecos de equipo), así viaja al arrastrar. Épico+: latido del filo; `legendary`+: además destello
- **Mapas del run por PERSONAJE**: cada uno toma los suyos. Su registro de "obtenido" es el flag `map_X` del personaje (`run-stats.owned()`), NO la lista de hitos de `RunProgress` (que es de cuenta)
- **El panel del run se paga con ORO**, no con estrellas. `m.cost` (run-milestones) y `weaponCost()` (run-weapons) son precios en oro; el cobro va por `run-stats.payGold()` → `playerState.addCoins(-cost)` (no toca `lifetimeCoins`). Las estrellas siguen generándose y siguen desbloqueando la VISIBILIDAD de las armas (`unlockAtStars`), pero no se gastan en nada
- Estado de CUENTA en `global_data.account`: logros globales, talentos globales, mejoras de mapa, tienda premium, runProgress y `unlocksGlobal`. Al bajar, la nube **reemplaza** lo local — si no, otra cuenta heredaría los flags del dispositivo
- **Cambio de cuenta = nada persiste.** `fetchAndSaveLocalData` compara el `userId` con `account_local_owner` (localStorage); si es otra cuenta, `wipeLocalForAccountSwitch()` borra TODO el storage de Ionic y el localStorage (solo quedan la sesión `sb-…`, `idle.admin*` y el modo de conexión), baja lo de la cuenta y recarga la página. Cualquier clave local nueva queda cubierta sin hacer nada
- Roster LOCAL (`fillLocalRosterIfIncomplete`) reparte IDs fijos `-1..-4`, que se reciclan: solo debe correr en modo local, nunca con Supabase
- `strictNullChecks` OFF — al migrar a strict, revisar servicio a servicio
- **Cueva automática** (mapas con `MapConfig.caveWorks = { hopper }`; hoy `cueva-1-3`): la automatización de la minería va EN EL MAPA, no en una ventana idle. `CaveWorksService` (de cuenta, `cave_works_v1` / `global_data.account.caveWorks`, un estado por caverna) lleva la economía por tiempo (también con el juego cerrado, hasta llenar la tolva; tope 12 h) y `scenes/gamescene/cave-works.ts` pinta lo que se ve. Piezas (se pagan con la mena del mapa y «Tabla»): **taladro** sobre una casilla de veta o ENCIMA de una roca de mena del mapa, que desaparece sin dar botín (zonas «minerales»/«gemas»; 2 menas/min, gemas 0,5; broca hasta nv 10), **raíl** (1 mena; la vía tiene que unir, en 4 direcciones, una casilla junto al taladro con una junto a la tolva, `routeOf` = BFS), **puesto de gólem** (se forja un gólem con núcleo de mena tier 1..tier del mapa: (1+0,5·tier)/min, trabaja 30 min y descansa 10). Todo cae en el **cofre de la mina** (en el código «hopper»/«store»; fijo, sprite «chests» columna 6, tope 60 +40/nivel, se recoge a mano; su ventana tiene pestañas Cofre y Mejoras: capacidad, engranajes +10 % de producción, imán de geodas). El botón de acción junto a un taladro, puesto o cofre abre su ventana. Sorpresas: **geoda** (1,2 % por unidad, máx. 3 esperando, se abre en la ventana de la tolva) y **derrumbe** (solo con el juego abierto, corta una casilla de vía; se despeja tocándolo cerca o solo a los 2 min si hay gólems). Modo construir = barra `app-cave-works-hud` (arriba): la pieza se coloca TOCANDO la casilla y, con el raíl elegido, la vía se tiende sola por donde camina el personaje. Ventana `CaveWorksWindowComponent` (modal `caveModal`, tipo `caveWorks`) según lo tocado: tolva, taladro o puesto. El arte de taladro/vagoneta/tolva/puesto/derrumbe se dibuja a píxel en código (no hay sprites); gólems = `assets/sprites/cave/golemN_*`. Las rocas del mapa no reaparecen sobre vías ni puestos (`blocksSpawn`). Números sin afinar
- **Mesa de leñador** (`sawmill`, construible con receta; plano en el refugio por 5 Madera): sierra 2 maderas de un tier en 1 tabla de ese tier («Tabla»…«Tabla Tier 8»). Es la mesa de trabajo con otras recetas: `SawmillService extends WorkbenchService` (`SAWMILL_RECIPES`, nivel y talentos propios en `sawmill_state_v1` / `global_data.account.sawmill`) y `SawmillWindowComponent extends WorkbenchWindowComponent` (misma plantilla; cambian los estáticos `service` y `titleKey`). Comparte el modal de la mesa (`footer-bar.openWorkbenchWindow('sawmill')`). Mecánica propia (en `SawmillService`, NO usa los lotes de la mesa de trabajo): se sierra **MANTENIENDO apretado** «Serrar» (`hold()`/`release()`; la ventana usa pointerdown/up con `holdMode`): golpea solo, 6 golpes por tabla, y el **ritmo** se acelera ×1→×5 en 4 s apretando (2 → 10 golpes/s) (relleno del botón, `--saw-heat`; se enfría en 0,8 s al soltar); cada golpe emite `strike$` → sacudida del objeto + vibración. Lo serrado cae en la **BANDEJA** de la mesa (`outputView`, una fila por tipo, guardada con el snapshot) y pasa a la mochila con «Recoger». **RACHA** = sube DESPACIO (+0,2 pasos por tabla; 20 pasos = ×3, o sea 100 tablas seguidas) y multiplica EXP de la mesa y prob. de sorpresa; al dejar de serrar baja de continuo (0,25 pasos/s); solo en memoria. **CALIDAD**: la madera de un tier da SOLO tablas de ese tier, en calidades (`Tabla superior/refinada/épica/legendaria`, items propios generados en griddrops `PLANK_VARIANTS_CATALOG`); los % los sube la racha (`qualityPcts`: verde 4→40 %, azul desde ×1,4, morado desde ×2, naranja desde ×2,6) y se ven en la columna de rarezas. **TRONCO SORPRESA** = 5 % × racha (tronco raro = tabla azul o mejor 35 %, 3 tablas 30 % → a la bandeja; oro 25×tier 30 %, 1 Marca 5 % → directos; también avisa de hitos de racha, récord —se guarda— y tablas épicas+; los números que suben usan la directiva `appPopOnRise`; `surprise$` → aviso en la ventana). Iconos de madera/tabla por tier y el sprite de la mesa se GENERAN con `scripts/wood-icons` (`genwood.cjs`, `gensawmill.cjs`)
- **Dinero estilo WoW** (`utils/coins.ts`): el saldo (`playerState.coins`) es UN número en COBRE; cada metal vale 100 del anterior: cobre → plata → oro → azul (1e6) → morado (1e8). Precios y botín no cambian de unidad, solo cómo se ven. En pantalla, SIEMPRE `<app-coins [amount]="n" [size]="14" [max]="3">` (monedas con icono, solo los metales ≠ 0) o, dentro de un texto traducido, el pipe `coinsText` / `coinsText()` («2az 1o 23p 45c» · en «2b 1g 23s 45c»). Nunca `compactNumber` + icono de oro para dinero. El drop del suelo se tira en `rollDrops` y su moneda depende del montón (`coinMetalFor`: el metal más alto que alcanza; texturas `drop_coin_copper/_silver/_blue/_purple` y `drop_coin` = oro). Sprites generados recoloreando `coin.png` con `scripts/coin-icons` (`gencoins.cjs` cobre/plata; `gentiers.cjs` muestra de 11 metales: azul = zafiro, morado = amatista)
