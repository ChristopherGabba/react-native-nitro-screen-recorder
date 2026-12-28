import fs from 'fs';
import os from 'os';
import path from 'path';
import { validatePluginProps } from '../support/validatePluginProps';
import { ScreenRecorderLog } from '../support/ScreenRecorderLog';
import { updatePodfile } from '../support/updatePodfile';
import getEasManagedCredentialsConfigExtra from '../eas/getEasManagedCredentials';
import withScreenRecorder from '../withScreenRecorder';
import { withMainAppEntitlementsFile } from '../ios/withMainAppEntitlementsFile';
import { withAndroidScreenRecording } from '../android/withAndroidScreenRecording';

describe('validatePluginProps', () => {
  it('accepts valid props including disableExperimental (#29)', () => {
    expect(() =>
      validatePluginProps({
        enableCameraPermission: true,
        enableMicrophonePermission: false,
        disableExperimental: true,
        showPluginLogs: false,
        iosBroadcastExtensionTargetName: 'ScreenRecorder',
        iosAppGroupIdentifier: 'group.com.example.app.screenrecorder',
        iosExtensionBundleIdentifier: 'com.example.app.ScreenRecorder',
      })
    ).not.toThrow();
  });

  it('rejects invalid disableExperimental type', () => {
    expect(() =>
      validatePluginProps({ disableExperimental: 'yes' as any })
    ).toThrow("'disableExperimental' must be a boolean");
  });

  it('rejects unknown properties', () => {
    expect(() => validatePluginProps({ unknownProp: true } as any)).toThrow(
      'invalid property "unknownProp"'
    );
  });

  it('rejects invalid iosBroadcastExtensionTargetName and iosAppGroupIdentifier', () => {
    expect(() =>
      validatePluginProps({ iosBroadcastExtensionTargetName: 'My Extension' })
    ).toThrow('cannot have spaces');
    expect(() =>
      validatePluginProps({ iosBroadcastExtensionTargetName: 123 as any })
    ).toThrow('must be a non-empty string');
    expect(() =>
      validatePluginProps({ iosAppGroupIdentifier: 'com.example.app' })
    ).toThrow('must start with group');
  });
});

describe('ScreenRecorderLog', () => {
  it('suppresses info logs unless enabled via showPluginLogs', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    ScreenRecorderLog.setEnabled(false);
    ScreenRecorderLog.log('hidden message');
    expect(logSpy).not.toHaveBeenCalled();

    ScreenRecorderLog.setEnabled(true);
    ScreenRecorderLog.log('visible message');
    expect(logSpy).toHaveBeenCalledTimes(1);

    ScreenRecorderLog.setEnabled(false);
    logSpy.mockRestore();
  });
});

describe('withScreenRecorder (#29 disableExperimental)', () => {
  it('skips iOS broadcast extension mods when disableExperimental is true', () => {
    const result = withScreenRecorder(
      {
        name: 'TestApp',
        slug: 'test-app',
        ios: { bundleIdentifier: 'com.example.testapp' },
        _internal: { projectRoot: '/tmp/test-app' },
      } as any,
      {
        disableExperimental: true,
        enableCameraPermission: true,
      }
    );

    expect(result.ios?.infoPlist?.NSCameraUsageDescription).toBeDefined();
    expect(
      result.ios?.infoPlist?.BroadcastExtensionAppGroupIdentifier
    ).toBeUndefined();
    expect(result.extra?.eas?.build?.experimental?.ios).toBeUndefined();
    expect((result as any).mods?.ios).toBeUndefined();
    expect((result as any).mods?.android).toBeDefined();
  });

  it('configures iOS broadcast extension mods when disableExperimental is false', () => {
    const result = withScreenRecorder(
      {
        name: 'TestApp',
        slug: 'test-app',
        ios: { bundleIdentifier: 'com.example.testapp' },
        _internal: { projectRoot: '/tmp/test-app' },
      } as any,
      {
        disableExperimental: false,
      }
    );

    expect(
      result.extra?.eas?.build?.experimental?.ios?.appExtensions
    ).toHaveLength(1);
    expect((result as any).mods?.ios).toBeDefined();
  });
});

describe('getEasManagedCredentialsConfigExtra', () => {
  it('deduplicates repeated runs for the same extension target', () => {
    const baseConfig: any = {
      name: 'TestApp',
      slug: 'test-app',
      ios: { bundleIdentifier: 'com.example.testapp' },
    };
    const props = { iosBroadcastExtensionTargetName: 'ScreenRecorder' };

    const firstExtra = getEasManagedCredentialsConfigExtra(baseConfig, props);
    const secondExtra = getEasManagedCredentialsConfigExtra(
      { ...baseConfig, extra: firstExtra },
      props
    );

    expect(secondExtra.eas.build.experimental.ios.appExtensions).toEqual([
      {
        targetName: 'ScreenRecorder',
        bundleIdentifier: 'com.example.testapp.ScreenRecorder',
        entitlements: {
          'com.apple.security.application-groups': [
            'group.com.example.testapp.screen-recorder',
          ],
        },
      },
    ]);
  });
});

describe('updatePodfile', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nitro-podfile-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('inserts extension target cleanly even when app name contains target name and Podfile has nested blocks', async () => {
    const podfilePath = path.join(tmpDir, 'Podfile');
    const initialPodfile = [
      "target 'NitroScreenRecorderExample' do",
      '  use_expo_modules!',
      '  post_install do |installer|',
      '    react_native_post_install(installer)',
      '  end',
      'end',
      '',
    ].join('\n');
    fs.writeFileSync(podfilePath, initialPodfile, 'utf8');

    await updatePodfile(tmpDir, {
      iosBroadcastExtensionTargetName: 'ScreenRecorder',
    });
    const afterFirst = fs.readFileSync(podfilePath, 'utf8');
    expect(afterFirst).toContain("target 'ScreenRecorder' do");
    // Ensure the main app target block was not corrupted
    expect(afterFirst.startsWith(initialPodfile)).toBe(true);

    // Running a second time is a no-op
    await updatePodfile(tmpDir, {
      iosBroadcastExtensionTargetName: 'ScreenRecorder',
    });
    const afterSecond = fs.readFileSync(podfilePath, 'utf8');
    expect(afterSecond).toBe(afterFirst);
  });
});

describe('withMainAppEntitlementsFile (#17 & custom extension target names)', () => {
  it('handles *_comment entries and picks main app entitlements rather than ScreenRecorder extension entitlements', async () => {
    const addFile = jest.fn(() => ({ uuid: 'NEW_REF' }));
    const mockXcodeProject = {
      hash: {
        project: {
          objects: {
            PBXNativeTarget: {
              MAIN_TARGET: {
                productType: '"com.apple.product-type.application"',
                buildConfigurationList: 'MAIN_LIST',
              },
              MAIN_TARGET_comment: 'MyApp',
              EXT_TARGET: {
                productType: '"com.apple.product-type.app-extension"',
                buildConfigurationList: 'EXT_LIST',
              },
            },
            XCConfigurationList: {
              MAIN_LIST: {
                buildConfigurations: [
                  { value: 'MAIN_DEBUG', comment: 'Debug' },
                ],
              },
              EXT_LIST: {
                buildConfigurations: [{ value: 'EXT_DEBUG', comment: 'Debug' }],
              },
            },
            PBXFileReference: {
              APP_DELEGATE: {
                path: 'MyApp/AppDelegate.swift',
                name: 'AppDelegate.swift',
              },
              APP_DELEGATE_comment: 'AppDelegate.swift',
            },
            PBXGroup: {
              MAIN_GROUP: {
                name: 'MyApp',
                children: [
                  { value: 'APP_DELEGATE', comment: 'AppDelegate.swift' },
                ],
              },
              MAIN_GROUP_comment: 'MyApp',
            },
          },
        },
      },
      pbxXCBuildConfigurationSection: () => ({
        EXT_DEBUG: {
          buildSettings: {
            PRODUCT_NAME: '"ScreenRecorder"',
            CODE_SIGN_ENTITLEMENTS:
              '"ScreenRecorder/BroadcastExtension.entitlements"',
          },
        },
        EXT_DEBUG_comment: 'Debug',
        MAIN_DEBUG: {
          buildSettings: {
            PRODUCT_NAME: '"MyApp"',
            CODE_SIGN_ENTITLEMENTS: '"MyApp/MyApp.entitlements"',
          },
        },
        MAIN_DEBUG_comment: 'Debug',
      }),
      addFile,
    };

    const config: any = withMainAppEntitlementsFile(
      {
        name: 'My Fancy App Name',
        slug: 'my-app',
        ios: { bundleIdentifier: 'com.example.myapp' },
      } as any,
      { iosBroadcastExtensionTargetName: 'ScreenRecorder' }
    );

    const modAction = config.mods.ios.xcodeproj;
    await modAction({
      ...config,
      modResults: mockXcodeProject,
      modRequest: { projectName: 'MyApp' },
    });

    expect(addFile).toHaveBeenCalledWith(
      'MyApp/MyApp.entitlements',
      'MAIN_GROUP',
      expect.objectContaining({
        lastKnownFileType: 'text.plist.entitlements',
      })
    );
  });
});

describe('withAndroidScreenRecording', () => {
  it('sets mediaProjection|microphone foregroundServiceType when mic is enabled and omits microphone when disabled', async () => {
    const runManifestMod = async (enableMicrophonePermission?: boolean) => {
      const config: any = withAndroidScreenRecording(
        { name: 'TestApp', slug: 'test-app' } as any,
        { enableMicrophonePermission }
      );
      const manifestMod = config.mods.android.manifest;
      const result = await manifestMod({
        ...config,
        modResults: { manifest: { application: [{}] } },
      });
      return result.modResults.manifest.application[0].service[0].$;
    };

    expect((await runManifestMod(true))['android:foregroundServiceType']).toBe(
      'mediaProjection|microphone'
    );
    expect((await runManifestMod(false))['android:foregroundServiceType']).toBe(
      'mediaProjection'
    );
  });

  it('injects NitroScreenRecorder.handleActivityResult into Kotlin MainActivity with existing if-block in onActivityResult', async () => {
    const config: any = withAndroidScreenRecording(
      { name: 'TestApp', slug: 'test-app' } as any,
      {}
    );
    const mainActivityMod = config.mods.android.mainActivity;
    const kotlinSource = [
      'package com.example.app',
      'import com.facebook.react.ReactActivity',
      '',
      'class MainActivity : ReactActivity() {',
      '  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {',
      '    super.onActivityResult(requestCode, resultCode, data)',
      '    if (requestCode == 1) {',
      '      return',
      '    }',
      '  }',
      '}',
      '',
    ].join('\n');

    const result = await mainActivityMod({
      ...config,
      modResults: { contents: kotlinSource },
    });

    const out: string = result.modResults.contents;
    expect(out).toContain(
      'import com.margelo.nitro.nitroscreenrecorder.NitroScreenRecorder'
    );
    expect(out).toContain(
      'NitroScreenRecorder.handleActivityResult(requestCode, resultCode, data)'
    );
    // Ensure the handler was injected before the existing `if (requestCode == 1)` block, not inside it
    expect(
      out.indexOf('NitroScreenRecorder.handleActivityResult')
    ).toBeLessThan(out.indexOf('if (requestCode == 1)'));
  });
});
