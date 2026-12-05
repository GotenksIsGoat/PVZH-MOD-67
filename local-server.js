const fs = require("fs");
const path = require("path");
const express = fs.existsSync(path.join(__dirname, "node_modules/express"))
  ? require("express")
  : require("./functions/node_modules/express");

const PORT = process.env.PORT || 8080;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "local_db.json");
const loadDb = () => (fs.existsSync(DB_PATH) ? JSON.parse(fs.readFileSync(DB_PATH, "utf8")) : { players: {} });
const saveDb = (db) => {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
};

const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));
const recentLogs = [];
app.use((req, _res, next) => {
  if (req.path !== "/_logs") {
    recentLogs.push({ t: new Date().toISOString(), m: req.method, u: req.originalUrl, b: req.body });
    if (recentLogs.length > 50) recentLogs.shift();
  }
  console.log(`[${req.method}] ${req.originalUrl}`);
  next();
});
app.get("/_logs", (_req, res) => res.json(recentLogs));

app.all("/gats*", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = `${proto}://${req.get("host")}`;
  const base = `${host}/api`;
  const props = {};
  const urls = {
    IdentityBaseUrl: `${base}/identity`,
    PersistenceBaseUrl: `${base}/persistence`,
    QuestsBaseUrl: `${base}/quests`,
    CraftingBaseUrl: `${base}/crafting`,
    MultiplayerBaseUrl: `${base}/multiplayer`,
    RewardBaseUrl: `${base}/reward`,
    Ea2RewardRelativeUrl: "/ea2",
    SeasonUrl: `${base}/season`,
    AccountBaseUrl: `${base}/account`,
    CopernicusUrl: `${base}/copernicus`,
    LogglyBaseUrl: `${base}/loggly`,
    TeslaBaseUrl: `${base}/tesla`,
    AssetBundlesEndpoint: `${host}/bundles`,
  };
  for (const [k, v] of Object.entries(urls)) {
    props[k] = v;
    props[`${k}Prod`] = v;
    props[`${k}_Prod`] = v;
  }
  res.json({ Throttles: { SkipDeckEditorFtue: { SamplingProb: 100 } }, Properties: props });
});

app.get("/bundles/ClientServerContentAssociations.txt", (_req, res) => {
  res.json({
    "11067.0": {
      serverVersion: "1.67.8",
      appVersions: ["1.67.8"],
    },
  });
});

app.get("/bundles/android/:ver/manifest_version", (_req, res) => {
  res.type("text/plain").send("11067");
});

app.get("/bundles/android/:ver/*AssetPathsManifest", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "manifest", "AssetPathsManifest"));
});

const versionMap = new Map();
try {
  const vData = JSON.parse(fs.readFileSync(path.join(__dirname, "public", "versions.json"), "utf8"));
  for (const e of vData.Entries || []) versionMap.set(e.Name, String(e.Version));
} catch {}

app.get("/bundles/android/:ver/*.version", (req, res) => {
  let name = req.params[0].replace(/^files\//, "");
  const v = versionMap.get(name) || versionMap.get(`AssetBundleGroupVersion.${name}`) || (name.endsWith(".abg") ? "11057" : "1");
  res.type("text/plain").send(v);
});

app.get("/bundles/android/:ver/*.abg", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "abg", path.basename(req.path)));
});

app.get("/bundles/android/:ver/files/*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "bundles", req.params[0]));
});

app.post("/api/crafting/*", (req, res) => {
  const { cardId, amount = 1 } = req.body || {};
  const uid = req.headers["x-uid"] || "default_player";
  if (cardId != null) {
    const db = loadDb();
    db.players[uid] = db.players[uid] || { inventory: {}, decks: {}, sparks: 999999 };
    const inv = db.players[uid].inventory;
    inv[String(cardId)] = Math.max(0, (inv[String(cardId)] || 0) + Number(amount));
    saveDb(db);
  }
  res.json({ sparksGained: 0, sparksSpent: 0 });
});

app.post("/api/persistence/decks", (req, res) => {
  const uid = req.headers["x-uid"] || "default_player";
  const deck = req.body || {};
  const cards = Array.isArray(deck.cards) ? deck.cards : [];
  if (cards.length > 60) return res.status(400).json({ error: "Deck exceeds 60 card limit" });
  const db = loadDb();
  db.players[uid] = db.players[uid] || { inventory: {}, decks: {}, sparks: 999999 };
  db.players[uid].decks[String(deck.id || "default")] = deck;
  saveDb(db);
  res.json({ ok: true, maxDeckSize: 60 });
});

app.get("/api/persistence/decks", (req, res) => {
  const uid = req.headers["x-uid"] || "default_player";
  const db = loadDb();
  const decks = Object.values((db.players[uid] && db.players[uid].decks) || {});
  res.json({ decks });
});

const DEFAULT_CARDS = { "10": 4, "19": 4, "20": 4, "23": 4, "28": 4, "30": 4, "40": 4, "41": 4, "45": 4, "51": 4, "52": 4, "113": 4, "114": 4, "131": 4, "133": 4, "137": 4, "168": 4, "177": 4, "239": 4, "250": 4, "321": 4, "326": 4, "350": 4 };

app.post("/apiv1/inventory/sync", (req, res) => {
  const uid = req.headers["x-uid"] || "default_player";
  const db = loadDb();
  const p = (db.players[uid] = db.players[uid] || { inventory: { ...DEFAULT_CARDS }, heroes: { Penelopea: 1, CptBrainz: 1 }, sparks: 999999 });
  const body = req.body || {};
  if (body.Cards && Object.keys(body.Cards).length > 0) p.inventory = { ...p.inventory, ...body.Cards };
  else if (!p.inventory || Object.keys(p.inventory).length === 0) p.inventory = { ...DEFAULT_CARDS };
  if (body.Heroes) p.heroes = { Penelopea: 1, CptBrainz: 1, ...p.heroes, ...body.Heroes };
  saveDb(db);
  res.json({
    Cards: p.inventory || {},
    Heroes: p.heroes || { Penelopea: 1, CptBrainz: 1 },
    Currencies: body.Currencies || {},
    UnopenedBoosterPacks: [],
    GemsEarned: 999999,
    GemsPurchased: 0,
    SilverAcquired: 0,
    SilverSpent: 0,
    Sparks: p.sparks ?? 999999,
    InstallDate: 1700000000,
    Events: {},
    DailyBattleProgress: {},
    EventPoints: 0,
  });
});

app.post("/apiv1/user/sync", (req, res) => {
  const uid = req.headers["x-uid"] || "default_player";
  const db = loadDb();
  const p = (db.players[uid] = db.players[uid] || { inventory: {}, heroes: { Penelopea: 1, CptBrainz: 1 }, sparks: 999999 });
  p.tagCounters = { "TC-63": 1, "TC-64": 1, "TC-65": 1, ...(p.tagCounters || {}), ...((req.body && req.body.TagCounters) || {}) };
  p.namedDates = { ...(p.namedDates || {}), ...((req.body && req.body.NamedDates) || {}) };
  saveDb(db);
  res.json({
    TagCounters: p.tagCounters,
    NamedDates: p.namedDates,
  });
});

app.post("/apiv1/decks/sync", (req, res) => {
  const uid = req.headers["x-uid"] || "default_player";
  const db = loadDb();
  db.players[uid] = db.players[uid] || { inventory: {}, decks: {}, sparks: 999999 };
  const incoming = (req.body && Array.isArray(req.body.Decks)) ? req.body.Decks : [];
  if (incoming.length > 0) {
    db.players[uid].decksList = incoming;
    saveDb(db);
  }
  res.json({ Decks: db.players[uid].decksList || incoming });
});

app.get("/apiv1/:uid/display-id", (_req, res) => res.json({ displayId: "PvZHMod" }));

app.get("/apiv2/playerInfo", (_req, res) => {
  res.json({
    PurchaseHistorySummary: { ProductPurchaseCounts: {}, Products: {}, LifetimeCashSpend: 0, LastCashPurchase: 0 },
  });
});

app.get("/api/multiplayer/pvp/v1/playerPvpData", (_req, res) => {
  res.json({ stars: 0, rank: 1, streakBonus: 0, gamesPlayed: 0, wins: 0, losses: 0, season: "1", mmr: 0, trophies: 0, leaderboardRank: 0, playerName: "PvZHMod" });
});

app.get("/api/multiplayer/pvp/v1/leagueLeaderboard", (_req, res) => {
  res.json([]);
});

app.get("/api/multiplayer/seasons/v1/history", (_req, res) => {
  res.json({ seasons: {} });
});

app.all("/api*", (req, res) => res.json({ ok: true, path: req.path }));

app.listen(PORT, "0.0.0.0", () => console.log(`PvZ Heroes Mod local server listening on http://0.0.0.0:${PORT}`));
