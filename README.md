# Halo

Now-playing island and word-by-word lyrics for Spotify and Apple Music on Windows 10/11 and macOS.

## Install / run
- **Installer**: run `dist\Halo Setup 1.0.0.exe`. It adds Halo to the Start menu and desktop. No Node.js needed.
- **From the source**: double-click **Start Halo.cmd** (needs Node.js; installs Electron the first time).
- **Build the installer yourself**: `npm install` then `npm run dist`.

## Mac
- **Run from this folder**: install Node.js from https://nodejs.org, then in Terminal type `bash ` and drag
  **Start Halo.command** in, press Return. Halo appears in the menu bar.
- **Build a .dmg**: a Mac is needed to build Mac apps. Either run `npm install` then `npm run dist:mac` on a Mac, or put
  this folder on GitHub and run **Actions → Build Halo**; the .dmg (Apple Silicon and Intel) appears under Artifacts.
- The app isn't signed by Apple, so the first time: right-click Halo → Open → Open.
- macOS asks to let Halo control Spotify / Music: allow it, that's how Halo reads the song.
- On Mac for now: no Windows lock-screen picture, no see-through glass, no beat effects (macOS doesn't let apps
  hear the computer's sound without extra software). Everything else works the same; shortcuts use ⌃⌥ (Control+Option).

## What's in it
- **Island**: a black pill at the top of the screen. Hover to peek (song + live lyric line), click to open the full
  player: controls, seek bar, lyric line, and buttons for every style (◐ Glass = Lens in Liquid Glass, ⚙ = Settings).
  Drag it anywhere; it remembers the spot. Its equaliser bars follow the real music when beat detection is on.
- **Lyrics full screen** (tray → Lyrics, or Ctrl+Alt+K):
  - Flow: cover on the left, scrolling lyrics; the current line sits on a floating Liquid Glass card
  - Stars: each line drawn as a real constellation (Orion, Big Dipper, Cassiopeia, Leo, Scorpius, Gemini…), one star per word
  - Lens: two looks, switch with **G**: *Focus* (each word comes into focus) or *Liquid Glass* (a glass bubble glides
    from word to word, bending and magnifying the letters under it, with a colour fringe at the rim)
  - Terminal: lyrics typed out like code, from the top of the screen
  - Spotlight: one word at a time over the album cover. The word being sung is big, the last one sits above it, the next waits below in italics, and a glass lens drifts across the picture
- **Desktop**: Turntable and Sleeve.
- **Lock view** (Ctrl+Alt+L, or after 2 min idle while music plays): big clock and a small Liquid Glass player. Turn on "Wallpaper behind Lock view" in Settings for your desktop picture behind it, like the Mac lock screen (on by default on Mac).
- **Windows lock screen picture**: the album cover and song name on your real lock screen (Win+L), changing every song.
  Your original picture is saved first; Settings → Restore it puts it back.
- **See-through glass**: the island and full-screen views show the windows behind them, live and blurred. While it's on,
  Halo doesn't appear in screenshots or screen recordings (Settings → See-through glass to turn it off).
- **Moving background**: slow blobs in the album's colours behind the glass.
- **Move with the beat**: words pulse and the screen edge glows with the music (listens to your PC's own sound
  output; nothing leaves your PC).
- **Lyrics timing fix**: lyrics early or late? Press `[` (sooner) or `]` (later), `\` to reset, in full-screen views,
  or Ctrl+Alt+[ / Ctrl+Alt+] anywhere. Halo remembers it per song. Settings → All songs shifts every song (Bluetooth lag).
- **Wrong lyrics?** Tray → Wrong lyrics? Search again (or the same button in Settings). Found lyrics are saved, so
  songs you've played before show them instantly.
- **Settings window** (tray → Settings…, or ⚙ on the island): colours, lyric size, Lens style, glass, background,
  beat, timing, island and full-screen screen (multi-monitor), lock screen, start with Windows.

Keys in full-screen views: 1–7 switch style, G Lens look, Space play/pause, ←/→ previous/next, [ ] \ timing, Esc close.

## How it works
- `media.ps1` reads the Windows media session for title, artist, cover, position and controls. No sign-in.
- Lyrics come from [LRCLIB](https://lrclib.net). Word timing inside a line is estimated from word length.
- Liquid Glass is an SVG displacement map used as a CSS backdrop filter (Chromium), with separate red / green / blue
  offsets for the colour fringe, plus highlight rims.

## Limits
- Windows doesn't let apps put live widgets or moving lyrics on its real lock screen.
- The island floats over the desktop in a see-through window, which can't bend what's behind it, so it gets a
  glass-style rim rather than real refraction.
