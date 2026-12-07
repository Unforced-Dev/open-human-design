# Walkthrough: one chart, six lenses (T-597)

**What is being judged:** the lens bar and Lenses popover on the chart screen, the five new
lens views, and Connection's two new lenses. Look at calm and legibility (paper, ink, ochre
and slate; no rainbow), that each tap opens the shared detail panel, and that a phone gets the
same thing in one column.

## Run it

```bash
npm ci --ignore-scripts && npm run build && npx vite preview --port 4173
# open:
http://localhost:4173/?d=1990-06-15&t=14:30&tz=-6&n=Ada&place=Denver,+Colorado&lat=39.7392&lon=-104.9847&iana=America/Denver
```

Screenshots below are from that build (`PLAIN=1 node tests/multi-lens-e2e.mjs`), in
`walkthrough/multi-lens/plain/` (desktop and phone, light and dark). The test run with hostile
names is in `walkthrough/multi-lens/` (desktop, tablet, phone × light, dark).

## Steps

1. **Human Design, as before, with a lens bar under the name.**
   Show `plain/desktop-light-1-human-design.png`.
   *"Same chart as always. New: one quiet bar under the name, six lenses on the same person."*

2. **Woven.** `plain/desktop-light-2-woven.png`, then `plain/desktop-light-3-woven-detail.png`.
   *"Four cards say who Ada is in each system. Below, one row per planet: Tropical sign,
   Sidereal nakshatra, Human Design gate, Gene Key. Tap a row and the panel reads that planet
   across all of them."* Columns are the Self lenses; the chips edit that preference.

3. **Gene Keys, Tropical, Sidereal.** `plain/desktop-light-4-gene-keys.png`,
   `plain/desktop-light-5-tropical.png`, `plain/desktop-light-6-sidereal.png`.
   *"The Golden Path in three sequences. A natal wheel in ink, with houses and aspects. The
   Vedic view marks the dasha Ada is in now and how long it has left."*

4. **Astrocartography with a real city.** `plain/desktop-light-7-astrocartography.png`,
   phone: `plain/phone-light-7-astrocartography.png`.
   *"Four planets by default so the map stays readable. Search Lisbon: a marker drops and the
   report says which of Ada's lines run there. On a phone the map pans sideways."*

5. **Lenses popover.** `plain/desktop-light-8-preferences.png`.
   *"Pick the lens charts open on, Whole Sign or Placidus, and lenses per context. Saved on
   this device; the backend branch can sync it."*

6. **Connection in three lenses.** `plain/desktop-light-9-connection-synastry.png`,
   `plain/desktop-light-10-connection-gene-keys.png`.
   *"Same pair, three readings: the combined bodygraph, astrology synastry, and Gene Keys
   programming partners."*

No birth time: `desktop-light-11-astrocartography-no-time.png` (the map explains why it needs
the time instead of drawing wrong lines).
