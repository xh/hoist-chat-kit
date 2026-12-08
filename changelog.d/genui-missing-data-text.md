### 🐞 Bug Fixes

* A table or chart by reference with no data behind it says "The data for this table is not
  available", not "no longer available". The reference may never have named a result, as when the
  app's data source resolves it to nothing. Update any test that asserts the old text.
