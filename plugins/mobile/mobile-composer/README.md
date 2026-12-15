# Mobile Composer

On a phone (narrower than 48rem), bb's row of pickers under the composer
(project, workspace, branch, agent mode, permissions) is hidden. A gear button
in the composer's action row opens the same pickers as a full-screen menu with
one large row each; **Done** closes it. Desktop widths are unchanged.

Disable the plugin to get bb's own row back.

The behaviour is behind the **Gear menu on phones** setting (`gearMenu`, off by
default): `bb plugin config mobile-composer set gearMenu true|false`, or the
switch in My BB → Interface → Plugins.
