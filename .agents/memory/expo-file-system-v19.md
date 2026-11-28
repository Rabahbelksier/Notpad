---
name: expo-file-system v19 legacy API
description: In expo-file-system v19, cacheDirectory, EncodingType, writeAsStringAsync, readAsStringAsync moved to a /legacy subpath.
---

In expo-file-system v19 (SDK 54), the old imperative API was reorganized.

**Rule:** Import from `expo-file-system/legacy` for:
- `cacheDirectory`
- `EncodingType`
- `writeAsStringAsync`
- `readAsStringAsync`
- `documentDirectory`

The main `expo-file-system` export now has the new class-based API (`File`, `Directory`, `Paths`).

**Why:** The original code used `await import('expo-file-system')` dynamic imports and accessed `.default.cacheDirectory`, which fails because: (1) dynamic imports in Metro return named exports at the top level (no `.default` wrapper), and (2) even with static `import * as FileSystem from 'expo-file-system'`, `cacheDirectory` is no longer on the main export in v19.

**How to apply:** Any time you see `expo-file-system` used for file read/write or sharing in this project, import from `expo-file-system/legacy`.
