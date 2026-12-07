// Nightly at 23:50 WIB (16:50 UTC): records the day's public YouTube view counts (lib/ytsnap.mjs),
// so /feed/metrics can show views gained day over day.
import { getStore } from "@netlify/blobs";
import { current, saveSnapshot } from "./lib/ytsnap.mjs";

export default async () => {
  try {
    const snap = await current();
    const day = await saveSnapshot(getStore("youtube"), snap);
    return new Response("ok " + day + ": " + Object.keys(snap.v).length + " videos");
  } catch (e) {
    console.error("youtube snapshot failed:", e.message);
    return new Response(e.message, { status: 500 });
  }
};
export const config = { schedule: "50 16 * * *" };
