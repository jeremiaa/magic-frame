require('dotenv').config();
const { createHmac } = require('crypto');
const { createServer } = require('http');
const { isIP } = require('net');
const { parse } = require('url');
const next = require('next');
const { Server } = require('socket.io');
const { startIngressListener } = require('./server-ingress');
const { createTunnelGate } = require('./server-tunnel');

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = process.env.PORT || 3000;
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// Der Unterpfad, unter dem Next läuft. LEER bei jeder Installation ausser dem
// Home-Assistant-Add-on — und "leer" heisst hier wörtlich: die Zeilen weiter
// unten, die ihn brauchen, werden dann nicht einmal angelegt.
const BASE_PATH = (process.env.MF_BASE_PATH || '').replace(/\/$/, '');

// TRUSTED_PROXY_HOPS=0 heisst: Davor steht nichts, die Browser verbinden sich
// direkt. Dann ist die Adresse der Verbindung die einzige Wahrheit.
const NO_PROXY = (process.env.TRUSTED_PROXY_HOPS || '').trim() === '0';

/**
 * Setzt den Unterpfad vor eine Anfrage, die ihn nicht trägt.
 *
 * Der Grund: mit gesetztem basePath beantwortet Next NUR noch Adressen MIT
 * Unterpfad. Ein Wandtablet ruft aber http://host:8098/view/kueche — ohne.
 * Ohne diese Ergänzung bekäme es ab dem Umstieg aufs Add-on-Abbild eine
 * 404-Seite, und das wäre schlimmer als der Gewinn im HA-Rahmen. Gemessen:
 * mit gesetztem basePath antwortet /view/1 mit 404, <praefix>/view/1 mit 200.
 *
 * Die Adresszeile im Browser ändert sich dabei NICHT — hier wird nichts
 * umgeleitet, nur intern anders zugestellt.
 *
 * Existiert nur, wenn es einen Unterpfad gibt. Bei allen anderen ist diese
 * Funktion `null` und der Anfrage-Pfad unverändert der von vorher.
 */
const mount = BASE_PATH
  ? (req) => {
      const u = req.url || '/';
      if (u === BASE_PATH || u.startsWith(BASE_PATH + '/') || u.startsWith(BASE_PATH + '?')) return;
      // Socket.IO hängt an seinem eigenen Pfad und geht nicht durch Next —
      // den fasst der Unterpfad nicht an.
      if (u.startsWith('/socket.io')) return;
      // Ohne Schrägstrich am Ende: Next dreht sonst eine 308-Schleife auf "/".
      req.url = u === '/' ? BASE_PATH : BASE_PATH + u;
    }
  : null;

app.prepare().then(() => {
  // Seitenleisten-Eingang fürs HA-Add-on. Ausserhalb des Add-ons ein No-Op —
  // die Umgebungsvariable setzt nur addon/run.sh. Siehe server-ingress.js.
  const ingressServer = startIngressListener({ app, handle, basePath: BASE_PATH });

  // Der Eingang für den Cloudflare-Tunnel. Er lauscht erst, wenn jemand in den
  // Einstellungen einen Tunnel startet — bis dahin ist das hier nur ein Objekt.
  // Siehe server-tunnel.js.
  const tunnelGate = createTunnelGate({ handle });

  const httpServer = createServer((req, res) => {
    // Das Kennzeichen „kam durch den Tunnel" setzt ausschliesslich die
    // Schranke. Was am normalen Port damit ankommt, hat es sich selbst gegeben.
    delete req.headers['x-mf-tunnel'];
    // Zweite Linie: Tunnel-Verkehr, der am normalen Port landet, weil im
    // Cloudflare-Dashboard der falsche Port steht. Ohne laufenden Tunnel ist
    // das immer falsch und kostet einen Vergleich.
    if (tunnelGate.shouldGate(req)) {
      tunnelGate.handleRequest(req, res);
      return;
    }
    // Real-Client-IP als x-real-ip an Next.js durchreichen.
    // Next.js 15 entfernt `request.ip`; ohne diesen Header sieht der Lockout-
    // Tracker sonst nur "0.0.0.0" und würde alle externen Clients zu einem
    // einzigen Scope zusammenwerfen. x-forwarded-for respektieren wir, falls
    // ein vertrauenswürdiger Reverse-Proxy davorsteht (Cloudflare-Tunnel,
    // nginx-proxy-manager, etc.) — die Lockout-Lib prüft das.
    if (NO_PROXY) {
      // Was hier schon drinsteht, hat der Aufrufer selbst geschrieben. Er könnte
      // sich damit der Anmelde-Sperre entziehen oder jemand anderen aussperren.
      delete req.headers['x-real-ip'];
      delete req.headers['x-forwarded-for'];
    }
    if (!req.headers['x-real-ip']) {
      // Viele Proxies schicken nur X-Forwarded-For. Der letzte Eintrag darin
      // stammt vom nächsten Proxy: die Adresse, von der er die Verbindung
      // angenommen hat. Ohne ihn sähen alle dahinter wie einer aus.
      const nearest = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
      let ip = isIP(nearest) ? nearest : req.socket?.remoteAddress || '';
      if (ip.startsWith('::ffff:')) ip = ip.slice(7);
      if (ip) req.headers['x-real-ip'] = ip;
    }
    if (mount) mount(req);
    const parsedUrl = parse(req.url, true);
    handle(req, res, parsedUrl);
  });

  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    },
    // Dieselbe zweite Linie für Live-Sync. Displays im Heimnetz werden hier
    // nie nach einer Anmeldung gefragt — nur Tunnel-Verkehr am falschen Port.
    allowRequest: tunnelGate.allowSocket,
  });
  tunnelGate.setIo(io);
  // Für den Tunnel-Manager im Next-Prozess (src/lib/tunnel/manager.ts) —
  // dasselbe Muster wie LIVE_SYNC_IO weiter unten.
  globalThis.__MF_TUNNEL_GATE = tunnelGate;

  // Der Socket ist bewusst NUR ein Empfangskanal. Displays verbinden sich
  // ohne Anmeldung (der View ist offen) und hören zu — mehr nicht.
  //
  // Früher standen hier Handler, die client-gesendete Events ungeprüft an
  // alle Displays weitergereicht haben. Wer den Server erreichte, konnte
  // damit jedes Display umschalten oder neu laden (#63). Gesendet wird
  // jetzt ausschließlich serverseitig aus den API-Routen heraus, über
  // global.LIVE_SYNC_IO — und die verlangen eine Anmeldung:
  //   POST /api/devices/navigate | clear-navigate | refresh
  io.on('connection', (socket) => {
    console.log('Display connected to live-sync:', socket.id);

    socket.on('disconnect', () => {
      console.log('Display disconnected:', socket.id);
    });
  });

  // Live-Sync muss auch IM Rahmen ankommen: der Ingress-Lauscher ist ein
  // zweiter HTTP-Server, und ohne dieses attach hört ein im Rahmen geöffneter
  // Editor die Layout-Updates nicht — er sähe Änderungen erst beim Neuladen.
  // Ausserhalb des Add-ons ist ingressServer null und hier passiert nichts.
  if (ingressServer) io.attach(ingressServer);

  // Expose the Socket.IO server so App-Router API-Routen es zum Pushen
  // von Live-Updates nutzen können.
  global.LIVE_SYNC_IO = io;

  httpServer
    .once('error', (err) => {
      console.error(err);
      process.exit(1);
    })
    .listen(port, () => {
      console.log(`> Ready on http://${hostname}:${port}`);

      // Background-DDNS-Tick: alle 60s den eigenen /api/admin/ddns/tick aufrufen.
      // Die Route entscheidet selbst, ob laut intervalMin ein echter Update fällig ist.
      // Das Kennzeichen sagt ihr, dass wir es sind — siehe src/lib/auth/internal.ts.
      const internalTag = createHmac('sha256', process.env.SESSION_SECRET || '').update('mf-internal-tag').digest('hex');
      let lastTrouble = '';
      const ddnsTick = async () => {
        let trouble = '';
        try {
          const res = await fetch(`http://127.0.0.1:${port}/api/admin/ddns/tick`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-mf-internal': internalTag },
          });
          if (!res.ok) trouble = `${res.status} ${await res.text().catch(() => '')}`.slice(0, 300);
        } catch (e) {
          trouble = `fetch failed: ${(e && (e.cause?.code || e.message)) || e}`;
        }
        // Einmal melden statt jede Minute — aber melden. Eine verschluckte 403 hat
        // hier lange verdeckt, dass der Takt nie durchkam.
        if (trouble && trouble !== lastTrouble) console.warn('[ddns-tick]', trouble);
        lastTrouble = trouble;
      };
      // Erster Tick nach 30s (App muss erst ready sein), dann alle 60s.
      setTimeout(() => {
        ddnsTick();
        setInterval(ddnsTick, 60_000);
      }, 30_000);
    });
});
