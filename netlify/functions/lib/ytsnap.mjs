// Daily view snapshots of @TheMutualGolf's public YouTube feeds, for the metrics feed (/feed/metrics).
// No API key: YouTube's public feeds list the newest 15 long videos, 15 Shorts and 15 per program playlist,
// each with its current view count. Stored in Netlify Blobs store "youtube" as snap/<Jakarta day>.
import { getStore } from "@netlify/blobs";

export const CHANNEL = "I6C1BqCtVmBl2a0zQ8zjkg"; // @TheMutualGolf without the "UC"
const FEED = "https://www.youtube.com/feeds/videos.xml?playlist_id=";
const PLAYLISTS = ["PLFgDaikm8FcnhX5RoerfcB8tUZLyPx0VP", "PLFgDaikm8Fcmy0G4kIM6dhErPROCbhpPZ", "PLFgDaikm8FcmWGoE4I_HsByz4VYuwkVgr",
  "PLFgDaikm8FcmzlDskGRG2p1TDjW04Ev8q", "PLFgDaikm8FclSGB3XWx2fF9jpkAi_zze8", "PLFgDaikm8Fcn6BRiymKVyn_4Nhr6M2EWP"]; // same as videos.mjs
const TZ_MS = 7 * 3600 * 1000;
export const dayOf = (ms) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
export const shift = (day, n) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const un = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const pick = (x, re) => (x.match(re) || [])[1] || "";

async function feed(id) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 5000);
  try {
    const r = await fetch(FEED + id, { signal: c.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; site-feed-reader)" } });
    if (!r.ok) return [];
    const xml = await r.text();
    return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
      id: pick(m[1], /<yt:videoId>([^<]+)</), title: un(pick(m[1], /<title>([^<]*)</)),
      published: pick(m[1], /<published>([^<]+)</), views: +pick(m[1], /views="(\d+)"/) || 0
    })).filter((v) => v.id);
  } catch (e) { return []; } finally { clearTimeout(t); }
}

// Current views of every video the public feeds show: { at, v: { id: { t, p, n, s } } } (title, published, views, short?)
export async function current() {
  const [long, shorts, ...lists] = await Promise.all([feed("UULF" + CHANNEL), feed("UUSH" + CHANNEL), ...PLAYLISTS.map(feed)]);
  if (!long.length && !shorts.length) throw new Error("YouTube's public feed returned no videos");
  const v = {};
  const add = (x, s) => { if (!v[x.id] || x.views > v[x.id].n) v[x.id] = { t: x.title.slice(0, 120), p: x.published, n: x.views, s: s ? 1 : 0 }; };
  long.forEach((x) => add(x, false)); lists.flat().forEach((x) => add(x, false)); shorts.forEach((x) => add(x, true));
  return { at: Date.now(), v };
}

export async function saveSnapshot(store, snap) {
  const day = dayOf(snap.at);
  await (store || getStore("youtube")).setJSON("snap/" + day, Object.assign({ day }, snap));
  return day;
}
