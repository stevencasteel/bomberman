# Batch 2 Textures (Nano Banana / Antigravity)

Generated with Antigravity's Nano Banana image generator from the block-out swatches in `art/kettle/batch-2/blockouts/`.

All three are native `1024×1024` PNGs (`1:1` square), flat, straight-on, and shadowless.

## S1 — Beaten copper (`S1.png`)

- **Size:** `1024×1024` PNG
- **Reference attached:** `art/kettle/batch-2/blockouts/S1.jpg`
- **2×2 tile check:** Clean seamless wrap horizontally and vertically (mean edge abs diff: `2.55` L/R, `4.58` T/B on 0–255 scale). Hammer marks and tarnish patches cross all four edges without a visible join, vignette, or directional sheen.
- **Prompt used:**
```text
Old hand-beaten copper, cleaned often and never perfectly. Broad, soft, shallow hammer marks that melt into each other, not cracks or tiles. Warm pink-brown copper, slightly darker in the dips, a few fine polishing scratches, small faint patches of green-grey tarnish and one or two water spots. A flat, seamless, tileable material texture photographed straight down. It must repeat with no visible seam on any edge. Perfectly even, shadowless light: no highlights, reflections, glare, vignette, gradient or perspective, because a 3D engine will add the light. Follow the attached swatch for colour and for the size of the marks. No objects, borders, text or logo.
```

## S2 — Coffee pot aluminium (`S2.png`)

- **Size:** `1024×1024` PNG
- **Reference attached:** `art/kettle/batch-2/blockouts/S2.jpg`
- **2×2 tile check:** Clean seamless wrap on all stains and overall tone (mean edge abs diff: `4.38` L/R, `3.81` T/B on 0–255 scale). Vertical join is completely invisible; horizontal join has a very faint hairline shift in the finest vertical grain lines if inspected closely at 100%, invisible at normal scale.
- **Prompt used:**
```text
The outside of a well-used cast aluminium coffee pot. Pale matt grey metal with a very fine vertical grain, tiny pits, light scuffs, and a few faint brown stains where coffee has dribbled and dried. Mostly clean: the stains cover less than a tenth of it. A flat, seamless, tileable material texture photographed straight down. It must repeat with no visible seam on any edge. Perfectly even, shadowless light: no highlights, reflections, glare, vignette, gradient or perspective, because a 3D engine will add the light. Follow the attached swatch for colour and for the size of the marks. No objects, borders, text or logo.
```

## D1 — Scorch marks (`D1.png`)

- **Size:** `1024×1024` PNG
- **Reference attached:** `art/kettle/batch-2/blockouts/D1.jpg`
- **Layout check:** 3×3 grid matching `blockouts/D1.jpg` (6 distinct round marks in the top two rows, 3 distinct elongated marks in the bottom row), pure flat white background (`RGB(255,255,255)` in corners) with clear whitespace around every mark for alpha extraction.
- **Prompt used:**
```text
Scorch marks left on enamel by small explosions. Sooty black centres that fade through brown to a pale toasted yellow edge, with soft smoky feathering and a few fine sprayed specks. The top six are round, the bottom three are long and thin. All nine are different. Nine separate marks in a three by three grid, each centred in its own square with clear white space around it, exactly as laid out in the attached picture. Pure flat white background with no paper texture, because the white will be removed. Photographed straight down in even light, no shadows, no objects, no text.
```
