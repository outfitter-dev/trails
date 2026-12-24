---
'@ontrails/trails': minor
---

Breaking: `trails release check` now counts deleted files, both paths of a moved file, and files with non-ASCII names when it derives changed files from Git. A branch that only deletes package source needs release intent like any other package change, so a check that passed before can fail. Add a changeset for the package, or pass `--release-none` and record the reason in the pull request when nothing user-visible ships. If your workflow writes the `--changed-files` list from the GitHub API, include `previous_filename` for moved files. The release pack check uses the same file list.
