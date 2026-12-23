/** Getting between the parts of the game. The rooms are home; everything else opens over the top of them and says when it's done. */
export type Door = 'night' | 'breakfast' | 'kitchen';
export const DOORS: readonly Door[] = ['night', 'breakfast', 'kitchen'];

const INSIDE = '#from-the-rooms', DONE = 'full-steam:rooms', QUIET = 'full-steam-again.quiet';

/** One mute for the whole game. Null if nobody has ever touched it. */
export function quiet(): boolean | null { try { const v = localStorage.getItem(QUIET); return v === null ? null : v === '1'; } catch { return null; } }
export function hush(on: boolean) { try { localStorage.setItem(QUIET, on ? '1' : '0'); } catch { /* private windows keep no secrets */ } }

/** Open a door over this page, exactly as you left it. `back` is called once it has shut. */
export function open(door: Door, title: string, back: () => void): HTMLIFrameElement {
  const page = document.createElement('iframe');
  page.title = title; page.allow = 'autoplay; gamepad; fullscreen'; page.src = `./${door}/index.html${INSIDE}`;
  page.onload = () => { page.contentWindow?.focus(); };
  const hear = (e: MessageEvent) => { if (e.source !== page.contentWindow || e.data !== DONE) return; removeEventListener('message', hear); page.remove(); back(); };
  addEventListener('message', hear); document.body.append(page);
  return page;
}

/** Back to the rooms: they are the page around this one, or the page above it. */
export function goHome() {
  if (location.hash === INSIDE && parent !== window) parent.postMessage(DONE, '*'); else location.href = '../index.html';
}

/** A button, a key and a gamepad button that go home, there only while `showing` says so. Call it first: it has to work even if nothing else on the page does. */
export function wayHome(showing: () => boolean) {
  const b = document.createElement('button'); b.id = 'home'; b.type = 'button'; b.innerHTML = '<kbd>Q</kbd> All rooms';
  b.style.cssText = 'position:fixed;z-index:9;left:max(18px,env(safe-area-inset-left));top:max(14px,env(safe-area-inset-top));padding:8px 14px 9px;border:0;border-radius:9px;background:#0a0504b8;color:#f6e7c8;font:600 16px Fraunces,Georgia,serif;cursor:pointer';
  const kbd = b.firstElementChild as HTMLElement; kbd.style.cssText = 'font:400 16px Caprasimo,Georgia,serif;color:#ef8b4a;margin-right:5px'; if (matchMedia('(pointer: coarse)').matches) kbd.hidden = true;
  b.addEventListener('click', goHome); document.body.append(b);
  addEventListener('keydown', e => { if (e.code === 'KeyQ' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && showing()) goHome(); });
  let held = true;
  const look = () => { b.hidden = !showing(); const down = navigator.getGamepads?.().some(p => p?.connected && p.buttons[8]?.pressed) ?? false; if (down && !held && !b.hidden) goHome(); held = down; requestAnimationFrame(look); };
  look();
}
