const duration = 8000;

function available(snapshot, now) {
  return snapshot?.status === 'available' && snapshot.expiresAt > now && snapshot.cats.length > 0;
}

// Use confirmed representative points, never animated positions. The marker
// means "look around here", not an exact position or a new observation.
export function createCatHint(canvas, status, {
  now = Date.now, later = setTimeout, cancel = clearTimeout,
} = {}) {
  const doc = canvas.ownerDocument;
  const button = doc.createElement('button');
  button.className = 'cat-hint-button';
  button.type = 'button';
  button.hidden = true;
  button.textContent = '観測ヒント';
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-label', '観測ヒント：猫の区域の目安を表示');
  status.after(button);

  const overlay = doc.createElement('div');
  overlay.className = 'cat-hint-layer';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.hidden = true;
  canvas.after(overlay);

  let snapshot, signature, timer;

  function hide() {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
    overlay.hidden = true;
    overlay.replaceChildren();
    button.setAttribute('aria-pressed', 'false');
  }

  function sync(next) {
    snapshot = next;
    const visible = available(snapshot, now());
    const nextSignature = visible ? JSON.stringify([
      snapshot.stateAt, snapshot.cats.map(cat => [cat.x, cat.y]),
    ]) : null;
    if (signature !== nextSignature) hide();
    signature = nextSignature;
    button.hidden = !visible;
  }

  button.addEventListener('click', () => {
    if (!available(snapshot, now())) {
      sync(snapshot);
      return;
    }
    if (!overlay.hidden) {
      hide();
      return;
    }
    const unique = new Map(snapshot.cats.map(cat => [`${cat.x},${cat.y}`, cat]));
    for (const cat of unique.values()) {
      const mark = doc.createElement('span');
      mark.className = 'cat-hint-area';
      mark.style.left = `${cat.x * 100}%`;
      mark.style.top = `${cat.y * 100}%`;
      overlay.append(mark);
    }
    overlay.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    timer = later(() => {
      hide();
      sync(snapshot);
    }, Math.min(duration, snapshot.expiresAt - now()));
  });

  return { sync };
}
