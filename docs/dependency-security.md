# Dependency security fixes — December 28, 2026

The repository was checked with `yarn npm audit --all --recursive` and updated
across both workspaces (root library + `example`) as well as the example Ruby
bundle (`example/Gemfile` / `example/Gemfile.lock`).

## Updates

- Upgraded the core stack to **Expo SDK 58 (`58.1.5`)**, **React Native `0.88.2`**,
  **React `19.3.0`**, **Nitro Modules / Nitrogen `0.37.2`**, and
  **`@expo/config-plugins ~58.0.15`**.
  - Metro `0.88.2` removed `image-size` completely, eliminating
    [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) and
    [GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) so
    the local Yarn patch in `.yarn/patches/` is no longer needed and has been
    removed.
  - `@expo/config-plugins ~58.0.15` upgraded to `xcode ^4.0.0` (which drops
    `uuid`), removing the `xcode/uuid` resolution.
- Upgraded `release-it` (`^21.3.0`), `@release-it/conventional-changelog`
  (`^12.0.2`), `conventional-changelog-angular` (`^9.4.3`), `commitlint`
  (`^21.3.0`), `turbo` (`^2.11.17`), `react-native-builder-bob` (`^0.44.2`),
  `@react-native-community/cli` (`21.1.2`), `eslint` (`^9.39.5`), `prettier`
  (`^3.10.3`), `typescript` (`^5.9.3`), and added `@react-native/jest-preset`
  (`0.88.2`) for RN 0.88 Jest compatibility.
  - `release-it 21` uses `undici 7.x`, removing the `release-it/undici`
    resolution.
  - `.nvmrc` updated to `v24.15.0` and `example/package.json` `engines.node` to
    `>=22.22.2` to satisfy RN 0.88 / Expo 58 / bob / release-it requirements.
- Refreshed `yarn.lock` so transitive dependencies (`body-parser`, `compression`,
  `cross-spawn`, `fast-uri`, `fast-xml-parser`, `ip-address`, `joi`,
  `launch-editor`, `node-gyp`/`tar`, `qs`, `shell-quote`, `terser`, `ws`, `zod`)
  resolve to patched versions within their declared ranges.
- Added two scoped Yarn resolutions for transitive major-version security fixes:
  - `react-native-builder-bob/glob`: `^14.0.9`
    ([GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c))
  - `@expo/fingerprint/minimatch`: `^11.0.28`
    ([GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4))
- Updated `example/Gemfile` and `example/Gemfile.lock`: removed the obsolete
  `xcodeproj < 1.26.0` cap and updated to `cocoapods 1.17.0`, `xcodeproj 1.28.1`,
  `activesupport 7.2.4`, `rexml 3.5.3`, `addressable 2.10.0`, `json 3.3.2`,
  `ffi 1.17.4`, and `concurrent-ruby 1.3.8`.

## Verification

```sh
yarn install --immutable
yarn npm audit --all --recursive
yarn test:security
yarn test
yarn typecheck
yarn lint
yarn prepare
```

`yarn npm audit --all --recursive` reports **0 vulnerabilities** (`No audit suggestions`).
