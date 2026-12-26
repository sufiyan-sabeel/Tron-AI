# TRON AI branding

**Product:** TRON AI · **Tagline:** Intelligence, Unified. · **Creator:** Umaiz Sufiyan

The official mark is the supplied glass-emblem artwork: a translucent frosted emblem with smoked layers and a
champagne reflection on a rounded AMOLED-black tile. All UI uses this artwork — nothing is redrawn, stretched or
replaced with generic AI imagery.

## Asset set (`web/public/`)

| File | Use |
|---|---|
| `brand/tron-ai-icon-1024.png` | master app icon, rounded tile with transparent corners |
| `brand/tron-ai-logo-512.png`, `-256`, `-128`, `-64`, `-32` | sidebar, login, about, PWA manifest, in-app marks |
| `brand/tron-ai-logo-transparent-512.png` | rounded tile with transparent corners (overlays, hero use) |
| `brand/tron-ai-emblem-transparent-512/256/128/64.png` | emblem only, background removed, for dark surfaces and empty states |
| `brand/tron-ai-emblem-256.png` | emblem inside the tile |
| `brand/apple-touch-icon.png` | iOS home screen (180×180) |
| `brand/favicon-32.png`, `favicon-16.png`, `favicon-48.png`, `favicon.ico` | browser favicon |
| `manifest.webmanifest` | installable PWA metadata |

## How the assets were produced

From the single 2048×2048 source image, with no distortion:

1. The rounded tile was located by scanning the centre row/column of the image (this ignores the small sparkle
   watermark in the bottom-right corner of the source), then cropped square with an 8 px margin and resampled with
   Lanczos to 1024 px.
2. The corner radius was measured from the tile's top edge (≈328 px at source scale) and re-applied as an alpha mask,
   giving a transparent-corner icon instead of black corners.
3. The emblem-only transparent variant crops the central glass shape and derives alpha from luminance
   (`alpha = clip((L − 42) / 70)`), so the emblem composites cleanly on the graphite UI.

## Where the logo appears

Sidebar and mobile drawer header · login card · loading screen · About page (icon + transparent emblem) · browser
favicon and PWA icons · OAuth connection screens and the OAuth success page (rendered by the server) · empty states
via the sidebar and header marks.

## Colour

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0B0D10` | AMOLED graphite background |
| `--sidebar` | `#101317` | navigation rail |
| `--surface` / `--surface-2` | `#171B20` / `#1D232A` | cards, elevated controls |
| `--text` / `--text-2` | `#F4F5F6` / `#929AA5` | silver typography |
| `--border` | `#292F36` | soft borders |
| `--accent` | `#D94B4B` | restrained crimson accent (buttons, active nav, focus) |
| `--champagne` | `#E2CFAE` | subtle champagne highlights (model badge, notification accents, tagline) |

A light theme is available in Settings → Appearance.
