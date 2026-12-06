# Halo

Now-playing island and word-by-word lyrics for Spotify and Apple Music on Windows 10/11 and macOS.

## Download
Get the newest version from the [Releases page](https://github.com/maddulasriharsha/halo/releases/latest):

| Your computer | File |
|---|---|
| Windows 10 / 11 | `Halo-Setup-<version>.exe` |
| Mac with Apple Silicon (M1, M2, M3, M4…) | `Halo-<version>-arm64.dmg` |
| Mac with an Intel chip | `Halo-<version>-x64.dmg` |

To check which kind of Mac you have, open the Apple menu → **About This Mac**. "Chip: Apple M…" means Apple Silicon, and "Processor: Intel…" means Intel.

## Install on Windows
1. Run `Halo-Setup-<version>.exe`. It adds Halo to the Start menu and desktop.
2. Windows SmartScreen may warn that the app is unknown, because Halo isn't signed with a paid certificate. Click **More info → Run anyway**.
3. Halo lives in the system tray at the bottom right. Play a song in Spotify or Apple Music and the island appears at the top.

## Install on Mac
1. Open the `.dmg` and drag **Halo** into **Applications**.
2. Open Halo **from Applications**, not from inside the disk image. It isn't signed with a paid Apple developer certificate, so macOS blocks it the first time:
   - Try right-click Halo → **Open** → **Open**.
   - If that's blocked, go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Halo.
   - If macOS says **"Halo is damaged and can't be opened"**, the app isn't really damaged. macOS says this about downloaded apps that aren't signed. Open **Terminal**, run this command once, then open Halo again:
     ```
     xattr -cr /Applications/Halo.app
     ```
3. When macOS asks whether Halo may control **Spotify** or **Music**, click **OK**. That's how Halo reads the song and controls play and pause.
4. Halo lives in the **menu bar** at the top right, not in the Dock. Play a song and the island appears at the top. On MacBooks with a notch, it grows out of the notch.
5. Shortcuts use ⌃⌥ (Control+Option) where Windows uses Ctrl+Alt.

Everything works on Mac except the beat effects, which need a newer macOS method for capturing the computer's sound. The Mac version is new, so please report problems in [Issues](https://github.com/maddulasriharsha/halo/issues).

## Run or build from the source
- **Windows:** double-click **Start Halo.cmd**. It needs Node.js and installs Electron the first time. To build the installer, run `npm install` then `npm run dist`.
- **Mac:** install Node.js from https://nodejs.org. In Terminal, type `bash `, drag **Start Halo.command** in and press Return. To build the disk image on a Mac, run `npm install` then `npm run dist:mac`.
- **GitHub:** **Actions → Build Halo → Run workflow** builds both installers on GitHub's machines; the files appear under Artifacts. Pushing a tag like `v1.0.1` also adds the installers to that tag's release.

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
- **Lock view** (Ctrl+Alt+L): big clock and a small Liquid Glass player. Turn on "Wallpaper behind Lock view" in Settings for your desktop picture behind it, like the Mac lock screen. On Mac it can also open by itself when idle (Settings); on Windows it never opens by itself.
- **Windows lock screen picture**: the album cover and song name on your real lock screen (Win+L), changing every song.
  Your original picture is saved first; Settings → Restore it puts it back.
- **Mac lock screen player** (experimental): when you lock the Mac, a glass card with the cover, song, live lyric line and play/pause appears on the real lock screen. Turn it off in Settings → Lock screen. Try it with the tray menu → "Preview lock-screen player".
- **See-through glass**: the island and full-screen views show the windows behind them, live and blurred. While it's on,
  Halo doesn't appear in screenshots or screen recordings (Settings → See-through glass to turn it off).
- **Moving background**: slow blobs in the album's colours behind the glass.
- **Move with the beat**: words pulse and the screen edge glows with the music (listens to your PC's own sound
  output; nothing leaves your PC).
- **Lyrics timing fix**: lyrics early or late? Press `[` (sooner) or `]` (later), `\` to reset, in full-screen views,
  or Ctrl+Alt+[ / Ctrl+Alt+] anywhere. Halo remembers it per song. Settings → All songs shifts every song (Bluetooth lag).
- **Wrong lyrics?** Tray → Wrong lyrics? Search again (or the same button in Settings). Found lyrics are saved, so
  songs you've played before show them instantly.
- **Control bar** in the full-screen views: play, pause, seek, share, window and close, sliding up when the mouse moves (or always, or off). F switches between full screen and a window; Esc can need two presses, so a stray press doesn't close the lyrics.
- **Lyrics in English letters or translated**: Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali, Punjabi, Gujarati and Odia lyrics in English letters, either instead of the original or under it, or a translation (Google Translate) under each line.
- **Share a lyric**: press S (or the share button) for a picture of the line being sung on the album cover, as a story, square or wide picture. Saved in Pictures › Halo and copied, ready to paste.
- **Desktop widget**: a small glass player with the lyric line that sits on your desktop (or on top of everything). Drag it anywhere.
- **Island alerts**: volume when you change it, charging / unplugged / low battery, and timer countdowns.
- **Island shapes**: the pill, a round bubble with the album cover (drag it anywhere), a thin line that glows with the beat, a tab on the right edge of the screen, or at the bottom above the taskbar (Settings → Island → Shape).
- **Island activities**: downloads (size while downloading, then "Downloaded"), screenshots with a little picture, what you copied (off at first), camera and microphone in use with the app's name (Windows), headphones or speakers switched with the battery of Bluetooth headphones (Windows), and the internet dropping and coming back.
- **File shelf**: drop files on the island to keep them handy; they show in the open player, where you can open them or drag them out into any app.
- **Next event**: paste a calendar's private .ics link in Settings → Island, and the island counts down from 15 minutes before each event.
- **Focus timer**: 25 minutes of focus, then a 5 minute break, over and over (15 after every fourth), counted in the island.
- **Timer and sleep timer**: a timer that counts down in the island, and a sleep timer that fades the music out and pauses it after 15–90 minutes or at the end of the song.
- **Updates**: on Windows, new versions download in the background and install when you quit Halo. On Mac, Halo tells you when a new version is out.
- **Spotlight backgrounds**: album cover, desktop picture, your own picture, or pitch black.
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
