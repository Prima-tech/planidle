import { Direction } from "src/app/pnj/interfaces/Direction";

// Factor de resolución nativa del canvas principal: el juego se renderiza a
// devicePixelRatio y se reduce con zoom CSS. La cámara de GameScene y las medidas
// de pantalla del HUD multiplican por esto.
// Capado a 2 (antes 3): a DPR 3 el canvas son ~3M px/frame y la GPU móvil no daba
// abasto (draw calls + fillrate) → tirones. A 2 baja a ~1.3M px (~44%) con la misma
// imagen en pantalla, solo algo menos de nitidez interna. Mín 1.5 = supersampling
// suave en pantallas de baja densidad (árbol de talentos, etc.).
export const NATIVE_DPR = Math.max(Math.min(window.devicePixelRatio || 1, 2), 1.5);


export const playerAnimations = {
  IDLE :{
    [Direction.UP]: { start: 286, end: 287 },
    [Direction.LEFT]: { start: 299, end: 300 },
    [Direction.DOWN]: { start: 312, end: 313 },
    [Direction.RIGHT]: { start: 325, end: 326 },
  },
  WALK: {
    [Direction.UP]: { start: 104, end: 112 },
    [Direction.LEFT]: { start: 117, end: 125 },
    [Direction.DOWN]: { start: 130, end: 138 },
    [Direction.RIGHT]: { start: 143, end: 150 },   
  },
  ATTACK: {
    [Direction.UP]: { start: 156, end: 161 },
    [Direction.LEFT]: { start: 169, end: 174 },
    [Direction.DOWN]: { start: 182, end: 187 },
    [Direction.RIGHT]: { start: 195, end: 200 },
  },
  // Estocada (thrust) LPC: filas 4-7, 8 frames. La usan las armas tipo bastón, cuya
  // capa de ataque está dibujada para superponerse a este movimiento del cuerpo.
  THRUST: {
    [Direction.UP]: { start: 52, end: 59 },
    [Direction.LEFT]: { start: 65, end: 72 },
    [Direction.DOWN]: { start: 78, end: 85 },
    [Direction.RIGHT]: { start: 91, end: 98 },
  },
  DEATH: {
    [Direction.UP]: { start: 260, end: 265 },
    [Direction.LEFT]: { start: 260, end: 265 },
    [Direction.DOWN]: { start: 260, end: 265 },
    [Direction.RIGHT]: { start: 260, end: 265 },
  }
}

export const playerTags = {
  WALK:'player_walk_',
  IDLE: 'player_idle_',
  ATTACK:'player_attack_',
  THRUST:'player_thrust_',
  DEATH:'player_death_'
}

export const enemyAnimations = {
  IDLE :{
    [Direction.UP]: { start: 156, end: 161 },
    [Direction.LEFT]: { start: 169, end: 174 },
    [Direction.DOWN]: { start: 182, end: 187 },
    [Direction.RIGHT]: { start: 195, end: 200 },
  },
  WALK: {
    [Direction.UP]: { start: 0, end: 3 },
    [Direction.LEFT]: { start: 4, end: 7 },
    [Direction.DOWN]: { start: 8, end: 11 },
    [Direction.RIGHT]: { start: 12, end: 15 },  
  },
  ATTACK: {
    [Direction.UP]: { start: 156, end: 161 },
    [Direction.LEFT]: { start: 169, end: 174 },
    [Direction.DOWN]: { start: 182, end: 187 },
    [Direction.RIGHT]: { start: 195, end: 200 },
  }
}

export const enemyTags = {
  WALK:'_walk_',
  IDLE: '_idle_',
  ATTACK:'_attack_',
  DIE: '_die_',
}
/** Evento de window al cambiar el estilo del minimapa (Admin → Estilos → Minimapa):
 *  MobileHUDScene se relanza para redibujarlo con la forma nueva (redonda/cuadrada). */
export const MINIMAP_STYLE_EVENT = 'minimap-style-change';
/** Atributo de <html> con el estilo del minimapa. 'marco' = mapa cuadrado en panel. */
export const MINIMAP_STYLE_ATTR = 'data-minimap';
/** Evento de window al plegar/desplegar el minimapa con el tirador del aro: MobileHUDScene
 *  anima el mapa Phaser (encoger + fundido hacia el centro) sin relanzarse. */
export const MINIMAP_COLLAPSE_EVENT = 'minimap-collapse-change';
/** Atributo de <html> presente mientras el minimapa está plegado (lo lee la escena al crear). */
export const MINIMAP_COLLAPSED_ATTR = 'data-minimap-collapsed';
