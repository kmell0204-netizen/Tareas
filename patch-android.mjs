// Parches Android: permisos (cámara + notificaciones), versión,
// puentes AndroidExit / AndroidNotify, ícono profesional dorado+azul.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/* ============================================================
   1. AndroidManifest.xml — permisos
   ============================================================ */
const mp = 'android/app/src/main/AndroidManifest.xml';
let m = fs.readFileSync(mp, 'utf8');

const perms = [
  'android.permission.CAMERA',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
];
for (const p of perms) {
  if (!m.includes(p)) {
    m = m.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
  }
}
if (!m.includes('android.hardware.camera')) {
  m = m.replace(
    '</manifest>',
    '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>'
  );
}
fs.writeFileSync(mp, m);

/* ============================================================
   2. build.gradle — versionCode / versionName
   ============================================================ */
const gp = 'android/app/build.gradle';
let g = fs.readFileSync(gp, 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
g = g.replace(/versionCode\s+\d+/, 'versionCode ' + (process.env.GITHUB_RUN_NUMBER || 1));
g = g.replace(/versionName\s+"[^"]*"/, 'versionName "' + pkg.version + '"');
fs.writeFileSync(gp, g);

/* ============================================================
   3. MainActivity — AndroidExit + AndroidNotify
   ============================================================ */
function findMainActivity() {
  const base = 'android/app/src/main/java';
  if (!fs.existsSync(base)) return null;
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        const f = walk(p);
        if (f) return f;
      } else if (name === 'MainActivity.java') return p;
    }
    return null;
  };
  return walk(base);
}

const mainPath = findMainActivity();
if (mainPath) {
  let java = fs.readFileSync(mainPath, 'utf8');
  if (!java.includes('AndroidExitBridge') && !java.includes('AndroidNotifyBridge')) {
    // Imports
    const extraImports = [
      'import android.webkit.JavascriptInterface;',
      'import android.webkit.WebView;',
      'import android.app.NotificationChannel;',
      'import android.app.NotificationManager;',
      'import android.app.PendingIntent;',
      'import android.content.Intent;',
      'import android.os.Build;',
      'import androidx.core.app.NotificationCompat;',
    ];
    for (const imp of extraImports) {
      if (!java.includes(imp)) {
        java = java.replace(
          /import com\.getcapacitor\.BridgeActivity;/,
          'import com.getcapacitor.BridgeActivity;\n' + imp
        );
      }
    }

    // Bridges + onCreate registration
    const bridges = `
  public static class AndroidExitBridge {
    private final MainActivity activity;
    public AndroidExitBridge(MainActivity a) { this.activity = a; }
    @JavascriptInterface
    public void exit() {
      activity.runOnUiThread(() -> {
        try { activity.finishAndRemoveTask(); }
        catch (Exception e) { activity.finish(); }
      });
    }
    @JavascriptInterface
    public void finishAndRemove() { exit(); }
  }

  public static class AndroidNotifyBridge {
    private final MainActivity activity;
    private static final String CH = "control_pro_alerts";
    public AndroidNotifyBridge(MainActivity a) { this.activity = a; ensureChannel(); }
    private void ensureChannel() {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        NotificationChannel ch = new NotificationChannel(
          CH, "Alertas Control Pro", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Alarmas y recordatorios de Control Personalizado Pro");
        ch.enableVibration(true);
        NotificationManager nm = activity.getSystemService(NotificationManager.class);
        if (nm != null) nm.createNotificationChannel(ch);
      }
    }
    @JavascriptInterface
    public void show(String title, String body) {
      activity.runOnUiThread(() -> {
        try {
          Intent intent = new Intent(activity, MainActivity.class);
          intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
          int flags = PendingIntent.FLAG_UPDATE_CURRENT;
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
          PendingIntent pi = PendingIntent.getActivity(activity, 0, intent, flags);
          NotificationCompat.Builder b = new NotificationCompat.Builder(activity, CH)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title != null ? title : "Control Pro")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi);
          NotificationManager nm = (NotificationManager) activity.getSystemService(android.content.Context.NOTIFICATION_SERVICE);
          if (nm != null) nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Exception ignored) {}
      });
    }
  }
`;
    java = java.replace(/}\s*$/, bridges + '\n}\n');

    if (java.includes('super.onCreate')) {
      java = java.replace(
        /super\.onCreate\([^)]*\);/,
        (match) =>
          match +
          '\n    try {\n' +
          '      WebView webView = this.bridge.getWebView();\n' +
          '      if (webView != null) {\n' +
          '        webView.getSettings().setJavaScriptEnabled(true);\n' +
          '        webView.addJavascriptInterface(new AndroidExitBridge(this), "AndroidExit");\n' +
          '        webView.addJavascriptInterface(new AndroidNotifyBridge(this), "AndroidNotify");\n' +
          '      }\n' +
          '    } catch (Exception ignored) {}\n'
      );
    }
    fs.writeFileSync(mainPath, java);
    console.log('✓ MainActivity: AndroidExit + AndroidNotify');
  }
}

/* ============================================================
   4. ÍCONO profesional — dorado + azul (escudo / control)
   ============================================================ */
const crcT = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const cr = Buffer.alloc(4);
  cr.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, cr]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];
const sdBox = (px, py, cx, cy, hw, hh, r) => {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};
const sdCircle = (px, py, cx, cy, r) => Math.hypot(px - cx, py - cy) - r;

function icono(S, modo) {
  const buf = Buffer.alloc(S * S * 4);
  const esc = modo === 'fg' ? 0.72 : 1;

  // Paleta profesional Control Pro
  const AZUL_PROF = [2, 11, 24];       // #020b18
  const AZUL_MED = [10, 42, 90];       // profundo
  const AZUL_VIVO = [14, 165, 233];    // #0ea5e9
  const AZUL_CLARO = [56, 189, 248];   // #38bdf8
  const ORO = [212, 175, 55];          // #d4af37
  const ORO_CLARO = [240, 208, 96];    // #f0d060
  const ORO_BRILLO = [255, 244, 196];  // #fff4c4
  const BLANCO = [255, 255, 255];

  const cx = S / 2, cy = S / 2;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const px = x + 0.5, py = y + 0.5;
      let col = [0, 0, 0], a = 0;

      // Fondo azul profesional
      if (modo !== 'fg') {
        const dShape =
          modo === 'round'
            ? sdCircle(px, py, cx, cy, S / 2)
            : sdBox(px, py, cx, cy, S / 2, S / 2, S * 0.22);
        const aaShape = clamp(0.5 - dShape, 0, 1);
        if (aaShape > 0) {
          const dist = Math.hypot(px - cx, py - cy) / (S / 2);
          let bg;
          if (dist < 0.35) bg = mix(AZUL_CLARO, AZUL_VIVO, dist / 0.35);
          else if (dist < 0.7) bg = mix(AZUL_VIVO, AZUL_MED, (dist - 0.35) / 0.35);
          else bg = mix(AZUL_MED, AZUL_PROF, (dist - 0.7) / 0.3);
          col = bg;
          a = aaShape;
        }
      }

      // Anillo dorado exterior
      {
        const rOuter = S * 0.38 * esc;
        const rInner = S * 0.32 * esc;
        const d = Math.abs(Math.hypot(px - cx, py - cy) - (rOuter + rInner) / 2) - (rOuter - rInner) / 2;
        const aa = clamp(0.5 - d, 0, 1);
        if (aa > 0) {
          const ang = Math.atan2(py - cy, px - cx);
          const shine = 0.5 + 0.5 * Math.cos(ang - 0.8);
          const gold = mix(ORO, ORO_CLARO, shine);
          col = mix(col, gold, aa);
          a = Math.max(a, aa);
        }
      }

      // Escudo / panel central (forma de control)
      {
        const hw = S * 0.18 * esc;
        const hh = S * 0.22 * esc;
        const d = sdBox(px, py, cx, cy + S * 0.01 * esc, hw, hh, S * 0.04 * esc);
        const aa = clamp(0.5 - d, 0, 1);
        if (aa > 0) {
          const shade = clamp((py - (cy - hh)) / (hh * 2), 0, 1);
          const panel = mix([15, 55, 110], [8, 30, 70], shade);
          col = mix(col, panel, aa);
          a = Math.max(a, aa);
        }
      }

      // Check / marca de control dorada
      {
        // Trazo del check: dos segmentos
        const points = [
          [cx - S * 0.10 * esc, cy + S * 0.02 * esc],
          [cx - S * 0.02 * esc, cy + S * 0.12 * esc],
          [cx + S * 0.14 * esc, cy - S * 0.10 * esc],
        ];
        const thick = S * 0.035 * esc;
        for (let i = 0; i < 2; i++) {
          const p1 = points[i], p2 = points[i + 1];
          const vx = p2[0] - p1[0], vy = p2[1] - p1[1];
          const len = Math.hypot(vx, vy) || 1;
          const wx = px - p1[0], wy = py - p1[1];
          const t = clamp((wx * vx + wy * vy) / (len * len), 0, 1);
          const qx = p1[0] + t * vx, qy = p1[1] + t * vy;
          const d = Math.hypot(px - qx, py - qy) - thick;
          const aa = clamp(0.5 - d, 0, 1);
          if (aa > 0) {
            col = mix(col, ORO_CLARO, aa);
            a = Math.max(a, aa);
          }
        }
      }

      // Punto de acento dorado arriba (estilo profesional)
      {
        const d = sdCircle(px, py, cx, cy - S * 0.28 * esc, S * 0.045 * esc);
        const aa = clamp(0.5 - d, 0, 1);
        if (aa > 0) {
          col = mix(col, ORO_BRILLO, aa);
          a = Math.max(a, aa);
        }
      }

      const i = (y * S + x) * 4;
      buf[i] = col[0];
      buf[i + 1] = col[1];
      buf[i + 2] = col[2];
      buf[i + 3] = Math.round(a * 255);
    }
  }
  return png(S, S, buf);
}

const res = 'android/app/src/main/res';
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
let n = 0;

if (fs.existsSync(res)) {
  for (const [d, k] of Object.entries(dens)) {
    const dir = path.join(res, 'mipmap-' + d);
    if (!fs.existsSync(dir)) continue;
    const put = (name, size, modo) => {
      const f = path.join(dir, name);
      if (fs.existsSync(f)) {
        fs.writeFileSync(f, icono(size, modo));
        n++;
      }
    };
    put('ic_launcher.png', Math.round(48 * k), 'legacy');
    put('ic_launcher_round.png', Math.round(48 * k), 'round');
    put('ic_launcher_foreground.png', Math.round(108 * k), 'fg');
  }
  const bg = path.join(res, 'values', 'ic_launcher_background.xml');
  if (fs.existsSync(bg)) {
    fs.writeFileSync(
      bg,
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#020B18</color>\n</resources>\n'
    );
  }
}

console.log('✓ Android parcheado (ícono dorado/azul profesional + ' + n + ' iconos + alarmas + cierre total)');
export { icono };
