#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.nix-profile/bin:/nix/var/nix/profiles/default/bin:$PATH"
# Official kup bootstrap. Review the downloaded installer before executing it.
# This step may need an interactive terminal for sudo when Nix is absent.
if ! command -v kup >/dev/null; then
    installer=$(mktemp)
    trap 'rm -f "$installer"' EXIT
    curl --proto '=https' --tlsv1.2 -fL https://kframework.org/install -o "$installer"
    sha256sum "$installer"
    bash "$installer"
fi
export PATH="$HOME/.nix-profile/bin:/nix/var/nix/profiles/default/bin:$PATH"
kup install kontrol --version v1.0.255
kontrol version
nix --version
nix profile list --json
