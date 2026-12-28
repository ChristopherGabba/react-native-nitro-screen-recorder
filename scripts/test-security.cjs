const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');

const rootRequire = createRequire(
  path.resolve(__dirname, '..', 'package.json')
);
const exampleRequire = createRequire(
  path.resolve(__dirname, '..', 'example', 'package.json')
);

test('root: Xcode 4 UUID generation works without vulnerable uuid dependency', () => {
  const xcode = rootRequire('xcode');
  const project = xcode.project('/tmp/security-test.pbxproj');
  project.allUuids = () => [];
  assert.match(project.generateUuid(), /^[A-F0-9]{24}$/);
});

test('example: Metro 0.88+ no longer depends on vulnerable image-size 1.x', () => {
  const metroPkg = exampleRequire('metro/package.json');
  assert.equal(metroPkg.dependencies?.['image-size'], undefined);
});

test('root: react-native-builder-bob uses patched glob >= 14.0.6', () => {
  const bobRequire = createRequire(
    rootRequire.resolve('react-native-builder-bob/package.json')
  );
  const globPkg = bobRequire('glob/package.json');
  const [major, minor, patch] = globPkg.version.split('.').map(Number);
  assert.ok(
    major > 14 || (major === 14 && (minor > 0 || patch >= 6)),
    `Expected glob >= 14.0.6, got ${globPkg.version}`
  );
});

test('example: @expo/fingerprint uses patched minimatch >= 11.0.8 and matches paths cleanly', () => {
  const fpRequire = createRequire(
    exampleRequire.resolve('@expo/fingerprint/package.json')
  );
  const mmPkg = fpRequire('minimatch/package.json');
  const [major, minor, patch] = mmPkg.version.split('.').map(Number);
  assert.ok(
    major > 11 || (major === 11 && (minor > 0 || patch >= 8)),
    `Expected minimatch >= 11.0.8, got ${mmPkg.version}`
  );

  const { isIgnoredPath } = exampleRequire('@expo/fingerprint/build/utils/Path');
  assert.equal(isIgnoredPath('ios/build/output.app', ['ios/build/**']), true);
  assert.equal(isIgnoredPath('ios/AppDelegate.swift', ['ios/build/**']), false);
});
