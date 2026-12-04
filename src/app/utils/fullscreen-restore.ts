/** Recargar la página (cambio de cuenta, borrado del admin) saca SIEMPRE al navegador de
 *  pantalla completa, y no se puede volver a pedir sin un gesto del usuario. Antes de
 *  recargar se apunta si estábamos maximizados; tras la recarga, el primer toque/tecla
 *  vuelve a pantalla completa (y horizontal, si el móvil deja bloquear el giro). */
const FS_RESTORE_KEY = 'idle.fsRestore';

/** Llamar justo antes de `location.reload()`. */
export function markFullscreenForReload(): void {
  try {
    if (document.fullscreenElement) sessionStorage.setItem(FS_RESTORE_KEY, '1');
  } catch { /* sin storage */ }
}

/** Llamar una vez al arrancar la app. */
export function armFullscreenRestore(): void {
  let pending = false;
  try {
    pending = sessionStorage.getItem(FS_RESTORE_KEY) === '1';
    sessionStorage.removeItem(FS_RESTORE_KEY);
  } catch { /* sin storage */ }
  if (!pending || !document.documentElement.requestFullscreen) return;

  // Eventos que dan «activación de usuario» en todos los navegadores (pointerdown no
  // la da con el dedo; touchend/click sí).
  const events = ['click', 'touchend', 'keydown'] as const;
  const restore = () => {
    events.forEach(e => document.removeEventListener(e, restore, true));
    if (document.fullscreenElement) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
      .then(() => (screen.orientation as any)?.lock?.('landscape')?.catch?.((): void => undefined))
      .catch((): void => undefined);
  };
  events.forEach(e => document.addEventListener(e, restore, true));
}
