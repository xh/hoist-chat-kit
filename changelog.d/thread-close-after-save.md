### 🐞 Bug Fixes

* `ChatModel` now calls `onTurnComplete` before any reaction sees the chat go idle. Before,
  `ChatThreadsModel` closed the chat of a turn that ended in the background before the app could
  save it there, and the turn was lost.
