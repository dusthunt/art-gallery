# The Collection

A walkable 3D museum of the public-domain art in `~/Documents/art/prints`
(downloaded from Wikimedia Commons; see that folder's `manifest.csv`).

Each artist has a floor (a large collection continues on the next), reached by
the elevator. A floor is an enfilade of rooms: paintings, then drawings, then
prints, hung chronologically at their real size where Wikidata records it.

## Running it

    swiftc -O tools/thumb.swift -o tools/thumb   # once
    bun build.ts                                 # after adding or downloading art
    bun server.ts                                # http://localhost:4300

`build.ts` is incremental: it only resizes new images and only asks Wikidata
about works it hasn't seen. If Wikidata is rate-limiting, works fall back to a
default size and the next build fills in the real one.

## The public site (GitHub Pages)

    bun build.ts && bun export.ts      # writes docs/, then commit and push

`docs/` is the same app with the layout baked in, and no images of its own:
every work loads straight from Wikimedia Commons at its standard thumbnail
widths (500 px across the room, 1920 px up close, 3840 px in the viewer), so the
site is well under 1 MB. GitHub Pages serves it from the `main` branch's
`/docs` folder.

All the works are in the public domain; the photographs of them come from
Wikimedia Commons, and each work's close-up view links to its Commons page.

## Files

- `build.ts`: reads the collection, makes wall and close-up copies of each image
  into `cache/img/{sm,md,lg}`, looks up size/medium/collection on Wikidata
  (`cache/wikidata.json`), and writes `cache/gallery.json`.
- `layout.ts`: the floor plans: rooms, walls, doorways, and where each work hangs.
- `server.ts`: serves `public/`, the layout and the images.
- `export.ts`: writes the static, Commons-linked copy in `docs/`.
- `public/app.js`: the Three.js gallery: walking, lighting, image streaming,
  the close-up viewer, the map and the elevator.
- `tools/thumb.swift`: downscales huge scans with ImageIO without decoding them at full size.

## Controls

Desktop: click to look around, WASD to walk (Shift to walk faster), click a work
to look closer, M for the map, F for the elevator.
Phone: left thumb walks, right thumb looks, tap a work to look closer.
