// Keep the existing canvas, render loop, weather reader and observation feed.
export function installObservationMode(stage) {
  if (!stage) return;
  const doc = stage.ownerDocument;
  const win = doc.defaultView;
  const open = stage.querySelector('[data-observation-open]');
  const controls = stage.querySelector('[data-observation-controls]');
  const close = stage.querySelector('[data-observation-close]');
  const fallback = stage.querySelector('[data-observation-fallback]');
  const line = stage.querySelector('[data-observation-line]');
  const exitHelp = stage.querySelector('[data-observation-exit-help]');
  const length = 3600;
  const inLine = /\bLine(?:\/|\b)/i.test(win.navigator.userAgent);
  const orientation = win.screen?.orientation;
  const mobile = win.matchMedia('(any-pointer: coarse)').matches || inLine;
  const top = () => doc.fullscreenElement || doc.webkitFullscreenElement;
  const focus = node => node.focus({preventScroll: true});
  const action = (obj, ...names) => names.map(n => obj?.[n]).find(fn => typeof fn === 'function');
  const requestNative = action(stage, 'requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen');
  const exitNative = action(doc, 'exitFullscreen', 'webkitExitFullscreen', 'webkitCancelFullScreen');
  let session, timer, wake, wakeTask, lockTask, locked, nativeTask;

  if (mobile) stage.setAttribute('data-observation-handheld', '');
  open.hidden = false;

  function reveal() {
    if (!session) return;
    controls.hidden = false;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      // Don't take focus from a keyboard user while the exit button is selected.
      if (doc.activeElement === close && close.matches(':focus-visible')) return;
      if (doc.activeElement === close) focus(stage);
      controls.hidden = true;
    }, length);
  }

  function releaseWake(token) {
    const entry = wake;
    if (!entry || entry.token !== token) return;
    wake = undefined;
    try { Promise.resolve(entry.sentinel.release()).catch(() => {}); } catch {}
  }

  function keepAwake() {
    const token = session;
    if (!token || wake || wakeTask || doc.visibilityState !== 'visible' ||
        typeof win.navigator.wakeLock?.request !== 'function') return;
    wakeTask = Promise.resolve().then(() => {
      if (session !== token || doc.visibilityState !== 'visible') return;
      return win.navigator.wakeLock.request('screen');
    }).then(sentinel => {
      if (!sentinel) return;
      if (session !== token || doc.visibilityState !== 'visible') {
        return sentinel.release();
      }
      wake = {token, sentinel};
      sentinel.addEventListener('release', () => {
        if (wake?.sentinel === sentinel) wake = undefined;
      }, {once: true});
      if (sentinel.released && wake?.sentinel === sentinel) wake = undefined;
    }).catch(() => {}).finally(() => {
      wakeTask = undefined;
      if (session && session !== token) keepAwake();
    });
  }

  function unlock() {
    try { orientation?.unlock?.(); } catch {}
  }

  function tryLandscape() {
    const token = session;
    if (!token || !mobile || lockTask || locked || doc.visibilityState !== 'visible' ||
        typeof orientation?.lock !== 'function') return;
    const mode = token.native ? 'native' : 'viewport';
    if (token.rotation === mode) return;
    token.rotation = mode;
    lockTask = Promise.resolve().then(() => {
      if (session !== token || doc.visibilityState !== 'visible') { token.rotation = undefined; return false; }
      return Promise.resolve(orientation.lock('landscape')).then(() => true);
    }).then(acquired => {
      if (!acquired) return;
      if (session === token && doc.visibilityState === 'visible') locked = token;
      else { token.rotation = undefined; unlock(); }
    }).catch(() => {}).finally(() => {
      lockTask = undefined;
      if (session && (session !== token || (session.native && mode !== 'native'))) tryLandscape();
    });
  }

  function updateMode() {
    if (!session) return;
    stage.dataset.observe = session.native ? 'native' : 'viewport';
    fallback.hidden = session.native;
    line.hidden = session.native || !inLine;
  }

  function finish(restoreFocus = true) {
    const token = session;
    if (!token) return;
    session = undefined;
    win.clearTimeout(timer);
    controls.hidden = true;
    exitHelp.hidden = true;
    delete stage.dataset.observe;
    stage.removeAttribute('aria-label');
    stage.removeAttribute('role');
    doc.documentElement.classList.remove('observation-active');
    if (locked === token) { locked = undefined; unlock(); }
    releaseWake(token);
    if (restoreFocus) {
      win.scrollTo(token.scrollX, token.scrollY);
      focus(open);
    }
  }

  function nativeChanged() {
    if (top() === stage) {
      if (!session) {
        try { Promise.resolve(exitNative?.call(doc)).catch(() => {}); } catch {}
        return;
      }
      session.native = true;
      updateMode();
      tryLandscape();
    } else if (session?.native) {
      finish();
    }
  }

  function enter() {
    if (session || nativeTask) return;
    const token = session = {native: false, scrollX: win.scrollX, scrollY: win.scrollY};
    doc.documentElement.classList.add('observation-active');
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-label', '全画面観測。タップまたはEnterキーで終了ボタンを表示。Escapeキーで終了。');
    updateMode();
    focus(stage);
    reveal();
    keepAwake();
    // Invoked synchronously in the click; awaiting anything first can lose activation.
    if (!requestNative || !exitNative || doc.fullscreenEnabled === false && !doc.webkitFullscreenEnabled || top()) {
      tryLandscape();
      return;
    }
    try {
      nativeTask = Promise.resolve(requestNative.call(stage, {navigationUI: 'hide'}))
        .then(nativeChanged).catch(() => {}).finally(() => {
          nativeTask = undefined;
          if (session === token) tryLandscape();
        });
    } catch { tryLandscape(); }
  }

  async function exit() {
    const token = session;
    if (!token || token.exiting) return;
    if (top() !== stage) { finish(); return; }
    token.exiting = true;
    try {
      await exitNative.call(doc);
      if (session === token && top() !== stage) finish();
    } catch {
      if (session === token) { exitHelp.hidden = false; reveal(); }
    } finally { token.exiting = false; }
  }

  open.addEventListener('click', enter);
  close.addEventListener('click', () => { void exit(); });
  stage.addEventListener('click', e => {
    if (!session || e.target.closest('button')) return;
    reveal();
    keepAwake();
  });
  close.addEventListener('blur', () => { if (session) reveal(); });
  doc.addEventListener('keydown', e => {
    if (!session) return;
    if (e.key === 'Escape') { e.preventDefault(); void exit(); }
    else if (e.key === 'Tab' && controls.hidden) {
      e.preventDefault();
      reveal();
      focus(close);
    } else if (e.target === stage && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      reveal();
      focus(close);
    }
  });
  doc.addEventListener('fullscreenchange', nativeChanged);
  doc.addEventListener('webkitfullscreenchange', nativeChanged);
  doc.addEventListener('visibilitychange', () => {
    if (!session) return;
    if (doc.visibilityState !== 'visible') {
      releaseWake(session);
      if (locked === session) { locked = undefined; session.rotation = undefined; unlock(); }
      win.clearTimeout(timer);
      controls.hidden = true;
      return;
    }
    keepAwake();
    tryLandscape();
  });
  win.addEventListener('pagehide', () => finish(false));
}

installObservationMode(document.querySelector('[data-observation-window]'));
