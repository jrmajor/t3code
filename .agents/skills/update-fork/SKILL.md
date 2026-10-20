---
name: update-fork
description: Rebase the personal `fork` branch onto a newer upstream T3 Code release and build the desktop app from it. Use when asked to update, sync, or rebuild the fork.
---

# Update the fork

The `fork` branch is a few personal commits on top of an upstream release commit.

- Global git config prunes tags on fetch, so local tags are unreliable. Resolve release tags to SHAs from the remote.
- Ask the user whether to update to the latest stable or to a nightly you judge stable, e.g. no reverts or regression fixes landed after it. Never pick one older than the current base: the app shares its database with earlier builds, and migrations are one-way.

## Changelog first

Before rebasing, give the user a changelog from the current base to the chosen release, then wait for their answer:

- new features
- improvements
- other relevant changes
- conflicts with the fork: upstream changes that touch or affect what each fork patch does, textual or not

Group by what the user would notice and link upstream PR numbers. Skip internal-only churn.

## Conflicts

Resolve mechanical conflicts yourself. Pause and ask when upstream changed the behavior a patch modifies or now covers it, when the patched code was refactored away, or when the resolution would noticeably grow the patch. Offer options such as drop, adapt, or keep.

## Build

Typecheck and test what the fork patches touch, then build with the `build-fork` skill. Report the conflict resolutions with the result.
