# Landing frames

> Retired workflow for an earlier home page. The current media and its sources are in [art direction](art-direction.md).

The home page has seven replaceable frames.

- F1 and F2 have no media yet. Until their files exist, each shows a striped placeholder labelled with its code, its size and its file name.
- F3 to F7 show real product media until replaced: the recorded testnet freeze and four phone screenshots.

## How to replace a frame

1. Save the file in `web/frames/` under the frame's name, for example `web/frames/hero.png`.
2. Run `node drill/build-site.mjs`, then restart the local preview or server.

The page then shows your file, with no HTML edits.

- **Stills:** `.webp`, `.png` or `.jpg`. Every frame needs a still. Visitors without video, or with reduced motion, see only the still.
- **Films** (F1 and F3 only): `.webm` or `.mp4`, muted and looping, under about 8 MB. A phone film needs a desktop film too, and both must use the same format.
- **Phone versions** (F1 and F3 only): add `-phone` to the name, for example `hero-phone.png`. Without one, phones show the desktop file cropped to fit.
- **One file per slot.** If both `hero.png` and `hero.webp` exist, the build stops and names both files.
- Until F3 has its own files, it shows the recorded testnet freeze. F3 needs a still and a film together, and they replace the recording completely.
- Until F4 to F7 have files, they show `laptop.webp`, `rejected.webp`, `firewall.webp` and `successor.webp`.

## Rules for every frame

These follow the hackathon's judging-integrity rule.

- **Show only what exists.** Product frames must show screens Afterlight really has, with numbers it really computes.
  - Record or screenshot the live pages first (`node drill/build-site.mjs && node drill/preview.mjs`, then open http://127.0.0.1:4191).
  - Give GPT that capture and ask it to restyle, crop or compose it. Never ask it to invent a screen or a figure.
- **Never claim a fix was submitted on chain.** No generated fix has been sent to testnet yet.
- **No private data:** no real secret keys, seed phrases or personal accounts. Use the example treasury or testnet accounts only.
- **No third-party logos or brand marks.** That includes wallets, exchanges and Apple.
- **No text baked into backgrounds.** The page supplies all headings and captions.
- **Match the page palette:** deep pine green `#0f3d31`, emerald `#1f6d55`, mint `#7fbf9f`, warm white `#f8f8f7` and ink `#101010`.

## F1 · Signer review film (`hero`)

**Where:** the hero, inside the Mac window titled "Signer review". This is the first thing a visitor watches.

**Files:**
- `hero.png` (or `.webp`/`.jpg`): 1656 × 984. Required.
- `hero.webm` or `hero.mp4`: same size, 20 to 40 s, seamless loop.
- `hero-phone.png` and `hero-phone.webm`/`.mp4`: 588 × 1044, optional.

**Story** (one beat each, about 4 s per beat):
1. The three-key treasury in `/review`: every key available, payments and signer changes both possible.
2. The Finance lead's laptop goes missing. Payments still work; replacing a key falls short.
3. Two keys sit on one laptop. It is stolen, and the thief side gains a payment.
4. The attack path appears, with the shared laptop as the single point of failure.
5. The smallest fix in `/review#practice-000`, and its unsigned transaction preview.
6. A risky signer change pasted into `/review#firewall` turns red: Blocked.

**Still:** the strongest beat, usually beat 4 or 5, with no cursor mid-motion.

**GPT prompt** (attach the screenshot of each beat):
> Polish this product screenshot for a SaaS landing page hero at exactly 1656 × 984. Keep every word, number and control exactly as captured, with the same layout. Sharpen it, even the spacing, and use a soft natural light-mode finish. No browser chrome, no added text, no logos, no people.

## F2 · Desktop backdrop (`backdrop`)

**Where:** the desktop behind the hero's Mac window. The window covers the centre; only the edges and the strip around the dock show.

**File:** `backdrop.png` (or `.webp`/`.jpg`) at 2560 × 1600 (16:10).

**GPT prompt:**
> Abstract 16:10 desktop wallpaper, 2560 × 1600. Calm, premium, light-filled. Layered translucent glass planes and soft folded light in deep pine green (#0f3d31), emerald (#1f6d55) and pale mint (#7fbf9f), with a faint warm highlight from the upper left. Keep the most interest along the left, right and bottom edges, because the centre is covered by a window. Fine grain, photographic depth. No text, letters, symbols, logos, devices, windows, people or animals.

## F3 · Freeze console film (`drill`)

**Where:** in "Proof, not promises.", inside the Mac window titled "Freeze console".

**Files:** `drill.png` and `drill.webm`/`.mp4` at 1656 × 984, both required (20 to 40 s loop), and optional `-phone` versions at 588 × 1044.

**Story**, recorded from `/drill`:
1. The timeline, with three accounts holding 1,000 LFUND each.
2. Preparation: two accounts install a freeze.
3. Transfers: the thief drains the ordinary account and removes one freeze.
4. The freeze lands on the protected account, and 1,000 LFUND is held.
5. The event inspector shows the stolen key's payment rejected.

**Still:** beat 4, the "1,000 LFUND held" card.

**GPT prompt:** use the F1 prompt with the console screenshots.

## F4 to F7 · Situation cards

**Where:** the four cards under "Pick a situation to rehearse". Each card shows a portrait phone screen that rises on hover. The card's colour, title and line come from the page. The frame is only the screen inside it.

**File for each:** a still at 588 × 1044.

**Now:** real screenshots of the product, captured at 392 px wide at 1.5× scale.

**The new idea:** each card shows the moment the product earns trust, so a visitor understands the situation without reading the card text.

### F4 · A missing laptop (`case-laptop`)

- **Card text:** "See what the backup key can still approve."
- **Capture:** `/review#laptop`.
- **Must show:**
  - two keys marked Lost together, because they share one laptop;
  - the backup key still Available;
  - the verdict that payments fall short;
  - the attack path that names the shared laptop as the single point of failure.
- **Now:** the lost-laptop review, without the attack path in view.

### F5 · A stolen key (`case-theft`)

- **Card text:** "Watch its next payment fail after the freeze."
- **Capture:** `/drill#rejected`.
- **Must show:**
  - the stolen key's payment, rejected;
  - the reason: the account is frozen;
  - the testnet receipt of the freeze that stopped it.
- **Now:** the rejection in the event inspector.

### F6 · An unsafe signer change (`case-firewall`)

- **Card text:** "Block it before anyone signs."
- **Capture:** `/review#firewall`, after setting the Signers threshold to 4 and choosing Check change.
- **Must show:**
  - the red "Block · do not sign this change" verdict;
  - its reason;
  - the before-and-after line, "Change signers threshold 3 → 4".

  A stronger version also shows the safe fix offered beside it, from `/review#practice-000`.
- **Now:** exactly the blocked change above.

### F7 · A frozen account (`case-proof`)

- **Card text:** "Check the evidence for the next signer."
- **Capture:** `/drill#proof`.
- **Must show:**
  - the successor account under the new signer's control;
  - the ML-DSA recovery check;
  - the testnet transaction hashes, each one checkable on Stellar testnet.

  The labels `[DRILL KEY]` and `[COMMITTEE]` must stay visible where the page shows them.
- **Now:** the successor-control evidence.

**GPT prompt** (attach the capture):
> Present this mobile app screenshot as a clean portrait frame at exactly 588 × 1044. Keep every word, number, label and control exactly as captured. Crisp light-mode finish, consistent margins, no device bezel, no added text, no logos.

## Checking a frame

- After the rebuild, `node --test drill/*.test.mjs` confirms that every frame on the page is published and that each film is a valid file.
- `node scripts/browser-test.mjs` plays the F3 film on desktop and phone widths.
- Open the page at 1440 px and 390 px. Check that nothing important is cropped by the Mac window or the card.
