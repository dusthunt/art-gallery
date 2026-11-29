// Serves the gallery: the page, the layout (cache/gallery.json), and the resized images.
//   bun server.ts            (PORT, default 4300)
import { join, normalize } from "node:path";

const ROOT = import.meta.dir;
const PORT = Number(process.env.PORT ?? 4300);

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/gallery.json") {
      return new Response(Bun.file(join(ROOT, "cache/gallery.json")), { headers: { "Cache-Control": "no-cache" } });
    }
    const img = pathname.match(/^\/img\/(sm|md|lg)\/([0-9a-f]{12})\.jpg$/);
    if (img) {
      const f = Bun.file(join(ROOT, "cache/img", img[1], `${img[2]}.jpg`));
      return (await f.exists())
        ? new Response(f, { headers: { "Cache-Control": "public, max-age=86400" } })
        : new Response("Not found", { status: 404 });
    }
    const rel = normalize(pathname === "/" ? "/index.html" : pathname);
    if (rel.includes("..")) return new Response("Not found", { status: 404 });
    const f = Bun.file(join(ROOT, "public", rel));
    return (await f.exists()) ? new Response(f, { headers: { "Cache-Control": "no-cache" } }) : new Response("Not found", { status: 404 });
  },
});
console.log(`Gallery at http://localhost:${server.port}`);
