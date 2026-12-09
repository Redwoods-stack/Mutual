/**
 * GET /feed/metrics — read-only daily metrics feed for the daily update in Claude.
 *
 * Mutual's dashboard has no analytics of its own yet; what it does track is YouTube views from the public
 * feeds (same source as /api/videos). This feed compares the nightly snapshots (youtube-snapshot.mjs,
 * 23:50 WIB) of the latest complete Jakarta day ("day", i.e. yesterday) and the day before.
 * It changes no content, takes no input besides the key and an optional ?day=YYYY-MM-DD, and returns no credentials.
 *
 * Open (owner's choice, Dec 2026): everything here is public YouTube data, so no key is needed. A key sent anyway
 * (Netlify env METRICS_KEY, shared with Maple's feed) must match, else 401; keyed and open answers are the same.
 */
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { current, dayOf, shift } from "./lib/ytsnap.mjs";

const env = (k) => (globalThis.Netlify ? Netlify.env.get(k) : process.env[k]) || "";
const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > (n || 70) ? s.slice(0, (n || 70) - 1) + "…" : s; };
const pday = (p) => (p ? dayOf(new Date(p).getTime()) : "");

// "none" = no key sent, "ok" = right key, "bad" = a key that doesn't match.
function access(req, url) {
  const auth = req.headers.get("authorization") || "";
  const got = (auth.startsWith("Bearer ") ? auth.slice(7) : "") || req.headers.get("x-metrics-key") || url.searchParams.get("key") || "";
  if (!got) return "none";
  const want = env("METRICS_KEY");
  if (!want) return "bad";
  const h = (s) => crypto.createHash("sha256").update(String(s)).digest();
  return crypto.timingSafeEqual(h(got), h(want)) ? "ok" : "bad";
}

// Views gained on `day`: growth of every video in both snapshots + all views of videos first published that day.
function gains(a, b, day) {
  if (!a || !b) return null;
  const out = [];
  Object.keys(a.v).forEach((id) => {
    const x = a.v[id];
    if (b.v[id]) out.push({ id, g: Math.max(0, x.n - b.v[id].n) });
    else if (pday(x.p) === day) out.push({ id, g: x.n });
  });
  return out;
}
function row(s, before, day) {
  if (!s) return null;
  const ids = Object.keys(s.v), g = gains(s, before, day);
  return {
    trackedVideos: ids.length, shorts: ids.filter((id) => s.v[id].s).length,
    viewsOnTrackedVideos: ids.reduce((t, id) => t + s.v[id].n, 0),
    viewsGained: g ? g.reduce((t, x) => t + x.g, 0) : null,
  };
}

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return reply(405, { error: "GET only" });
  const url = new URL(req.url);
  const acc = access(req, url);
  if (acc === "bad") { await new Promise((r) => setTimeout(r, 800)); return reply(401, { error: "Wrong key. Leave the key out; this feed is open." }); }

  const today = dayOf(Date.now());
  const asked = url.searchParams.get("day") || "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < today ? asked : shift(today, -1);
  const prev = shift(day, -1);

  // Public Instagram numbers for @themutualgolf, read by the Maple site (which holds the group's Instagram login) with
  // Meta Business Discovery: followers, following, posts, per-post likes and comments. Started now, awaited below.
  const igP = (async () => {
    try {
      const r = await fetch("https://themaple.media/feed/ig-public?account=themutualgolf&day=" + day, { signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      if (!j || !j.available) return { available: false, reason: short((j && j.reason) || "HTTP " + r.status, 160) };
      delete j.previousDay; // j.day is the day's row (followers, following, posts); the date is the feed's own 'day'
      return j;
    } catch (e) { return { available: false, reason: short(e && e.message, 160) || "failed" }; }
  })();

  let youtube;
  try {
    const store = getStore("youtube");
    const read = (d) => store.get("snap/" + d, { type: "json" }).catch(() => null);
    const [a0, b, c] = await Promise.all([read(day), read(prev), read(shift(prev, -1))]);
    const keys = [];
    for await (const page of store.list({ prefix: "snap/", paginate: true })) page.blobs.forEach((x) => keys.push(x.key.slice(5)));
    keys.sort();
    let a = a0, live = null;
    if (!a) { live = await current(); a = live; } // no nightly snapshot for that day yet: show the numbers as of now
    const g = gains(a, b, day) || [];
    const top = g.filter((x) => x.g > 0).sort((x, y) => y.g - x.g).slice(0, 3).map((x) => ({ title: short(a.v[x.id].t), views: a.v[x.id].n, gained: x.g, short: !!a.v[x.id].s }));
    const uploads = Object.keys(a.v).filter((id) => pday(a.v[id].p) === day).map((id) => ({ title: short(a.v[id].t), views: a.v[id].n, short: !!a.v[id].s }));
    const newest = Object.keys(a.v).map((id) => Object.assign({ id }, a.v[id])).sort((x, y) => (x.p < y.p ? 1 : -1))[0];
    youtube = {
      available: true, channel: "@TheMutualGolf", source: "YouTube public feeds (same as the site's /api/videos)",
      scope: "Newest 15 long videos, 15 Shorts and 6 program playlists; channel totals and subscribers need a YouTube API key.",
      day: row(a, b, day), previous: row(b, c, prev),
      topVideosByViewsGained: top, uploadsOnDay: uploads,
      latestUpload: newest ? { title: short(newest.t), published: pday(newest.p), views: newest.n, short: !!newest.s } : null,
      historyStartsOn: keys[0] || null,
      note: live ? "No nightly snapshot for " + day + " (snapshots are taken at 23:50 WIB); 'day' shows views as of " + new Date(live.at).toISOString() + "." : (!b ? "Views gained needs the snapshot of " + prev + ", which doesn't exist yet." : undefined),
    };
  } catch (e) {
    youtube = { available: false, reason: short(e && e.message, 160) || "failed" };
  }

  return new Response(JSON.stringify({
    brand: "Mutual (The Mutual Golf)", access: "public", generatedAt: new Date().toISOString(), timezone: "Asia/Jakarta (WIB)", day, previousDay: prev,
    youtube, instagram: await igP,
    notTrackedYet: ["YouTube subscribers and channel totals", "Instagram reach, views, saves and shares (not public)", "website visits"],
  }), { status: 200, headers: Object.assign({}, headers, acc === "ok" ? {} : {
    "cache-control": "public, max-age=0, must-revalidate", "netlify-cdn-cache-control": "public, s-maxage=600",
    "netlify-vary": "query, header=authorization|x-metrics-key" }) });
};

export const config = { path: "/feed/metrics" };
