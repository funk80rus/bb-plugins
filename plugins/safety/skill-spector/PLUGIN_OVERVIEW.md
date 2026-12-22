Agent skills run with your agent's access, so it pays to look before you install one. SkillSpector for BB runs NVIDIA's open-source SkillSpector scanner on a skill's folder and shows a plain verdict: safe, check first, or risky, with the file and line behind every finding.

The scanner is installed from NVIDIA's release tags into the plugin's own folder. The plugin looks for new releases once a day and updates when you say so. Remove the plugin and everything it installed is gone.

Scan every skill you already have from the settings page, let My BB check skills before it installs them, or let agents run `bb skill-spector scan` themselves. Skill files are read, never run, and stay on your machine; only package names and versions are looked up at OSV.dev.

This is an independent wrapper and is not made by NVIDIA.
