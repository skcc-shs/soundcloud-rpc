<div align="center">

<picture>
      <img src="assets/icons/soundcloud.png" width="200" />
</picture>

# soundcloud-rpc (personal fork)

A **SoundCloud** desktop client with **Discord Rich Presence**, **Dark Mode**, **Last.fm**, **AdBlock** and **themes**.

Personal fork of [richardhbtz/soundcloud-rpc](https://github.com/richardhbtz/soundcloud-rpc), maintained for my own
macOS use. Changes here are not sent upstream.

</div>

## What this fork adds

- **Settings button in the toolbar**: a gear icon at the right end of the title bar opens and closes the settings panel.
  It is highlighted while the panel is open.
- **Now playing in the title bar**: the current `artist - title` is shown in the middle of the title bar and dims while
  paused.
- **Built-in themes**: Catppuccin Mocha, Tokyo Night, Rosé Pine, Nord and Gruvbox ship with the app. Pick one in
  Settings > Themes, or "No Theme" for the original look. Themes also apply to the newer track pages.
- **macOS app menu**: a proper app menu with About, Settings… (`Cmd+,`), Hide and Quit.
- **Dock menu**: right-click the Dock icon for the current track, Play/Pause, Next, Previous and Like.
- **Keep on Top**: Window > Keep on Top (`Cmd+Shift+T`) keeps the player above other windows. The choice is saved.
- **Restore last page**: the app reopens the last SoundCloud page you were on instead of Discover.
- **More navigation shortcuts**: `Cmd+[` / `Cmd+]` and `Cmd+Left` / `Cmd+Right` go back and forward.
- **Mac updates**: on Apple Silicon, install SoundCloud in `/Applications`. With automatic checks enabled, the app
  checks at startup and every six hours. Click **Update & Restart** next to the settings gear to install the displayed
  release in one step. You can also use **Check for Updates** in Settings or the app menu. The app verifies the GitHub
  SHA-256 digest, bundle metadata and ad-hoc signature, then backs up the previous app under
  `~/Library/Application Support/soundcloud-rpc/backups` before replacing it. If the Applications folder is not
  writable, use View Releases to install manually.
- **Bundled plugins**: enable Audio FX, Downloader, Listening Stats, Hide Reposts and other plugins under Settings >
  Plugins. They update with the app. A user plugin with the same filename takes precedence. Move that file out of the
  plugins folder to switch back to the bundled version.

## Install (macOS)

Download the `.dmg` from the [releases](https://github.com/skcc-shs/soundcloud-rpc/releases) page and drag the app to
`/Applications`.

The build is not signed with an Apple Developer certificate, so macOS blocks the first launch. Clear the quarantine flag
once after installing. The full path matters: a Python `xattr` earlier in `PATH` does not support `-r`.

```
/usr/bin/xattr -cr /Applications/SoundCloud.app
```

## Usage

Open settings with the toolbar gear button, `Cmd+,` or `F1`. `Esc` closes the panel.

### Keyboard shortcuts

| Shortcut                    | Action                               |
| --------------------------- | ------------------------------------ |
| `Cmd+,` / `F1`              | Open or close settings               |
| `Esc`                       | Close settings                       |
| `Cmd+[` / `Cmd+]`           | Back / Forward                       |
| `Cmd+Left` / `Cmd+Right`    | Back / Forward (outside text fields) |
| `Cmd+B` / `Cmd+F`           | Back / Forward (original shortcuts)  |
| `Cmd+R`                     | Refresh                              |
| `Cmd+=` / `Cmd+-` / `Cmd+0` | Zoom in / Zoom out / Reset zoom      |
| `Cmd+Shift+T`               | Keep on Top                          |

On Windows and Linux, use `Ctrl` instead of `Cmd`, and `Alt+Left` / `Alt+Right` for back and forward.

### Themes

Choose a theme in Settings > Themes. To add your own, put a `.css` file in the themes folder (Settings > Themes > Open
Themes Folder). A file with the same name as a built-in theme replaces it.

A theme file can describe itself with a header comment:

```css
/**
 * @name My Theme
 * @author me
 * @version 1.0.0
 * @description Short description
 */
```

The classic SoundCloud pages read the `--surface-color`, `--primary-color` and similar variables on `.theme-dark`. The
newer pages (track pages, sidebar modules) are Material UI and read `--mui-palette-*` variables on `.mui-theme-dark`.
The built-in themes in [`themes/`](./themes) set both and are a good starting point.

`/* @target content */`, `/* @target header */` and `/* @target settings */` sections limit CSS to the SoundCloud page,
the title bar or the settings panel. CSS without a section applies to the SoundCloud page.

## Building

Requires [Node.js](https://nodejs.org/) and [pnpm](https://pnpm.io/).

```
pnpm install
npm run dev         # run from source
npm test            # unit tests
npm run build-mac   # build the macOS .dmg into build/
```

Builds made without castlabs EVS credentials are not VMP-signed. Regular tracks play normally. DRM-protected content may
not.

## Release bot

Push app, plugin, theme or packaging changes to main, or run Release bot from GitHub Actions on main. If the package
version already has a tag, the bot increments the patch number. For a minor or major release, set a higher untagged
version in package.json first.

The bot runs tests and builds on macOS (Apple Silicon), Windows and Linux. After all builds pass, it pushes the version
commit (if needed) and tag together, then publishes the installers to GitHub Releases. The workflow needs permission to
push to main and create tags and releases.

## Keeping up with upstream

```
git fetch upstream
git merge upstream/main
git push origin main
```

## Built With

- [@xhayper/discord-rpc](https://www.npmjs.com/package/@xhayper/discord-rpc) - Discord Rich Presence integration
- [Electron](https://www.electronjs.org/) (castlabs build with Widevine) - Desktop application framework
- [electron-builder](https://www.electron.build/) - Packaging and distribution
- [@ghostery/adblocker-electron](https://www.npmjs.com/package/@ghostery/adblocker-electron) - Ad blocking
- [electron-store](https://www.npmjs.com/package/electron-store) - Settings storage
- [electron-updater](https://www.npmjs.com/package/electron-updater) - Auto-update

## License

MIT License. See [LICENSE](./LICENSE). Original project by
[Richard Habitzreuter](https://github.com/richardhbtz/soundcloud-rpc).
