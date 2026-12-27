<p align="center"><img src="icons/logo.svg" width="160" alt="plotterLens logo: a lens filled with wave lines"></p>

# plotterLens, simple contour version

Point your phone at something, see it as live contour lines, and press the shutter to save an SVG for a pen plotter.

A cut-down version of [warderoid-ctrl/plotterLens](https://github.com/warderoid-ctrl/plotterLens), which has many more styles and settings.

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

## Install as an app

- **Android (Chrome):** open the page, then menu → **Add to Home screen** → **Install**.
- **iPhone / iPad (Safari):** **Share** → **Add to Home Screen**. The shutter then opens the share sheet; pick **Save to Files**.

It works offline once it has been opened.

## Run locally

No build step. Browsers only allow the camera over HTTPS or on `localhost`:

```bash
python3 -m http.server 8000
```

## License

MIT. See [LICENSE](LICENSE).
