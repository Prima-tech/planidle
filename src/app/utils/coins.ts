/**
 * Divisas estilo WoW. El saldo es UN número (`playerState.coins`) en COBRE y cada
 * metal vale 100 del anterior: cobre → plata → oro → azul → morado.
 * Solo cambia cómo se enseña y qué moneda cae al suelo; precios y botín siguen
 * en la misma unidad de siempre.
 */
export type CoinMetal = 'purple' | 'blue' | 'gold' | 'silver' | 'copper';

/** De mayor a menor, con su valor en cobre. */
export const COIN_METALS: { metal: CoinMetal; value: number }[] = [
  { metal: 'purple', value: 1e8 },
  { metal: 'blue',   value: 1e6 },
  { metal: 'gold',   value: 1e4 },
  { metal: 'silver', value: 1e2 },
  { metal: 'copper', value: 1 },
];
export const COPPER_PER_SILVER = 100;
export const COPPER_PER_GOLD = 10_000;

export type CoinSplit = Record<CoinMetal, number>;

export function splitCoins(amount: number): CoinSplit {
  let n = Math.max(0, Math.floor(Math.abs(Number(amount) || 0)));
  const out = {} as CoinSplit;
  for (const { metal, value } of COIN_METALS) { out[metal] = Math.floor(n / value); n %= value; }
  return out;
}

/**
 * Ventana de N metales SEGUIDOS (de mayor a menor) para la bolsa del inventario: arranca en
 * el metal más alto que alcanza el saldo (como mínimo el N-ésimo: oro-plata-cobre) y baja N.
 * Con 3: oro/plata/cobre al empezar; al llegar al azul deja de verse el cobre, y al morado
 * la plata. Los metales a 0 dentro de la ventana también salen (la vista los atenúa).
 */
export function coinWindow(amount: number, size = 3): { metal: CoinMetal; value: number }[] {
  const s = splitCoins(amount);
  const asc = [...COIN_METALS].reverse();               // cobre … morado
  let top = 0;
  asc.forEach((m, i) => { if (s[m.metal] > 0) top = i; });
  top = Math.min(asc.length - 1, Math.max(top, size - 1));
  return asc.slice(Math.max(0, top - size + 1), top + 1).reverse()
    .map(m => ({ metal: m.metal, value: s[m.metal] }));
}

/** Tira de 5 frames (80×16) de cada metal. Generadas con scripts/coin-icons. */
export const COIN_SHEETS: Record<CoinMetal, string> = {
  purple: 'assets/sprites/resources/coin_purple.png',
  blue:   'assets/sprites/resources/coin_blue.png',
  gold:   'assets/sprites/resources/coin.png',
  silver: 'assets/sprites/resources/coin_silver.png',
  copper: 'assets/sprites/resources/coin_copper.png',
};

/** Moneda que representa un montón: el metal más alto que alcanza. */
export function coinMetalFor(qty: number): CoinMetal {
  return (COIN_METALS.find(m => qty >= m.value) ?? COIN_METALS[COIN_METALS.length - 1]).metal;
}

/** Textura/animación del drop en Phaser para cada metal (las precarga gamescene). */
export const COIN_DROP: Record<CoinMetal, { texture: string; animKey: string; icon: string }> = {
  purple: { texture: 'drop_coin_purple', animKey: 'coin_spin_purple', icon: COIN_SHEETS.purple },
  blue:   { texture: 'drop_coin_blue',   animKey: 'coin_spin_blue',   icon: COIN_SHEETS.blue },
  gold:   { texture: 'drop_coin',        animKey: 'coin_spin',        icon: COIN_SHEETS.gold },
  silver: { texture: 'drop_coin_silver', animKey: 'coin_spin_silver', icon: COIN_SHEETS.silver },
  copper: { texture: 'drop_coin_copper', animKey: 'coin_spin_copper', icon: COIN_SHEETS.copper },
};

const LETTERS: Record<'es' | 'en', Record<CoinMetal, string>> = {
  es: { purple: 'mo', blue: 'az', gold: 'o', silver: 'p', copper: 'c' },
  en: { purple: 'p', blue: 'b', gold: 'g', silver: 's', copper: 'c' },
};

/** Texto plano: «2az 1o 23p 45c» (es) / «2b 1g 23s 45c» (en). Para textos traducidos. */
export function coinsText(amount: number, lang = 'es'): string {
  const s = splitCoins(amount);
  const L = LETTERS[lang.startsWith('en') ? 'en' : 'es'];
  const parts: string[] = [];
  for (const { metal } of COIN_METALS) {
    if (s[metal]) parts.push(`${metal === 'purple' ? compactInt(s[metal]) : s[metal]}${L[metal]}`);
  }
  if (!parts.length) parts.push(`0${L.copper}`);
  return (amount < 0 ? '-' : '') + parts.join(' ');
}

function compactInt(n: number): string {
  if (n < 10_000) return n.toLocaleString('es-ES');
  const units: [number, string][] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
  for (const [v, suf] of units) if (n >= v) {
    const x = Math.floor((n / v) * 10) / 10;
    return (x % 1 === 0 ? String(x) : x.toFixed(1)) + suf;
  }
  return String(n);
}
export { compactInt as compactCoinInt };
