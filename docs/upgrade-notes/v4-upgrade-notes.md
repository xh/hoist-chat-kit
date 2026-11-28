# Hoist Chat Kit v4 Upgrade Notes

> **From:** v3.x → v4.0.0 | **Released:** TBD | **Difficulty:** 🟢 LOW

## Overview

Hoist Chat Kit v4 moves the kit to `@xh/hoist` v92, which removes Blueprint. The kit's popovers,
tooltips and dialogs are Hoist's own, and its styles target Hoist's `xh-*` class names in place of
Blueprint's `bp6-*` ones.

- **Hoist v92 (required)** - upgrade the app to Hoist v92 first - see Prerequisites.
- **The kit version (required)** - see Step 1.
- **Thread list row menu offset (required if the app sets it)** - see Step 2.
- **App CSS that overrides the kit (required if it targets `bp6-*` classes)** - see Step 3.

## Prerequisites

Before starting, make sure:

- [ ] The app runs Hoist Chat Kit v3.x.
- [ ] The app runs `@xh/hoist` v92 or later, with the hoist-react v92 upgrade notes complete.

## Upgrade Steps

### 1. Update the Kit

Set `@xh/hoist-chat-kit` to `^4.0.0` in the app's `package.json`, then install.

### 2. Set the Row Menu Offset with Hoist's `PopoverProps`

`ChatThreadListProps.rowMenuProps` passes its `popoverProps` to Hoist's `Popover`. Hoist's
`Popover` takes `offset` in place of Popper.js `modifiers`. Skip this step if the app does not set
`popoverProps` there.

Before:

```typescript
chatThreadList({
    rowMenuProps: {
        popoverProps: {modifiers: {offset: {enabled: true, options: {offset: [0, 4]}}}}
    }
});
```

After:

```typescript
chatThreadList({
    rowMenuProps: {
        popoverProps: {offset: {mainAxis: 4}}
    }
});
```

### 3. Rename `bp6-*` Classes in App CSS

The kit's styles now target Hoist's `xh-*` classes, such as `xh-button__text` and
`xh-control__indicator`. App CSS that overrides the kit through a `bp6-*` class no longer applies.
Run hoist-react's v92 codemod, `codemod-bp6-classes.mjs`, as its upgrade notes describe. It also
renames the selectors that target the kit's markup.

## Verification Checklist

- [ ] The chat shows its usual spacing, frames and colors in light and dark themes.
- [ ] Composer pills, the scope chip and the thread list row menu open their popovers in place.
- [ ] Tooltips show on hover and on keyboard focus.
- [ ] The expanded table and chart dialog opens and closes.
