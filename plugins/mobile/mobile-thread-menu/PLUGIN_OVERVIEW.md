Finish or reopen sessions directly from the open thread header on mobile viewports.

## What you get

- **Phone-only header actions**: on screens narrower than 48rem, relabels the native Archive and Unarchive items inside the open thread's `⋯` Thread actions menu to **Mark as done** and **Restore to Focus**.
- **Native confirmation flow**: keeps BB's own handlers and confirmation dialogs intact without injecting duplicate buttons into the mobile header.
- **Desktop unchanged**: leaves wider desktop layouts untouched.

## Configuration

Controlled by the `completionInMenu` setting via `bb plugin config mobile-thread-menu set completionInMenu true|false` or the toggle in My BB → Interface → Plugins.
