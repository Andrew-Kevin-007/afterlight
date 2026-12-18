# Afterlight product media

The navigation, application frame, type scale, and section spacing take cues from the [Notion product page](https://www.notion.com/) and [Help Center](https://www.notion.com/help). All screenshots and clips show Afterlight. No assets from those pages ship in the static build.

## Walkthroughs

The hero shows a three-key example. The second recording follows the freeze and the attempted payment in the bundled report. Neither recording makes a live network request. The Mac-style title bar and dock belong to the marketing page. The working application has its own responsive sidebar.

To refresh the recordings with a local Chromium browser, run from the repository root.

```sh
node drill/build-site.mjs
node scripts/record-tour.mjs
node drill/build-site.mjs
node scripts/browser-test.mjs
```

Set `AFTERLIGHT_BROWSER` to the executable path if the browser is outside the usual locations. The recorder opens a temporary profile, blocks HTTPS traffic and steps the browser animation clock during real clicks and scrolling. It eases the camera from the selected key to its result, draws pointer feedback, encodes 60 fps VP9 in WebM and saves WebP posters for both screen sizes. The clips have no audio. They autoplay muted and inline on entry and pause offscreen. A manual pause survives scrolling. If the browser blocks autoplay, the control offers manual playback. Reduced motion and data saver start on a still frame with optional playback.

## Wallpaper

The built-in OpenAI image generation tool produced one original 1586 × 992 desktop wallpaper, encoded as `web/wallpaper.webp`. The following prompt generated it.

> Create a custom high-quality desktop wallpaper for a product screenshot. 16:10 landscape image. Fine-art abstract analog color photograph of soft luminous verdant emerald tide pools with diffuse milky turquoise and white reflections. Deep pine-green at the edges, bright jade streaks, flecks of forest green, motion-blurred shafts of pale sunlight on water, small splash of cinnabar orange at lower left, and a striking vermilion coral-orange blurred brush of light coming in from the upper center edge. A quiet, atmospheric abstract photograph as if the camera moved on a diagonal during the exposure. Subtle grain. Refined photographic texture. Rich painterly colors and high visual interest along the right and left vertical edges since the central portion will be obscured by a window on a screen. Fill the full rectangle edge-to-edge. Wallpaper scene only. No computer or window or dock, no icons, no UI, no text, no letters, no symbols, no logos, no creatures, no people, no borders.

## Typography and icons

The first choices are Die Grotesk and Die Grotesk VF, followed by a self-hosted copy of [Inter Variable](https://rsms.me/inter/) under the [SIL Open Font License](../web/inter-OFL.txt). The default build includes only Inter and needs no external font service. The hero uses optical size 30 on desktop and 18 on phones.

To serve [Die Grotesk](https://klim.co.nz/fonts/die-grotesk/) to every visitor, supply a web-licensed Roman variable WOFF2 at `web/die-grotesk.woff2` outside Git. Set `AFTERLIGHT_DIE_GROTESK=1` for the build and preview in a clean checkout. Keep the font out of public repositories and check licensing for the deployment domain before publishing.

The Afterlight mark, dock artwork and interface icons are SVG files. Stellar, Rust, and Node.js marks identify project dependencies. They imply no sponsorship.
