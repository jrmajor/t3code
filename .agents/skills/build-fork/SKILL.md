---
name: build-fork
description: Build the macOS desktop app from the personal `fork` branch. Use when asked to build the fork.
---

# Build the fork

The version is the `X.Y.Z` of the upstream nightly or stable release the `fork` branch is based on. Resolve that release from the remote tags; local tags are pruned on fetch. Never pass the full nightly version: it switches the build to nightly branding.

```sh
vp i
env $(grep -E '^T3CODE_' .env.example | xargs) \
  node scripts/build-desktop-artifact.ts --platform mac --target dir --arch arm64 \
  --build-version <X.Y.Z>
codesign --force --deep --sign 'T3 Code Fork' --timestamp=none release/mac-arm64/*.app
```

A plain `X.Y.Z` gives stable branding and no update feed. The `.env.example` values enable T3 Connect.

macOS ties the app's permissions to this certificate, so never replace it with a new one. If it's missing, restore it as described in `~/.dotfiles/README.md`.

Do not install the app, quit T3 Code, or push. Tell the user to run `t3-fork-install` in Ghostty.
