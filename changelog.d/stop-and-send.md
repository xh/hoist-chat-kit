### 🎁 New Features

* Added `ChatModelConfig.sendWhileBusy`. With `'stopAndSend'`, the composer's Enter and Send stop a
  reply in progress and start the next turn at once. The turn's requests name the stopped run as
  `stoppedRunId`. In server mode, a draft waits until the server reports the running turn. Set
  `showStopWithDraft: false` on the composer to show Send alone, in Stop's place, once there is a
  draft. Send's tooltip says that it stops the reply. Set `stopAndSendTooltip` for other wording.
* Added `mergeStopAndSend` to `ChatMessageList`. It shows the finished work of a reply that a
  follow-up stopped at the start of the follow-up's reply, for a server that carries on from it.

### 🐞 Bug Fixes

* A message that never reached the server now goes back to the composer if the chat has both
  `allowRetry` and `allowEdit` off. Such a chat gave the user no way to send it again.
* A run that ends with AG-UI's `cancelled` outcome now shows as stopped, not complete, both live and
  replayed. Its `metadata.finishReason` is `cancelled`, not `other`.
* Unfinished calls and sub-agents in a restored `aborted` reply now show as cancelled, not failed.
