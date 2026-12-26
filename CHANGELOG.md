# Changelog

## [0.3.4]

### Changed

- Shortened `recall` queries now end with a single ellipsis (`…`) in the same color as the query.

## [0.3.3]

### Changed

- Updated development dependencies.

## [0.3.2]

### Changed

- Compaction now carries forward only the `Modified` and `Read` file lists.

## [0.3.1]

### Fixed

- Compaction summaries now list writes under `Modified` instead of guessing whether a file was created or overwritten.
- `recall` now reports an error when a message range is missing an endpoint.

## [0.3.0]

### Changed

- **Breaking:** Install `@k03mad/pi-session-memory` instead of `@k03mad/pi-tool-recall` and rename the `tool-recall` section in `ext-config.json` to `session-memory`. The tool is still called `recall`.
- Compaction no longer carries forward metadata saved under the old package name.

## [0.2.3]

### Changed

- Added sting8k’s copyright notice to the MIT license and clarified the README credit for `pi-vcc`.

## [0.2.2]

### Changed

- Simplified the README explanation of compaction and reduced the screenshot size.

## [0.2.1]

### Changed

- Updated the README menu, package link and screenshot so they work on GitHub, npm and pi.dev.

## [0.2.0]

### Changed

- **Breaking:** Pass `range` and `expand` as arrays of message numbers and `page` as a number. The tool no longer converts shorthand strings or reverses ranges.
- Custom file tools must use `path` or `paths` instead of `file_path`. Edit previews now read changes from the `edits` array.

## [0.1.9]

### Changed

- Pi’s default system prompt now lists `recall` alongside the built-in tools.

## [0.1.8]

### Changed

- Updated development dependencies.

## [0.1.7]

### Changed

- Moved search and message lookup instructions to the `recall` parameters and removed the duplicate system prompt entry.

## [0.1.6]

### Changed

- The README menu now links to npm packages on npm and repositories on GitHub.

## [0.1.5]

### Changed

- The README and Pi package gallery now share the same SVG screenshot.

## [0.1.4]

### Fixed

- Long queries no longer clear the card background when shortened.

## [0.1.3]

### Changed

- Recall now decodes only the requested page of expanded messages and file contents.
- Simplified how compaction selects the messages to keep and how recall handles shell commands and search matches.

## [0.1.2]

### Changed

- Updated development dependencies.

## [0.1.1]

### Added

- Pi can now show release notes under **Extension Updates** after future updates.

## [0.1.0]

- Initial release.
