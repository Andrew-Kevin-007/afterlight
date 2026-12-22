# Afterlight product media

The homepage uses the supplied [Notion homepage](https://www.notion.com/) references for the centered mark, two-line headline, pill actions, desktop frame and product comparisons. Afterlight uses its own mark, original pond artwork and recordings of the local console. No Notion video or font files are bundled.

The default typeface is the bundled Inter under its [OFL](../web/inter-OFL.txt). The optional Die Grotesk build uses a licensed local file supplied by the operator. A production build must have distribution rights to any additional fonts.

## Capture

Build the static site before recording. The existing browser helper opens an isolated Chromium profile with external HTTPS blocked. It captures the **completed** key handover and recovery records displayed in the console. Recording does not create new accounts or submit payments.

```sh
node drill/build-site.mjs
node scripts/record-tour.mjs --console
node drill/build-site.mjs
node scripts/browser-test.mjs
node drill/release-check.mjs
```

The desktop and phone clips are silent 30 fps VP9 files. Update their WebP posters together. If the timing changes, recheck the overlay cue points in web/landing.js. The play control also controls logo motion. Reduced motion and data saver preferences start with a still. Live actions always open a separate testnet run.

## Comparison sources

Use the icons solely to identify the respective products. The comparison describes selected workflows. It implies no sponsorship, integration or exhaustive review.

- [Varial](https://varialwallet.com/) supplies its [app icon](https://varialwallet.com/images/apple-touch-icon.png). See [signing with Varial](https://developers.stellar.org/docs/build/guides/freighter/sign-soroban-xdrs).
- [Stellar Lab](https://lab.stellar.org/) supplies its [product icon](https://lab.stellar.org/icon1.png).
- [LOBSTR Vault](https://vault.lobstr.co/) supplies its [favicon](https://vault.lobstr.co/assets/favicon.ico) and documents multisignature approvals.
