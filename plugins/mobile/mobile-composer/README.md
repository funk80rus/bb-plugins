# Mobile Composer

On a phone (narrower than 48rem), bb's row of pickers under the composer
(project, workspace, branch, agent mode, permissions) is hidden. A folder button
in the composer's action row opens the same pickers in an iOS-style bottom
sheet with one large row each: a blurred backdrop, rounded top corners, an
integrated header with a drag handle and close button, drag-to-dismiss
pull-down gesture, and first-tap activation even while the iPhone keyboard is
open. Desktop widths are unchanged.

Disable the plugin to get bb's own row back.

The behaviour is behind the **Gear menu on phones** setting (`gearMenu`, off by
default): `bb plugin config mobile-composer set gearMenu true|false`, or the
switch in My BB → Interface → Plugins.
