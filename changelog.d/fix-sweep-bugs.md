### 🐞 Bug Fixes

* Fixed `initialMessages` dropping the open questions and tool approvals of a saved conversation.
  The user can now answer them, as after `loadMessages()`.
* Fixed the New Chat button of `ChatThreadList` not focusing the composer of the new chat.
* Fixed the composer hiding lines with no scrollbar when `maxRows` allows more than
  `--xh-chat-composer-input-max-height`.
* Fixed the tooltip of an OpenUI Lang button whose message is empty. It now says that there is no
  text to send.
* Fixed an expanded pie chart showing no legend, unlike its card.
