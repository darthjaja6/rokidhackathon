# Rokid Bounty Consumer Visual System (`user-web/design/STYLE-consumer.md`)

Rokid Bounty has two distinct visual surfaces defined in [tokens.css](./spec/tokens.css):

- **Contributor App (`/`, `[data-surface="consumer"]`)**: Clean light fintech style designed for everyday earners and laid-off workers. Calm off-white canvas (`#f8fafc`), elevated white rounded cards (`#ffffff`), dark slate text (`#0f172a`), royal-blue actions (`#2563eb`), and accessible emerald money states (`#047857` text / `#10b981` chart bars / `#34d399` on dark wallet cards).
- **Internal Admin Console (`/admin`, `:root` / `[data-surface="admin"]`)**: Preserved dark `Night Deck` surface (`#080a0f`) because the 12 neon categorical skill colors require a dark ground for readability.

## Typography & Copy Rules

- Display headings use `Plus Jakarta Sans`, body text uses `Inter`, and dollar totals or counters use `JetBrains Mono` with `tabular-nums`.
- Headings use natural sentence or title case (`--case-display: none`) rather than all-caps terminal labels.
- Keep wording plain, warm, and short. Avoid robotics or AI jargon (`100Hz IMU`, `egocentric`, `VLM`, `grounded slices`, `superset`) on contributor screens. Use familiar words: `Earn`, `Steps`, `Claim on Glasses`, `Cash Out`, `Paid`, `Redo Steps 2–3`.

## Core Surfaces

1. **Login**: Minimal centered light card with a single button: `Login Sample User`.
2. **Feed**: Vertical snap-scroll task cards with rounded corners, frosted pill badges, price in emerald, and bottom `Steps` / `Claim on Glasses` actions; `Steps` opens a bottom sheet with everyday item chips, 3 simple steps, and `How quality is checked` checkpoints.
3. **Status**: Dark slate-to-emerald `Total Earned` wallet hero card with `Cash Out`, two-up `Paid Clips` and `Avg Quality` percentage cards, `This Week` 7-bar earnings chart (`M`–`S`–`Now`), active glasses task card, and compact clip payout rows.
4. **Ranks**: Clean example video clip alongside weekly top earners with progress bars.
5. **Scenes**: Interactive 3D rooms and equipment switcher with properly lit CAD models using `--studio-key` and `--studio-rim` instead of text ink color.

## Layout & Scanning Rules

- Mobile navigation sits in a normal `flex: none` bottom tab bar (`Feed`, `Status`, `Ranks`, `Scenes`) so it never overlaps task controls.
- QR pairing codes always render black (`--qr-dark`) on white (`--qr-light`) in both standalone demo and live-bridge modes so Rokid Glasses can scan reliably.
