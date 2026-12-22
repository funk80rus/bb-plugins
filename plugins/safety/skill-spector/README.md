# SkillSpector for BB

Check agent skills for security risks before you install them, with [NVIDIA SkillSpector](https://github.com/NVIDIA/SkillSpector) (Apache-2.0). This plugin is an independent wrapper and is not made by NVIDIA.

## Screenshots

![Scanner version and the verdict of each skill](./screenshots/skill-spector-settings.png)

## What it does

- Installs the scanner from the latest release tag of NVIDIA's repository, pinned to its commit, into the plugin's own folder with its own Python.
- Looks for new releases once a day (can be switched off) and updates when you press **Update**. A new version replaces the old one only after a test scan.
- Scans all your installed skills from its settings page.
- Lets other plugins scan a folder. [My BB](../../workspace/my-bb) shows the verdict before it installs or updates a skill, and in a skill's **Security** tab.
- Teaches agents to run `bb skill-spector scan <folder>` before they install a skill.

Turn the plugin off and the checks disappear; remove it and the scanner and its Python go with it.

## Install

```sh
bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin skill-spector
```

Then open its settings and press **Install scanner**. It needs `uv` and `git`, and about 250 MB.

## Privacy and limits

- Skill files are read, never run, and stay on your machine. Names and versions of the packages a skill depends on are looked up at OSV.dev.
- The scan is static. It raises false alarms, and "Safe" is no guarantee.
