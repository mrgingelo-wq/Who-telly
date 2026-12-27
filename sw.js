/* Who Telly: lets the video player stream private Google Drive files.
   The player asks this page's own address for drive-video/FILE_ID, and this adds your sign-in and passes the request to Google.
   Nothing is stored here, and the sign-in goes nowhere but Google. */
"use strict";
const API = "https://www.googleapis.com/drive/v3/files/";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

/* Browsers can stop this script at any time, so it asks the open page for the sign-in each time */
async function token(clientId) {
  const own = clientId && await self.clients.get(clientId);
  const pages = own ? [own] : await self.clients.matchAll({ type: "window" });
  for (const page of pages) {
    const t = await new Promise(ok => {
      const c = new MessageChannel();
      c.port1.onmessage = e => ok(e.data);
      setTimeout(ok, 3000);
      page.postMessage({ need: "drive-token" }, [c.port2]);
    });
    if (typeof t === "string" && t) return t;
  }
  return "";
}

async function video(event, id, size) {
  const t = await token(event.clientId);
  if (!t) return new Response("Signed out", { status: 401 });
  const headers = { Authorization: "Bearer " + t };
  const range = event.request.headers.get("range");
  if (range) headers.Range = range;
  const r = await fetch(API + id + "?alt=media&supportsAllDrives=true", { headers });
  if (!r.ok) return new Response("Drive said " + r.status, { status: r.status });
  const h = new Headers({ "Content-Type": r.headers.get("Content-Type") || "video/mp4", "Accept-Ranges": "bytes" });
  const length = Number(r.headers.get("Content-Length")) || 0;
  if (length) h.set("Content-Length", length);
  if (r.status === 206) {
    /* Google may not let web pages see this header, so work it out from the request */
    let where = r.headers.get("Content-Range");
    const m = /^bytes=(\d+)-(\d*)$/.exec(range || "");
    if (!where && m && size) {
      const from = +m[1], to = length ? from + length - 1 : m[2] ? Math.min(+m[2], size - 1) : size - 1;
      where = `bytes ${from}-${to}/${size}`;
    }
    if (where) h.set("Content-Range", where);
  }
  return new Response(r.body, { status: r.status, headers: h });
}

self.addEventListener("fetch", event => {
  const u = new URL(event.request.url), base = new URL("drive-video/", self.registration.scope);
  if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return;
  const id = u.pathname.slice(base.pathname.length);
  if (!/^[\w-]{10,}$/.test(id)) return event.respondWith(new Response("Not found", { status: 404 }));
  event.respondWith(video(event, id, Number(u.searchParams.get("size")) || 0).catch(() => new Response("No connection", { status: 502 })));
});
