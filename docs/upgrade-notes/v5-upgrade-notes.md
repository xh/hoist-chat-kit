# Hoist Chat Kit v5 Upgrade Notes

> **From:** v4.x → v5.0.0 | **Released:** 2026-12-22 | **Difficulty:** 🟢 LOW

## Overview

Hoist Chat Kit v5 moves the kit to `@xh/hoist` v93. Every app takes Step 1. Steps 2 to 4 each open
with a search. If the search finds nothing, skip the step. If all three find nothing, the upgrade is
complete after Step 1.

- **The kit version (required)** - see Step 1.
- **Follow-up turns (required if `onTurnComplete` starts one)** - see Step 2.
- **The `quantity` format (required if app code sets its `precision`)** - see Step 3.
- **Catalog export for a server (optional)** - see Step 4.

### What Needs No Change

- **Saved conversations.** Replies stored by v4 render in v5, with no migration. Some values in the
  `quantity` format can look slightly different, because Hoist v93 changed that format.
- **Kit styles.** The `--xh-chat-*` variables keep their names. The kit already uses Hoist's renamed
  tint variables.
- **Components, transports, codecs and stores.** v5 removes and renames none of the kit's APIs.

## Prerequisites

Before starting, make sure:

- [ ] The app runs Hoist Chat Kit v4.x.
- [ ] The app runs `@xh/hoist` v93, with the hoist-react v93 upgrade notes complete. Those notes
  cover AG Grid 37 and the tint variables in the app's own CSS.

## Upgrade Steps

### 1. Update the Kit

Set `@xh/hoist-chat-kit` to `^5.0.0` in the app's `package.json`.

If `package.json` also lists `@openuidev/lang-core`, set it to exactly `1.3.1`. If it does not, do
not add it. No code changes with this version.

Before:

```json
"@openuidev/lang-core": "1.2.1",
"@xh/hoist-chat-kit": "^4.0.0"
```

After:

```json
"@openuidev/lang-core": "1.3.1",
"@xh/hoist-chat-kit": "^5.0.0"
```

Then install.

### 2. Start Follow-Up Turns After an `await`

This step applies only if an `onTurnComplete` callback sends another message.

**Find affected files:**

```bash
grep -rn "onTurnComplete" client-app/src/
```

A callback that saves, logs or updates state needs no change.

`ChatModel` now calls `onTurnComplete` just before the chat goes idle, not just after. If the
callback sends a message at once, `ChatThreadsModel` misses the end of the first turn. Wait first:

Before:

```typescript
onTurnComplete: message => {
    if (needsFollowUp(message)) chatModel.sendAsync('Continue.');
}
```

After:

```typescript
import {wait} from '@xh/hoist/promise';

onTurnComplete: async message => {
    if (!needsFollowUp(message)) return;
    await wait();
    chatModel.sendAsync('Continue.');
}
```

### 3. Set `unscaledPrecision` on `quantity` Formats

This step applies only if app code, a prompt or an example sets `precision` on the `quantity`
format.

**Find affected files:**

```bash
grep -rn "quantity" client-app/src/ | grep "precision"
```

This finds formats written on one line. A `quantity` format with no `precision` needs no change.

In Hoist v93, `precision` applies only to a value shown in a unit, such as `2.5m`. A smaller value
takes `unscaledPrecision`, which defaults to 0. If the smaller values need decimals, set both:

Before:

```typescript
{name: 'quantity', precision: 1}    // 1234.567 shows as 1,234.6
```

After:

```typescript
{name: 'quantity', precision: 1, unscaledPrecision: 1}    // 1234.567 shows as 1,234.6
```

Set `unscaledPrecision` on `quantity` only. Hoist refuses it on any other format.

### 4. Regenerate the Catalog Export (Optional)

This step applies only if a server runs the tool loop, and loads a file written by
`ChatUiCatalog.toExport()`.

**Find affected files:**

```bash
grep -rnE "toExport\(|toToolSchemas\(" --include="*.ts" --exclude-dir=node_modules .
```

The model can now set `unscaledPrecision`. To offer it, run the app's export script again and deploy
the new file with the server. Until then, chats work as before, and the model does not use the
option.

The catalog's `version` also changes. If the app's own server code refuses a version that differs
from its file, this step is required.

## Verification Checklist

- [ ] `tsc` passes.
- [ ] The chat shows its usual spacing and colors in light and dark themes.
- [ ] A new message gets a reply, and a saved conversation opens.
- [ ] If Step 2 applied, the follow-up turn runs.
- [ ] If Step 3 applied, `quantity` values show the expected decimals.
- [ ] If Step 4 applied, the server loads the new file.
