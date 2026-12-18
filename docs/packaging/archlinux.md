# MiraeOS and Arch Linux Package

Use this page to build, install or update the native pacman package,
`vortex-miraeos`. It builds the checkout it sits in, including local changes.

## Install on MiraeOS

Open the Store, search for Vortex and choose Install. Everything it needs comes
with it; the Store lists what can be added to it.

## Build and Install

```bash
cd archlinux
makepkg -sf
sudo pacman -U vortex-miraeos-*.pkg.tar.zst
```

`-s` installs missing build tools. The app goes to `/opt/vortex` and the
launcher to `/usr/bin/vortex`. The package pulls in `dotnet-runtime-9.0`, which
mods with a FOMOD installer need; a newer .NET does not replace it.

## Update

Vortex's own updater is off, because pacman owns the files.
On MiraeOS a new version arrives with the system's other updates.

## Nexus Download Links

The desktop entry `com.nexusmods.vortex.desktop` handles `nxm://` links, and
Vortex makes itself the default when it starts. Check with:

```bash
xdg-mime query default x-scheme-handler/nxm
```

Running Vortex from source registers `com.nexusmods.vortex.dev.desktop`
instead; start the installed Vortex again to switch back.

## Things to Know

- Vortex keeps mods on the same drive as their game by itself, because hardlinks
  don't work across drives or btrfs subvolumes. A folder chosen in the settings
  is left alone.
- Start a game once through Steam before modding it, so that Proton creates the
  folders its settings live in.
- `check()` fails the build when a library still points into the checkout. Such
  a package works only on the machine that built it.
- For testing, `--user-data` alone doesn't isolate a packaged Vortex. Set
  `XDG_CONFIG_HOME`, `XDG_DATA_HOME` and `XDG_CACHE_HOME` too.
