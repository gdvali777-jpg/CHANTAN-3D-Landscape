# Render spinner frames

The `?view=render` view is a frame-sequence spinner. It plays a list of stills, dragged left and right like a turntable, with an SVG backlight for each block and for each residential floor. The still shipped today (`hero`, the official C2 street render from 08_Exterior Renders) is a **stop-frame** only. `hero-night` (C2_Dusk, same camera) is in the data file; the site shows the day still only. It is not a 360° turn. Intermediate frames from the schematic Three.js model were not inserted: that model does not share the render camera, and putting it between the photographs would break the illusion.

The viewer reads `public/data/render-frames.json`.

```json
{
  "floorMin": 6,
  "floorMax": 36,
  "frames": [
    {
      "id": "f018",
      "src": "renders/spin/day/f018.webp",
      "small": "renders/spin/day/f018-960.webp",
      "thumb": "renders/spin/day/f018-thumb.webp",
      "w": 2560,
      "h": 1440,
      "stop": false,
      "placeholder": false,
      "focal": [0.5, 0.42],
      "label": { "ka": "…", "en": "…" },
      "blocks": { "I": [[x, y], "..."], "II": [], "III": [], "IV": [] }
    }
  ]
}
```

Optional per-frame fields:

- `mode: "night"` puts the frame in the night set (default is day).
- Every screen opens on `hero` (ExtCam_05, 1920×1080). The polygon is the residential shaft, from under the crown to the podium roof. The copper podium is outside it.
- `floorK` bends the floor slicing: positive when the camera looks up from the ground (upper floors thinner, default 0.32), negative for aerial shots (`-0.2`).

Trace the **facade only**, from the roof rim down to the podium. A polygon that includes the roof or the neighbours makes the floor bands land on the wrong pixels (this was the night-view bug fixed on 16.11.2026).

`blocks` polygons are in **source-image pixels**, the same coordinate system as `w` × `h`. The viewer slices each polygon into floors 6–36. A frame may omit a block that is not visible. `stop: true` marks a frame the arrows can rest on (a hero angle). `placeholder: true` shows a “placeholder” chip and should not be used for a final delivery.

## What the render studio delivers

One orbit, day, and optionally the same orbit at night.

- **36 frames minimum, 72 preferred**, one full 360° around the complex.
- **Fixed camera.** Same target (the centre of the four towers), same height, same distance, same lens for every frame. Do not dolly, crane, or change focal length between frames. A 50 mm-equivalent lens at roughly the height of floors 8–12 is the intended product view, so balcony lines stay readable.
- **Even steps.** Frame `i` is yaw `i * (360 / N)` degrees. Name files `f000`, `f001`, … in yaw order, clockwise when seen from above.
- **Resolution.** At least **2560 px** on the long side, sRGB, WebP (quality ~80) plus a 960 px wide version and a ~320 px thumb. No people, cars, or text baked into the facade.
- **Same framing every frame.** The podium and all four towers stay fully inside the frame, with a little sky above the roofs. Do not crop a tower at the frame edge except where the orbit naturally occludes it behind another tower.
- **Night** (optional) is the same cameras as day, so day frame `f018` and night frame `f018` share polygons.

## Masks, so polygons do not have to be traced by hand

For every frame, four full-frame renders in addition to the beauty pass. Same camera, no anti-aliasing, no motion blur, no depth of field.

| Pass | File | Content |
| --- | --- | --- |
| Beauty | `f018.webp` | The photograph the user sees |
| Block ID | `f018-block.png` | Flat colour, one colour per block: I `#ff0000`, II `#00ff00`, III `#0000ff`, IV `#ffff00`. Everything else black. |
| Floor ID | `f018-floor.png` | Greyscale, pixel value = floor number (6–36). Podium, sky, and ground are 0. |
| Coverage | `f018-cover.png` | White where a residential facade is visible, black elsewhere. |

A script can then trace the block-ID regions into `blocks` polygons and, where a floor band is needed explicitly, clip the floor-ID pass. Until those passes exist, the viewer keeps slicing the hand-traced block polygon.

## Mapping used for the stop-frame we have

This is a hand trace, not a mask pass.

**hero** (ExtCam_05_R2, source 5000×2812, web 1920×1080, distant elevated view). One residential shaft, block GD. The polygon is the window wall, under the crown and above the copper podium. `floorK` is 0 because the floors read evenly. Replace the trace when a real ID pass exists. Do not hand-edit prices, statuses, or apartment counts in this pipeline; the viewer reads those from `apartments.json`.


## Chantan: perspective edges

C2 is a low street view of the corner, so floor lines slope on both faces. A frame may carry `edges[block]`: the facade's vertical edges from left to right, each as `[[top x, top y], [bottom x, bottom y]]` in source pixels (left edge, near corner, right edge). The viewer then cuts each floor between the same fractions along every edge instead of slicing horizontally. `floorK` still thins the upper floors. The top of each edge is the roof line; the bottom is the top of the commercial ground floor.

## Chantan (C2)

Block A (the tower) has three edges: left face, near corner, right face. Block B (the red wing, left of the tower) shows one face, so it has two edges. Block B ends at floor 8 (`blockFloorMax.B` in `render-frames.json`); block A runs to floor 18.
