### 💥 Breaking Changes

* `ChatSidePanelRequest` gained a `content` request. Handle it in an app's own
  `ChatSidePanelHost`, and in an exhaustive `switch` over request types.

### 🎁 New Features

* Added `ChatContentRequest`, a side panel request that shows the app's own content, such as a
  larger view of a component in a reply. The panel draws the frame and Close, and calls its `render`
  for the body. See [Side panel](core/README.md#side-panel).
* Made `chatUiExpandButton` public, so that an app's own card in a `chatUiFrame` shows the kit's
  Expand button.
* Added `headerItems` to `ChatSidePanel`'s `panelProps`. They show before Close in the frame of
  every request.
* Added `closeButtonProps` to `ChatSidePanel`, to relabel Close, such as Restore for content the
  app shows as its card, maximized.

### 🐞 Bug Fixes

* A result table or chart card no longer shows as open in the side panel while the panel hides
  for lack of room.
