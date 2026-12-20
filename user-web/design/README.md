# Rokid Bounty Visual System (`user-web/design/`)

This directory holds the design tokens, contrast checks, and visual guides for `user-web/`.

The app uses a dual-surface token file at [tokens.css](./spec/tokens.css) (mirrored byte-identically to [public/design/spec/tokens.css](../public/design/spec/tokens.css)):

- **`[data-surface="consumer"]` (`/`)**: Light consumer fintech UI for everyday earners and laid-off workers (`#f8fafc` ground, `#ffffff` rounded cards, `#2563eb` actions, `#047857` / `#10b981` money states, `Plus Jakarta Sans` + `Inter` + `JetBrains Mono`). See [STYLE-consumer.md](./STYLE-consumer.md).
- **`:root` / `[data-surface="admin"]` (`/admin`)**: Dark `Night Deck` engineering console (`#080a0f` ground, `#fcee09` accent, 0px corners, 12 categorical `--skill-0..11` colors). See [STYLE-admin.md](./STYLE-admin.md).

## Commands

Run inside `user-web/`:

```bash
python3 design/tools/contrast.py design/spec/tokens.css
diff -q design/spec/tokens.css public/design/spec/tokens.css
```

## Change Log

- **2026-12-06**: Locked `Night Deck` (`A`) for initial prototype (`tokens.css`).
- **2026-12-11**: Added 12-color skill palette for `/admin` (`STYLE-admin.md`).
- **2026-12-20**: Added `[data-surface="consumer"]` light fintech theme for contributor screens (`/`), simplified Login to a single `Login Sample User` action, removed robotics jargon from worker views, and documented the split in `STYLE-consumer.md`.
