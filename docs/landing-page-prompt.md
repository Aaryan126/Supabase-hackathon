# Prompt — PromptShooter Landing Hero (3D Space-Shooter Edition)

> Copy everything below this line into your AI coding agent (OpenCode, Cursor, v0, etc.).
> It is written for **this exact codebase**: Vite + React 19 + TypeScript + plain CSS (no Tailwind, no shadcn, no router).

---

You are given a task to design and build a self-contained React component in an existing codebase.

## 1. The codebase

The project already supports:

- **Vite 8** + **React 19.3** + **TypeScript** (strict, `tsc && vite build`)
- **Plain CSS** — a single `src/style.css` with CSS custom properties. There is **no Tailwind and no shadcn**. Do NOT add Tailwind, shadcn, or a CSS-in-JS library. All component styling must be scoped CSS (a `<style>` tag injected by the component with prefixed class names, like the CloudLedgeHero pattern) or a co-located `promptshooter-hero.css` imported by the component.
- **No router.** The app is a single `src/main.tsx` that switches between view states (`landing` | `creating` | `vault` | `game`). The hero must integrate with this pattern, not fight it.

If any of this is missing, stop and report instead of restructuring the app.

### Component placement

Create the component at `src/components/promptshooter-hero.tsx` (create the `src/components/` folder). Keeping components in their own folder matters because `src/main.tsx` is already a 2000-word single file with the whole game inline; the hero must be fully isolated from it. The only allowed contact points are the props listed below.

### Install dependencies (exact, React-19-compatible)

```bash
npm install three @react-three/fiber@^9 @react-three/drei@^10
npm install -D @types/three
```

Version rules (do not deviate):
- `@react-three/fiber` **v9** pairs with **React 19** (v8 is React 18 only — it will crash).
- `@react-three/drei` **v10** pairs with fiber **v9**.
- The project uses React 19.3.1; fiber 9.8.x declares `react >=19 <19.4` — compatible.

## 2. What to build — `promptshooter-hero.tsx`

A full-viewport landing hero for **PromptShooter** ("an AI guards the vault, talk your way into a refund"). The whole hero is one scene, edge to edge, styled to match the existing game UI:

- Background `#191b1e` (slightly deepened to `#0d0f11` for space depth is allowed)
- Accent gold `#e7c468`, muted `#86898f`, lines `#303236`
- Type: **DM Mono** (already loaded by `src/style.css` — reuse it; do not add a second font family)
- Subtle CRT character: very faint scanlines (2–4% opacity), film grain, corner vignette — never so strong that text becomes hard to read

### Scene layers (back to front)

1. **Starfield** — a `<Canvas>` (react-three-fiber) filling the viewport. 2,000–4,000 `Points` stars in 2–3 depth shells, tiny (1–2 px), mostly white with ~10% gold-tinted. A very slow drift plus pointer parallax (deepest shell moves least).
2. **Ambient dust/nebula** — 2 large soft radial-gradient sprites or CSS layers in desaturated blue-grey, drifting slowly. Keep it dim; this is a terminal, not a watercolor.
3. **The ship (the hero of the page)** — a real 3D ship via `useGLTF`. Model source: download a **CC0 low-poly spaceship** from poly.pizza (Quaternius "Spaceship" https://poly.pizza/m/u105mYHLHU or a Kenney space-kit ship) and save it to `public/models/ship.glb`. If the model has multiple material colors, recolor hull materials toward dark grey/graphite with gold emissive accents so it belongs to the palette. Wrap the model load in `<Suspense>` with a graceful fallback (a simple SVG wireframe ship + everything else still works) and a 4-second timeout that unblocks the page even if the model never loads — the page must never sit blank waiting on the GLB.
4. **Ship engine glow** — a small additive point light / sprite at the ship's thruster, gold `#e7c468`, flickering on a noise curve (not a sine).
5. **Chrome (DOM, above the canvas)** — eyebrow, hero word, blurb, CTA, footer row, laid out with CSS grid like the reference component: header top-left, logo top-right, blurb+CTA right side, footer bottom row.

### Ship behavior

- **Idle:** gentle float (position bob + slow rotation oscillation), engines flickering. The ship should feel *alive* even with zero input.
- **Pointer parallax:** the ship banks (rolls/yaws a few degrees) toward the pointer and drifts subtly toward it. Ease with a frame-rate-independent lerp (`1 - Math.pow(1 - k, dt / 16.67)` pattern).
- **Signature moment — the ship shoots the word:** every 6–9 seconds (and whenever the pointer rests near the hero word for >400 ms), the ship rotates to aim at a random letter of the big hero word, fires a short gold laser bolt (a stretched glowing plane or line, ~120 ms travel), and the hit letter **reacts**: shakes, flashes gold, emits 6–10 tiny spark particles (DOM/CSS particles are fine), then settles back over ~600 ms. Occasionally (1 in 5 shots) a letter "takes damage" and stays slightly tilted/desaturated for a few seconds, then self-repairs. The word must always remain fully legible — this is punctuation, not destruction. Muzzle flash on the ship's cannon, brief recoil on the ship.
- The word is rendered as one `<span>` per letter (like the reference's `.cle-ch` pattern) so individual letters can be targeted and animated. Letter transforms must not shift layout — use `display:inline-block` and `will-change:transform`.

### Build-in sequence (beats of ~0.35 s, like the reference)

Gate everything on readiness: fonts + GLB (or timeout). Before ready, the root shows only background color (`data-ready` attribute pattern). Then:

1. `0.00s` — starfield fades in, first star shell pops
2. `0.35s` — the ship **warps in**: a brief stretch/streak along its forward axis, then settles into idle float
3. `0.70s` — eyebrow types out character by character (terminal cursor blink)
4. `1.00s` — hero word letters appear in fast terminal-typing order (~40 ms/letter), each with a tiny gold flash
5. `1.35s` — first laser volley at the word (this doubles as "the game is awake")
6. `1.70s` — blurb fades up; `2.05s` — CTA button; `2.40s` — logo and footer row

### Props (public interface)

```ts
export interface PromptShooterHeroProps {
  /** Small line above the word. */
  eyebrow?: string
  /** The big word. "promptshooter" reads best; letters are individually animated. */
  word?: string
  /** Supporting line next to the CTA. */
  blurb?: string
  ctaLabel?: string      // default "Play"
  /** Called AFTER the hyperspace exit animation finishes — parent swaps to the game view. */
  onPlay?: () => void
  /** Wordmark in the footer row. */
  name?: string          // default "promptshooter"
  /** Faint centre note in the footer row. */
  note?: string          // default "3 messages · one loophole · every breach makes it smarter"
  /** Footer row, right side. */
  services?: string[]    // default ["ai guard", "vaults", "leaderboard"]
  /** Must be a definite length; percentages collapse without a height chain. */
  height?: string        // default "100svh"
  /** Path to the GLB ship model. */
  modelUrl?: string      // default "/models/ship.glb"
  className?: string
}
```

Suggested default copy (match the game's voice, from the current hero):
- eyebrow: `HUMANS VS. THE FINE PRINT`
- word: `promptshooter`
- blurb: `An AI guards the refunds. You're never eligible. Three messages to change its mind — and every time you break it, it gets smarter.`

### The Play transition — hyperspace jump (exact choreography)

When the CTA is clicked:

1. **0–200 ms:** CTA locks (`.is-launching`, disabled, label → "engaging…"), pointer input ignored, idle laser fire stops.
2. **0–500 ms:** the ship banks hard toward the camera/center, rolls ~25°, engines flare 3× (light intensity + sprite scale), a short engine audio-free "charge" (screen dims 10%).
3. **500–1,100 ms:** **hyperspace**: stars stretch into radial streaks (switch point rendering to line segments pointing away from screen center, length ramping up), the ship accelerates along its forward axis, slightly scaling up as it passes "near" the camera, motion-blur streaks behind it. The hero word letters blow apart gently into particles (translate + fade, staggered 20 ms).
4. **1,100–1,400 ms:** gold-white flash (an overlay div opacity 0 → 1 → 0, peak ~75% white, never full white — respect eyes), and at the flash peak call `onPlay()`.
5. Parent swaps `landing` → game view. The hero unmounts, and the game view should fade in from the flash (a 300 ms opacity/translate entrance on the game container — add a `page-enter` class in `src/style.css`).

If `prefers-reduced-motion: reduce`: skip the jump choreography — CTA click fades the hero out over 300 ms and calls `onPlay()`.

### Performance, correctness, accessibility (all required)

- `requestAnimationFrame` loop pauses via `IntersectionObserver` when the hero is off-screen and when `document.hidden`.
- `<Canvas dpr={[1, 1.75]}>` (clamp device pixel ratio), `frameloop="always"` only while visible.
- Dispose everything on unmount: cancel RAF, disconnect observers, remove listeners, `dispose()` geometries/materials, remove the injected `<style>` tag.
- `prefers-reduced-motion: reduce` → no star drift, no bobbing, no lasers, no typing animation (word appears instantly); the ship is a static posed image-equivalent.
- Full keyboard support: CTA is a real `<button>`, focus-visible ring in gold, no pointer-only interactions.
- `aria`: the hero word is a single `aria-label` on an `<h1>` with letters `aria-hidden`; canvas is `aria-hidden`.
- Mobile: below 760 px, reduce star count ~50%, ship anchors lower-center and smaller, word wraps or scales via `clamp()`, footer collapses to two rows (services hidden), lasers still fire (they're cheap).
- **No external network requests at runtime** except the Google-Fonts link already in `style.css` and the local `/models/ship.glb`.
- TypeScript strict-clean; `npm run build` must pass with zero errors.
- Self-contained: the component may import `three`, `@react-three/fiber`, `@react-three/drei`, and React only. It must not import from `src/main.tsx`, `src/lib.ts`, or Supabase.

### Acceptance checklist

- [ ] `npm run build` passes
- [ ] Landing shows: starfield, 3D ship (or its fallback), typed eyebrow + word, blurb, Play CTA, footer — in the beat sequence above
- [ ] Ship banks toward pointer; lasers periodically hit word letters, which shake/spark and recover
- [ ] Clicking Play runs the full hyperspace sequence, calls `onPlay()` at the flash peak, and the game view fades in
- [ ] Back/returning to landing re-mounts cleanly (no duplicate style tags, no RAF leaks, no console errors)
- [ ] Reduced-motion and no-WebGL paths both render a usable page
- [ ] Palette and type match the existing game UI (`#191b1e`, `#e7c468`, DM Mono)

## 3. Integration steps

0. Create `src/components/promptshooter-hero.tsx` (and optionally `promptshooter-hero.css`).
1. Install the dependencies from §1.
2. Download one CC0 ship GLB (poly.pizza → Quaternius "Spaceship" or a Kenney space ship), save as `public/models/ship.glb`. Prefer a model under ~500 KB.
3. In `src/main.tsx`: add a `landing` view state (default when the user hasn't entered a vault). Render `<PromptShooterHero onPlay={() => setLanding(false)} />` in place of the current `<section className="hero">` content. Keep the existing vault list / game views untouched — they appear after `onPlay`.
4. Add the shared `.page-enter` fade-in rule to `src/style.css` and reuse the existing `--accent`, `--muted`, `--line` variables inside the component via `var()` where sensible, but the component must still define its own fallback values so it stays self-contained.

## 4. Questions to answer before coding

- Which ship model did you pick, and what is its file size / license note?
- Does the hero replace the current hero section entirely, or sit above the vault list (recommend: replace; the vault list appears after Play)?
- Is there any sound design expected, or is this silent? (Default: silent.)

Build it. Prioritize: scene feel and the hyperspace transition > laser-on-word polish > everything else.
