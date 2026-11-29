# CTFd Money Heist Theme

A custom [CTFd](https://github.com/CTFd/CTFd) theme built for **CTUC CTF 2026** (Cybersecurity Tunisian University Championship). It mixes a Money Heist look (masks, the Mint, the Professor's radio) with a dark purple and cyan terminal style.

Tested on **CTFd 3.8.6**. It is a plain Jinja theme: no build step and no npm.

![Home](docs/screenshots/home.png)

## Screenshots

| Challenges as a vault | Scoreboard ("The Crew") |
| --- | --- |
| ![Vault](docs/screenshots/vault.png) | ![The Crew](docs/screenshots/crew.png) |

| Login checkpoint | Error pages |
| --- | --- |
| ![Login](docs/screenshots/login.png) | ![404](docs/screenshots/error.png) |

<p align="center"><img src="docs/screenshots/mobile.png" alt="Home page on a phone" width="300"><br><sub>Home page on a phone</sub></p>

## Features

- **Vault door challenge view**: every challenge is a bolt around a vault door. Purple bolts are sealed, cyan is the one you are looking at and white means cracked. Opening the vault opens the challenge. A plain **List** view is one click away.
- **The Crew scoreboard**: the top three get large rows, positions 4 to 10 get medium rows and everyone else goes in a compact list with search and "load more", so it still works with thousands of teams. Every point is shown as €10,000 "printed at the Mint". Includes a score-over-time chart for the top 10.
- **Radio from the Professor**: admin notifications arrive live through CTFd's own server-sent events (`/events`). They show as stacked toasts, like the core theme.
- **Cinematic home page**: a muted looping video behind the hero section, plus artwork that flips to a masked version the first time you leave the page.
- **Sound**: mechanical sound effects (safe ticks when you hover a bolt, a lock clunk when you solve one, an alarm on a wrong flag) and optional music. Both are toggled in the nav bar. Music is **off** by default.
- **Soft navigation**: pages change without a full reload, so music and the notification stream keep running.
- Heist wording across the site (Jobs, The Crew, Members, Gangs), masked profile avatars and themed error pages.
- Works on mobile, and honours `prefers-reduced-motion` (no video and no animations) and data-saver mode.

## Installation

### 1. Copy the theme into CTFd

The theme folder goes into CTFd's `themes/` directory. You can name the folder anything; nothing in the theme depends on the name.

```bash
cd /path/to/CTFd/CTFd/themes
git clone https://github.com/Radhouen911/CTFd_MoneyHeist_Theme.git money-heist
```

Your tree should then look like this:

```
CTFd/
└── CTFd/
    └── themes/
        ├── core/
        ├── admin/
        └── money-heist/
            ├── static/
            └── templates/
```

### 2. If you run CTFd with Docker

Either copy the folder into the image before building it, or mount it in `docker-compose.yml`:

```yaml
services:
  ctfd:
    volumes:
      - ./money-heist:/opt/CTFd/CTFd/themes/money-heist:ro
```

Then restart CTFd: `docker compose up -d`.

### 3. Turn it on

1. Log in as an admin.
2. Go to **Admin Panel → Config → Themes**.
3. Choose `money-heist` (or whatever you named the folder) under **UI Theme** and click **Update**.
4. Hard-refresh the site with **Ctrl+Shift+R**.

> CTFd caches the theme list. If the new theme does not appear in the dropdown, restart CTFd. If you use Redis, also clear the cache.

## Customising

| What | Where |
| --- | --- |
| Logo on the home page | `static/assets/ctuc-logo.png` |
| Hero artwork (before and after the flip) | `static/assets/angel.webp`, `static/assets/angel2.webp` |
| Background video, which is also the music | `static/assets/opening_lacasa.mp4` (poster frame: `opening-poster.webp`) |
| Favicon and mask avatar | `static/assets/mask-icon.png`, `static/assets/mask-cut.png` |
| Colours and fonts | CSS variables at the top of `static/css/dc.css` |
| Euros per point on the scoreboard | `EUR` in `static/js/dc-board.js` |
| About text on the home page | Edit the **index** page under **Admin → Pages**. The theme shows its own heist text only while that page is still the CTFd default. |

**Cache busting:** the first line of `templates/base.html` sets `DC_V`. Change that value after editing CSS, JS or images so browsers fetch the new files.

**Fonts:** Archivo (headings) and IBM Plex Mono (body) load from Google Fonts. If the site has no internet access, the theme falls back to system fonts.

## Credits

- Theme built for CTUC CTF 2026.
- Built on [CTFd](https://github.com/CTFd/CTFd) (Apache 2.0).
- Money Heist (*La Casa de Papel*) is the property of its rights holders. This theme is a non-commercial fan tribute for a university competition, and the video, images and audio in `static/assets/` belong to their respective owners.
