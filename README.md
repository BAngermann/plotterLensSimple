<p align="center"><img src="icons/logo.svg" width="160" alt="plotterLens logo: a lens filled with wave lines"></p>

# plotterLens, film camera version

Point your phone at something, see it as live line art, and press the shutter to save an SVG for a pen plotter.

**Live page:** https://bangermann.github.io/plotterLensSimple/

This is a modified fork of [warderoid-ctrl/plotterLens](https://github.com/warderoid-ctrl/plotterLens). The original has more styles and many more settings; see [what this fork changes](#what-this-fork-changes).

## Load a film

The paper works like film in an analog camera. Pick a pack, and every plot uses its paper, style and inks until the last sheet is exposed. Then the camera asks for the next pack.

| Paper | Sheets | Margins |
| --- | --- | --- |
| 10 cm square | 10 | Like an instant photo: 6 mm at the top and sides, 20 mm at the bottom |
| A4 | 3 | 10 mm all round |
| A4, three panels | 3 | 10 mm all round, 6 mm between the panels |

There are 33 films. Each style comes only on the paper it suits:

| Style | Paper | CMYK | Black, red, green, blue | Black and grey | Black and red | Black |
| --- | --- | --- | --- | --- | --- | --- |
| Contour | 10 cm | yes | yes | yes | |
| Contour | A4 | yes | yes | | |
| Contour | A4, three panels | yes | | | |
| Blobs | 10 cm | yes | | yes | |
| Duotone | 10 cm | | | | yes |
| Duotone | A4 | | | | yes |
| Spiral | 10 cm | yes | | | |
| Technical | 10 cm | yes | | | |
| Engrave | A4 | yes | yes | yes | |
| Etch | A4 | yes | yes | yes | |
| Triangles | A4 | yes | yes | yes | |
| Ridges | A4 | yes | | | |
| Growth | A4 | yes | | | |
| Letters | A4 | yes | | | yes |
| Bars | 10 cm and A4 | yes | | | | yes |
| Shapes | 10 cm and A4 | yes | | | yes |

- **CMYK** splits the picture into cyan, magenta, yellow and black, and draws the style once per ink. Where lines cross, the inks mix, so translucent pens work best.
- **Black, red, green, blue** splits the picture into areas of similar tone, and each area gets a pen.
- **Black and grey** uses two pens. Most styles give each kind of line its own pen; contours are black in the dark areas and grey in the light ones.
- **Black and red** draws the shadows in black and the lighter tones in red.

Every film remembers its own density and contrast. To drop a film, delete its line in the `FILMS` list in `index.html`.

The number on the shutter is how many sheets are left. Only a saved plot uses one up, and a half-used pack stays loaded when you close the app.

## Bars

The picture is cut into upright stripes, 3 mm to 3 cm wide. Down the middle of each runs one line that gets wider where the picture is darker. Swipe sideways for more or fewer stripes.

- The tone of a stripe is an average that reaches half way into its neighbours, so fine patterns in the picture don't flicker.
- A wide line is filled with parallel strokes 0.27 mm apart, for a 0.3 mm pen. The outer strokes follow its edges, and the others only end inside, so no line ends show at the edges.
- In CMYK every ink has its own place, a quarter of a stripe further on.

Dark pictures take a lot of ink: about 100 m of lines on A4 in black, and 250 m in CMYK.

## Letters and shapes

These films rebuild the picture from solid, outlined shapes laid on top of each other, each filled with lines in up to four inks.

- **Letters** asks which letters to use when you load the film. Each one is picked at random from your text; leave it empty for A to Z. The typeface is Noto Serif Black.
- **Shapes** draws each photo with triangles, rectangles, ovals or a mix of them, and picks again at random after every exposure.

Swipe sideways for more or fewer shapes (20 to 400), up or down for contrast. The closest lines are always 0.6 mm apart, and there is no focal point. The shutter freezes the picture, searches for better shapes than the live view has time for, and saves. The saved drawing therefore differs in detail from the live one.

## Three panels on a page

This film puts one photo on an upright A4 page three times. Every panel is a window onto the whole photo, so the lower ones can also show something outside the top one. The small camera picture above the page shows the whole photo, with a frame for each panel; it is not plotted.

1. Frame the top panel: drag to move it, pinch to zoom, up to 5 times. Swipe over the empty panels to change density and contrast.
2. Press the shutter. The photo freezes; nothing is saved yet.
3. Drag and pinch any of the three panels. Density and contrast now change by swiping outside the panels.
4. Press **Save**, or the cross to go back to the camera without using up a sheet.

All panels are cut from the same moment, so moving subjects match. This film has no focal point. It asks the camera for its full 4:3 frame; the other films use a square.

## Use it

| Action | Does |
| --- | --- |
| Shutter | Saves the current view as an SVG and uses up one sheet |
| Swipe right / left | More / fewer lines (contour), letters or shapes, or closer / wider spacing (all other styles) |
| Swipe up / down | More / less contrast |
| Hold, then drag | Places a focal point that the lines gather around |
| Crossed circle | Removes the focal point |
| Arrows button | Switches between back and front camera |

The SVG has the size of the loaded film (A4 is portrait or landscape, following the phone), with one layer per 0.3 mm pen. CMYK layers are set to mix (`mix-blend-mode: multiply`). Every pack gets a random name when you load it, an adjective and a chemical element, and its plots are numbered: `fractured-carbon-01.svg`, `fractured-carbon-02.svg`. Names don't repeat.

The SVG also records how it was made: app version, name of the pack, film, density, contrast, the letters or kind of shape, the part of the photo in each panel, and the date and time of the photo. This sits in its `<metadata>` element and is never drawn. It holds no location: the app doesn't ask for one, and the time is written without a time zone. To leave all of it out, clear **Write film, settings and time into the SVG** below the film packs.

The screen shows the whole picture, with empty bands where the phone has another shape.

### Keep the photo

Tick **Keep the photo inside the SVG (never drawn)** below the film packs to store the original with the drawing, for example to try other styles on it later. It is off at first and applies to every film. The whole camera picture is stored, not only the part that was drawn, as a JPEG in the `<metadata>` element, where viewers and plotter software don't show it. `drawn` gives the part that was used, as x, y, width and height in shares of the photo. Files grow by roughly 1 MB.

Anyone who gets such a file can get the photo out of it. It holds no location or camera details. Some programs drop the metadata when they save the file again, so keep the original SVG.

To get the photo back as `photo.jpg`:

```bash
python3 -c "import re,sys,base64; open('photo.jpg','wb').write(base64.b64decode(re.search(r'<pl:photo[^>]*>([^<]*)', open(sys.argv[1]).read())[1]))" plot.svg
```

## What this fork changes

The aim is a camera, not an editor: point, press, plot. The changes are on the `simple-contour-ui` branch; `main` is still the original.

**Added**

- **Film packs.** Paper, style and inks are chosen together by loading a pack with a fixed number of sheets, instead of in a style carousel and a settings menu. The 10 cm square with instant-photo margins and the A4 page with three panels are new.
- **CMYK films.** The style is drawn separately for cyan, magenta, yellow and black, mixed with multiply. Styles built on a regular pattern turn or shift it for each ink, so the pens don't draw the same lines.
- **Black and grey, and black and red films.**
- **Bars films.**
- **Letters and Shapes films**, with a method from [primitive](https://github.com/fogleman/primitive).

**Changed**

- **A fixed choice of styles.** Ten of the original's styles, each with fixed options. Only density, contrast and the focal point can be changed.
- **The shutter saves.** It renders a finer plot than the live view and saves the SVG straight away, while the camera keeps running. In the original it freezes the frame, and plots are saved to a gallery first.
- **Fixed pens.** Black, red, green and blue films always use the original's *Multi* coloring. Lines now change pen along smooth edges instead of in small steps, and very short pieces are merged into their neighbor.
- **Camera use.** The camera is released when the app is hidden or closed, and while no film is loaded.
- **System fonts.** The page no longer loads Google Fonts, so nothing comes from other sites. Pictures and plots stay on your device unless you share them.

**Removed**

- All other styles, including Waves, Flow and Hatch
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

## Try every film

Add `?test` to the address ([live page](https://bangermann.github.io/plotterLensSimple/?test)) and every pack holds a single sheet, so the camera asks for the next film after each saved plot. The film and settings of this test mode are kept apart from your normal ones.

## Credits

Based on [plotterLens](https://github.com/warderoid-ctrl/plotterLens) by Edward Ward (warderoid-ctrl), which was inspired by [mitxela/plotterfun](https://github.com/mitxela/plotterfun) and built for [terraPen](https://terrapen.xyz). Its Contour and Growth styles were ported from [hauntedPoints](https://github.com/warderoid-ctrl/hauntedPoints), by the same author.

The Letters and Shapes films use the method of [primitive](https://github.com/fogleman/primitive) by Michael Fogleman ([MIT License](licenses/primitive-MIT.txt)). The letters are from [Noto Serif](https://github.com/notofonts/latin-greek-cyrillic) by the Noto Project Authors ([SIL Open Font License](fonts/NotoSerif-OFL.txt)).

The app shows these credits too: press the **i** button on the page where you load a film.

## License

MIT, copyright (c) 2026 Edward Ward. See [LICENSE](LICENSE).
