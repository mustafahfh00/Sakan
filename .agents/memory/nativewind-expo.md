---
name: NativeWind in Expo Go
description: NativeWind and pnpm/Expo runtime setup for the mobile app.
---

Under this workspace's pnpm and Expo configuration, typechecking alone did not prove NativeWind worked at runtime: Metro needed the CSS interop package explicitly, and the fixed light app scheme crashed with Tailwind's default media-based dark mode. Keep the CSS interop dependency explicit and use class-based dark mode unless both settings are intentionally reworked.

**Why:** Metro bundled after the runtime package was added, but the app still crashed on load until the color-scheme strategy changed.

**How to apply:** When changing the Expo color scheme or NativeWind setup, launch Expo Go and verify the web preview rather than relying only on TypeScript.
