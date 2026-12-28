# Changelog

## [0.8.1] - 2026-12-28

### Fixed
- **Expo Plugin (#29)**: Added `disableExperimental` to `ConfigProps` and prop validation, and gated `withBroadcastExtension` when `disableExperimental: true`.
- **Expo Plugin (#17)**: Hardened `withMainAppEntitlementsFile` and `withBroadcastExtensionXcodeProject` against `*_comment` Xcode project entries, resolved main app targets via `PBXNativeTarget` (preventing custom extension names like `ScreenRecorder` from matching main app entitlements), used `modRequest.projectName`, avoided doubled group paths, and added `$(inherited)` to `HEADER_SEARCH_PATHS`.
- **Expo Plugin**: Fixed `updatePodfile` target name substring collisions and nested `end` block handling, deduplicated EAS `appExtensions`, wired up `showPluginLogs`, allowed empty files in `FileManager.readFile`, removed duplicate `SampleHandler.swift` copy, and added Android 14+ `FOREGROUND_SERVICE_MICROPHONE` / `mediaProjection|microphone` configuration.
- **iOS**: Reset `inAppRecordingActive`, cleared callbacks, and removed `cameraPreviewView` on stop/cancel/start error; deleted canceled temp files; added `NSLock` thread safety for event listeners; sanitized `NaN` durations and clamped `settledTimeMs`; sorted global recordings by modification date with collision-safe filenames; expanded `clearRecordingCache()` to clean local caches and temp recordings.
- **iOS Broadcast Extension**: Finalized recordings idempotently in `stopBroadcastGracefully()` before `finishBroadcastWithError(nil)`; fell back to `44100 Hz` when `AVAudioSession.sampleRate` is `0`; eliminated `AVAssetWriter` multi-lock race conditions and invalid session finish crashes.
- **Android**: Fixed `canRequestPermission` tautology so `getPermission()` and `canAskAgain` accurately reflect denied vs. undetermined permissions; fixed `clearRecordingCache()` to clear `externalCacheDir/recordings`; preserved actual `enabledMicrophone` flag in `retrieveLastGlobalRecording()`; added explicit Android 10+/14+ foreground service types, `CopyOnWriteArrayList` listener safety, safe `unbindService`, even video dimensions, safe faststart file swapping, and proper `MediaMetadataRetriever` cleanup.
- **Hooks & JS API**: Prevented `useGlobalRecording` from re-subscribing native listeners on every render and canceled pending settle timers on unmount; made `ignoreRecordingsInitiatedElsewhere` optional in `addScreenRecordingListener` and hardened `settledTimeMs` validation in `stopGlobalRecording`.
- **Docs**: Updated `README.md` to match actual hook callbacks (`onBroadcastModalShown`/`onBroadcastModalDismissed`), `clearCache()`, plugin defaults, and bare-workflow iOS/Android setup keys.

### Changed
- Upgraded dependencies to Expo SDK 58 (`58.1.5`), React Native `0.88.2`, React `19.3.0`, Nitro Modules / Nitrogen `0.37.2`, `@expo/config-plugins ~58.0.15`, `@react-native-community/cli 21.1.2`, CocoaPods `1.17.0`, and latest compatible dev tooling.
- Migrated Jest preset to `@react-native/jest-preset` and added unit tests for JS API, hooks, and the Expo config plugin.
- Resolved all npm security audit advisories (`0` vulnerabilities in `yarn npm audit --all --recursive`).

## [Unreleased]
### Added
- MP4 faststart support for streaming-friendly video files on both iOS and Android
- iOS: Set `shouldOptimizeForNetworkUse = true` on AVAssetWriter to place moov atom at beginning of file
- Android: Embedded QtFastStart implementation for MP4 optimization without external dependencies

### Fixed
- Videos can now be streamed progressively and processed through FFmpeg streams/pipes without requiring disk access to read metadata
- Improves compatibility with video streaming platforms and progressive playback
- moov atom is now correctly placed at the beginning of MP4 files for optimal streaming performance

## [0.5.0] - 2025-10-30
### Fixed
- #13 remove retroactive for swift 5 error
- Bump nitro modules version

### Added
- Add warning on iOS app group identifier name

## [0.4.8] - 2025-10-20
### Chore
- Bump nitro modules version

## [0.4.7] - 2025-10-06
### Fixed
- Fix expo config plugin issues

## [0.4.3] - 2025-10-05
### Fixed
- Fix expo config plugin problems

## [0.3.10] - 2025-09-25
### Chore
- Bump dependencies (nitro-modules, expo, etc.)

## [0.3.9] - 2025-09-09
### Fixed
- Build regression on iOS

## [0.3.8] - 2025-09-8
### Changes
- Fix #9, privacyinfo naming conflict with other expo config plugins

## [0.3.7] - 2025-08-25
### Changes
- Bump nitro modules to 0.29.3 (latest)
- Fix Gradle Build error

## [0.3.6] - 2025-08-25
### Changes
- Bump nitro modules to 0.29.2 (latest)

## [0.3.5] - 2025-08-25
### Changes
- Bump nitro modules to 0.28.1 (latest)

## [0.3.4] - 2025-08-12
### Changes
- Fix expo plugin typescript
- Allow customizing the screen recorder target name on iOS
- Bump nitro modules to 0.28.0 (latest)

## [0.3.2] - 2025-08-12
### Changes
- Fix expo plugin typescript
- Close #7 - ignore external screen recording property to the useGlobalRecording hook
- Bump nitro modules to 0.27.6 (latest)

## [0.2.8] - 2025-08-02
### Feat
- Allow custom iosBundleIdentifier for BroadcastExtension

## [0.2.7] - 2025-08-02
### Feat
- Rewrite `useGlobalRecording` hook
- Add adjustable `settledTimeMs` to `stopGlobalRecording` function

### Chore
- Update README.md
- Bump react-native-nitro-modules to 0.27.3
- Update keywords on package.json

## [0.1.9] - [0.2.5] - 2025-08-02
### Fix
- Rewrite of app group entitlements file, wasn't applying correctly to the main app

## [0.1.8] - 2025-08-02
### Fix
- Complete rewrite of config plugin to make files link properly on ios
- Successful hack to get stopGlobalRecording work on iOS
- Fix multiple bugs on iOS

## [0.1.6] - 2025-07-31
### Fix
- Attempt #6: Fix build error with expo config plugin

## [0.1.5] - 2025-07-31
### Fix
- Attempt #5: Fix build error with expo config plugin

## [0.1.4] - 2025-07-31
### Fix
- Attempt #4: Fix build error with expo config plugin

## [0.1.3] - 2025-07-31
### Fix
- Attempt #3: Typescript error in expo config plugin

## [0.1.2] - 2025-07-31
### Fix
- Attempt #2: Typescript error in expo config plugin

## [0.1.1] - 2025-07-30
### Fix
- Typescript error in expo config plugin

## [0.1.0] - 2025-07-30
### Added
- Initial release
