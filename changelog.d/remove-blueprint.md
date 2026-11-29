### 💥 Breaking Changes

* Requires `@xh/hoist` 92 or later. The kit no longer uses Blueprint, which Hoist 92 removes.
* The kit's popovers, tooltips and the expanded table and chart dialog now use Hoist's own
  `Popover`, `Tooltip` and `Dialog`. `ChatThreadListProps.rowMenuProps` takes Hoist's
  `PopoverProps` in its `popoverProps`. Set `offset` there in place of Popper.js `modifiers`.
* The kit's styles now target Hoist's `xh-*` class names, such as `xh-button__text` and
  `xh-control__indicator`, in place of Blueprint's `bp6-*` ones. Rename `bp6-*` classes in app CSS
  that overrides the kit with Hoist's v92 codemod, `codemod-bp6-classes.mjs`.
