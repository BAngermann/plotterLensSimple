<p align="center"><img src="icons/logo.svg" width="160" alt="plotterLens logo: a lens filled with wave lines"></p>

# plotterLens, simple contour version

Point your phone at something, see it as live contour lines, and press the shutter to save an SVG for a pen plotter.

**Live page:** https://bangermann.github.io/plotterLensSimple/

This is a modified fork of [warderoid-ctrl/plotterLens](https://github.com/warderoid-ctrl/plotterLens). The original has many more styles and settings; see [what this fork changes](#what-this-fork-changes).

## Load a film

The paper works like film in an analog camera. Pick a pack, and every plot uses that paper until the last sheet is exposed. Then the camera asks for the next pack.

| Film | Sheets | Margins |
| --- | --- | --- |
| 10 cm square | 10 | Like an instant photo: 6 mm at the top and sides, 20 mm at the bottom |
| A4 | 3 | 10 mm all round |
| 10 cm color, A4 color | 10, 3 | Same as above |

**Color film** splits the picture into cyan, magenta, yellow and black, and each ink gets its own contours. Where lines cross, the inks mix, so translucent pens work best. It starts at 30 lines per color and 8 black on A4 (14 and 4 on the square). Swiping changes both together, and each color film remembers its own lines and contrast.

The number on the shutter is how many sheets are left. Only a saved plot uses one up, and a half-used pack stays loaded when you close the app.

## Use it

| Action | Does |
| --- | --- |
| Shutter | Saves the current view as an SVG and uses up one sheet |
| Swipe right / left | More / fewer lines |
| Swipe up / down | More / less contrast |
| Hold, then drag | Places a focal point that the contours ring around |
| Crossed circle | Removes the focal point |
| Arrows button | Switches between back and front camera |

The SVG has the size of the loaded film (A4 is portrait or landscape, following the phone) and four 0.3 mm pens, each on its own layer. On the normal films they are black, red, green and blue: the picture is split into areas of similar tone and each area gets a pen. On color film they are yellow, magenta, cyan and black, layered to mix (`mix-blend-mode: multiply`). The screen shows the whole picture, with empty bands where the phone has another shape.

## What this fork changes

The aim is a camera, not an editor: point, press, plot. The changes are on the `simple-contour-ui` branch; `main` is still the original.

**Added**

- **Film packs.** Paper size is chosen by loading a pack with a fixed number of sheets, instead of in a settings menu. The 10 cm square with instant-photo margins is new.
- **Color film.** Separate contours for cyan, magenta, yellow and black, mixed with multiply.

**Changed**

- **One style.** Contour is always on. The style carousel and settings menu are gone.
- **The shutter saves.** It renders a finer plot than the live view and saves the SVG straight away, while the camera keeps running. In the original it freezes the frame, and plots are saved to a gallery first.
- **Fixed pens.** Normal films always use the original's *Multi* coloring, with black, red, green and blue. Lines now change pen along smooth edges instead of in small steps, and very short pieces are merged into their neighbor.
- **Camera use.** The camera is released when the app is hidden or closed, and while no film is loaded.
- **System fonts.** The page no longer loads Google Fonts, so nothing comes from other sites. Pictures and plots stay on your device unless you share them.

**Removed**

- All other styles, including Waves, Spiral, Flow and Hatch
- The gallery, editing saved plots, and loading photos or videos
- Pinch zoom, the camera picture under the lines, and the source preview
- Settings for paper, margin, pen width, inks, background and line wobble; the focal point always attracts
- Copying the SVG, and saving one file per pen
- Demo mode and the original's custom domain

## Install as an app

- **Android (Chrome):** open the page, then menu → **Add to Home screen** → **Install**.
- **iPhone / iPad (Safari):** **Share** → **Add to Home Screen**. The shutter then opens the share sheet; pick **Save to Files**.

It works offline once it has been opened.

## Run locally

No build step. Browsers only allow the camera over HTTPS or on `localhost`:

```bash
python3 -m http.server 8000
```

## Credits

Based on [plotterLens](https://github.com/warderoid-ctrl/plotterLens) by warderoid-ctrl, which was inspired by [mitxela/plotterfun](https://github.com/mitxela/plotterfun) and built for [terraPen](https://terrapen.xyz).

## License

MIT. See [LICENSE](LICENSE).
