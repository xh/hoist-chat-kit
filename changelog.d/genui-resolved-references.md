### 🎁 New Features

* Added `ChatDataSource.resolveAsync()`, for an app whose tools announce no artifact. The model
  writes a reference, such as a file path, and once its reply has ended the kit asks the source
  once to turn it into an artifact in that message. The table and charts by reference then load it
  as an announced artifact.
