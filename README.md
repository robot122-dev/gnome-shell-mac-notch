# Dynamic Notch

A Mac-notch-style pill for the GNOME Shell top bar that surfaces media, HUD
(volume/brightness) and notification activity.

Targets GNOME Shell 46. UUID: `dynamic-notch@local`.

## Install

```bash
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$(pwd)" ~/.local/share/gnome-shell/extensions/dynamic-notch@local
glib-compile-schemas schemas/
gnome-extensions enable dynamic-notch@local
```

## Uninstall

```bash
gnome-extensions disable dynamic-notch@local
rm ~/.local/share/gnome-shell/extensions/dynamic-notch@local
```

## Test in a nested session

```bash
glib-compile-schemas schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$(pwd)" ~/.local/share/gnome-shell/extensions/dynamic-notch@local
dbus-run-session -- gnome-shell --nested --wayland &
sleep 6
gnome-extensions enable dynamic-notch@local
journalctl --user -b -n 50 _COMM=gnome-shell | grep -i dynamic-notch
pkill -f "gnome-shell --nested"
```
