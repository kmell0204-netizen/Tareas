/* Puente nativo Capacitor — solo en Android.
   - Descargas blob → Guardar/Compartir
   - Cierre total de la app
   - Notificaciones (AndroidNotify) */
(function () {
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;

  ['showDirectoryPicker', 'showOpenFilePicker', 'showSaveFilePicker'].forEach(function (k) {
    try { Object.defineProperty(window, k, { value: undefined, writable: true, configurable: true }); }
    catch (e) { try { window[k] = undefined; } catch (_) {} }
  });

  var blobs = new Map();
  var _create = URL.createObjectURL.bind(URL);
  var _revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = function (o) {
    var u = _create(o);
    if (o instanceof Blob) blobs.set(u, o);
    return u;
  };
  URL.revokeObjectURL = function (u) {
    setTimeout(function () { blobs.delete(u); }, 20000);
    return _revoke(u);
  };

  function isDownload(a) {
    return a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:)/.test(a.href || '');
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  async function saveNative(a) {
    var name = (a.getAttribute('download') || 'archivo').replace(/[\\/:*?"<>|]/g, '_');
    try {
      var blob = blobs.get(a.href) || (await (await fetch(a.href)).blob());
      var data = await toBase64(blob);
      var P = C.Plugins;
      var res = await P.Filesystem.writeFile({ path: name, data: data, directory: 'CACHE' });
      await P.Share.share({ title: name, url: res.uri, dialogTitle: 'Guardar o compartir ' + name });
    } catch (e) {
      if (e && /cancel/i.test(String(e.message || e))) return;
      console.error('native-bridge', e);
      alert('No se pudo guardar el archivo: ' + (e && e.message ? e.message : e));
    }
  }

  var _click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isDownload(this)) { saveNative(this); return; }
    return _click.apply(this, arguments);
  };
  var _dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (ev) {
    if (ev && ev.type === 'click' && isDownload(this)) { saveNative(this); return true; }
    return _dispatch.apply(this, arguments);
  };
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
    if (a && isDownload(a)) { ev.preventDefault(); saveNative(a); }
  }, true);

  /* ===== CIERRE TOTAL ===== */
  function exitFull() {
    try {
      var P = C.Plugins || {};
      if (P.App && typeof P.App.exitApp === 'function') { P.App.exitApp(); return; }
    } catch (e) {}
    try {
      if (window.AndroidExit && typeof window.AndroidExit.exit === 'function') {
        window.AndroidExit.exit(); return;
      }
      if (window.AndroidExit && typeof window.AndroidExit.finishAndRemove === 'function') {
        window.AndroidExit.finishAndRemove(); return;
      }
    } catch (e) {}
    try { if (navigator.app && navigator.app.exitApp) { navigator.app.exitApp(); return; } } catch (e) {}
    try { window.close(); } catch (e) {}
    try { location.href = 'about:blank'; } catch (e) {}
  }
  window.__kmellExitApp = exitFull;

  /* ===== NOTIFICACIONES (AndroidNotify + Capacitor) ===== */
  if (!window.AndroidNotify) {
    window.AndroidNotify = {
      show: function (title, body) {
        try {
          var P = C.Plugins || {};
          if (P.LocalNotifications && P.LocalNotifications.schedule) {
            var id = Math.floor(Date.now() % 100000) + 1;
            P.LocalNotifications.schedule({
              notifications: [{
                title: String(title || 'Control Pro'),
                body: String(body || ''),
                id: id,
                schedule: { at: new Date(Date.now() + 400) },
                sound: 'default',
                smallIcon: 'ic_stat_icon_config_sample'
              }]
            }).catch(function () {});
            return true;
          }
        } catch (e) {}
        return false;
      }
    };
  }

  /* Mejorar Web Notification → nativa en Android */
  try {
    var OrigNotif = window.Notification;
    if (OrigNotif) {
      window.Notification = function (title, opts) {
        opts = opts || {};
        try {
          if (window.AndroidNotify && window.AndroidNotify.show) {
            window.AndroidNotify.show(title, (opts && opts.body) || '');
          }
        } catch (e) {}
        try { return new OrigNotif(title, opts); } catch (e) { return { close: function () {} }; }
      };
      window.Notification.permission = OrigNotif.permission;
      window.Notification.requestPermission = OrigNotif.requestPermission.bind(OrigNotif);
    }
  } catch (e) {}
})();
