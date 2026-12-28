import { type ConfigPlugin, withXcodeProject } from '@expo/config-plugins';
import {
  BROADCAST_EXT_SOURCE_FILES,
  TARGETED_DEVICE_FAMILY,
  DEFAULT_BUNDLE_VERSION,
  DEFAULT_BUNDLE_SHORT_VERSION,
  getBroadcastExtensionBundleIdentifier,
  getBroadcastExtensionTargetName,
  BROADCAST_EXT_ALL_FILES,
} from '../support/iosConstants';
import { type ConfigProps } from '../@types';
import { ScreenRecorderLog } from '../support/ScreenRecorderLog';
import assert from 'assert';

const isRecord = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null;

const getNormalizedString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.replace(/"/g, '') : undefined;

const getRefKey = (ref: unknown): string | undefined => {
  if (typeof ref === 'string') return ref;
  if (isRecord(ref) && typeof ref.value === 'string') return ref.value;
  return undefined;
};

function getMainAppBuildSettings(
  pbx: any,
  extensionTargetName: string
): Record<string, any>[] {
  const objects = pbx?.hash?.project?.objects;
  const nativeTargets = objects?.PBXNativeTarget;
  const configLists = objects?.XCConfigurationList;
  const configs = pbx.pbxXCBuildConfigurationSection?.();

  if (!isRecord(configs)) return [];

  if (isRecord(nativeTargets) && isRecord(configLists)) {
    for (const [key, target] of Object.entries(nativeTargets)) {
      if (key.endsWith('_comment') || !isRecord(target)) continue;
      const productType = getNormalizedString(target.productType);
      if (productType !== 'com.apple.product-type.application') continue;

      const listKey = getRefKey(target.buildConfigurationList);
      const list = listKey ? configLists[listKey] : undefined;
      const buildConfigs = isRecord(list) ? list.buildConfigurations : null;
      if (!Array.isArray(buildConfigs)) continue;

      const settings = buildConfigs
        .map((ref: unknown) => {
          const refKey = getRefKey(ref);
          const cfg = refKey ? configs[refKey] : undefined;
          return isRecord(cfg) && isRecord(cfg.buildSettings)
            ? cfg.buildSettings
            : null;
        })
        .filter((bs): bs is Record<string, any> => bs !== null);

      if (settings.length > 0) return settings;
    }
  }

  const fallback: Record<string, any>[] = [];
  for (const [key, cfg] of Object.entries(configs)) {
    if (key.endsWith('_comment') || !isRecord(cfg)) continue;
    const bs = cfg.buildSettings;
    if (!isRecord(bs) || !bs.PRODUCT_NAME) continue;

    const productName = getNormalizedString(bs.PRODUCT_NAME);
    if (
      productName &&
      (productName === extensionTargetName ||
        productName.includes('Extension') ||
        productName.includes('Widget'))
    ) {
      continue;
    }
    fallback.push(bs);
  }
  return fallback;
}

//───────────────────────────────────────────────────────────────────────────
// Helper: pull DEVELOPMENT_TEAM & IPHONEOS_DEPLOYMENT_TARGET from main app
//───────────────────────────────────────────────────────────────────────────
function getMainAppBuildMetadata(
  pbx: any,
  extensionTargetName: string,
  l: typeof ScreenRecorderLog
): { developmentTeam: string | null; deploymentTarget: string | null } {
  const settingsList = getMainAppBuildSettings(pbx, extensionTargetName);
  let developmentTeam: string | null = null;
  let deploymentTarget: string | null = null;

  for (const bs of settingsList) {
    if (!developmentTeam) {
      const team = getNormalizedString(bs.DEVELOPMENT_TEAM);
      if (team) {
        l.log(`Found DEVELOPMENT_TEAM='${team}' from main app configuration.`);
        developmentTeam = team;
      }
    }
    if (!deploymentTarget) {
      const target = getNormalizedString(bs.IPHONEOS_DEPLOYMENT_TARGET);
      if (target) {
        deploymentTarget = target;
      }
    }
  }

  if (!developmentTeam) {
    l.error(
      'No DEVELOPMENT_TEAM found in main app build settings. Developer will need to manually add Dev Team.'
    );
  }

  return { developmentTeam, deploymentTarget };
}

//───────────────────────────────────────────────────────────────────────────
// Main Expo config-plugin
//───────────────────────────────────────────────────────────────────────────
export const withBroadcastExtensionXcodeProject: ConfigPlugin<ConfigProps> = (
  config,
  props
) => {
  return withXcodeProject(config, (newConfig) => {
    const xcodeProject = newConfig.modResults;
    const extensionTargetName = getBroadcastExtensionTargetName(props);

    const appIdentifier = newConfig.ios?.bundleIdentifier;
    assert(appIdentifier, "Missing 'ios.bundleIdentifier' in app config");

    const bundleIdentifier = getBroadcastExtensionBundleIdentifier(
      appIdentifier,
      props
    );

    /* ------------------------------------------------------------------ */
    /* 0. Resolve DEVELOPMENT_TEAM & IPHONEOS_DEPLOYMENT_TARGET           */
    /* ------------------------------------------------------------------ */
    const { developmentTeam: detectedDevTeam, deploymentTarget } =
      getMainAppBuildMetadata(
        xcodeProject,
        extensionTargetName,
        ScreenRecorderLog
      );
    const devTeam = detectedDevTeam ?? newConfig.ios?.appleTeamId ?? undefined;

    /* ------------------------------------------------------------------ */
    /* 1. Bail out early if target/group already exist                    */
    /* ------------------------------------------------------------------ */
    const existingTarget = xcodeProject.pbxTargetByName(extensionTargetName);
    if (existingTarget) {
      ScreenRecorderLog.log(
        `${extensionTargetName} already exists in project. Skipping…`
      );
      return newConfig;
    }

    const existingGroups = xcodeProject.hash.project.objects.PBXGroup;
    const groupExists =
      isRecord(existingGroups) &&
      Object.entries(existingGroups).some(
        ([key, group]) =>
          !key.endsWith('_comment') &&
          isRecord(group) &&
          getNormalizedString(group.name) === extensionTargetName
      );
    if (groupExists) {
      ScreenRecorderLog.log(
        `${extensionTargetName} group already exists in project. Skipping…`
      );
      return newConfig;
    }

    /* ------------------------------------------------------------------ */
    /* 2. Create target, group & build phases (COMBINED APPROACH)        */
    /* ------------------------------------------------------------------ */
    const pbx = xcodeProject;
    // 2.1 Create PBXGroup for the extension (OneSignal style - single group creation)
    const extGroup = pbx.addPbxGroup(
      BROADCAST_EXT_ALL_FILES,
      extensionTargetName,
      extensionTargetName
    );

    // 2.2 Add the new PBXGroup to the root mainGroup
    const mainGroupKey = pbx.getFirstProject?.()?.firstProject?.mainGroup;
    if (mainGroupKey) {
      pbx.addToPbxGroup(extGroup.uuid, mainGroupKey);
    } else {
      const groups = pbx.hash.project.objects.PBXGroup;
      Object.keys(groups).forEach(function (key) {
        if (
          !key.endsWith('_comment') &&
          typeof groups[key] === 'object' &&
          groups[key] !== null &&
          groups[key].name === undefined &&
          groups[key].path === undefined
        ) {
          pbx.addToPbxGroup(extGroup.uuid, key);
        }
      });
    }

    // 2.3 WORK AROUND for addTarget BUG (from OneSignal)
    // Xcode projects don't contain these if there is only one target
    const projObjects = pbx.hash.project.objects;
    projObjects.PBXTargetDependency = projObjects.PBXTargetDependency || {};
    projObjects.PBXContainerItemProxy = projObjects.PBXContainerItemProxy || {};

    // 2.4 Create native target
    const target = pbx.addTarget(
      extensionTargetName,
      'app_extension',
      extensionTargetName
    );

    // 2.5 Add build phases to the new target (OneSignal approach)
    pbx.addBuildPhase(
      BROADCAST_EXT_SOURCE_FILES, // Add source files directly to the build phase
      'PBXSourcesBuildPhase',
      'Sources',
      target.uuid
    );
    pbx.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    pbx.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

    // 2.6 Link ReplayKit
    pbx.addFramework('ReplayKit.framework', {
      target: target.uuid,
      sourceTree: 'SDKROOT',
      link: true,
    });

    /* ------------------------------------------------------------------ */
    /* 3. Build-settings tweaks                                           */
    /* ------------------------------------------------------------------ */
    const configurations = xcodeProject.pbxXCBuildConfigurationSection();
    const targetConfigKeys = new Set<string>();
    const targetConfigListKey = getRefKey(
      target?.pbxNativeTarget?.buildConfigurationList
    );
    const configList = targetConfigListKey
      ? projObjects.XCConfigurationList?.[targetConfigListKey]
      : undefined;
    if (isRecord(configList) && Array.isArray(configList.buildConfigurations)) {
      for (const ref of configList.buildConfigurations) {
        const refKey = getRefKey(ref);
        if (refKey) targetConfigKeys.add(refKey);
      }
    }

    for (const [key, cfg] of Object.entries(configurations)) {
      if (key.endsWith('_comment') || !isRecord(cfg)) continue;
      const b = cfg.buildSettings;
      if (!isRecord(b)) continue;
      const matchesTarget =
        targetConfigKeys.size > 0
          ? targetConfigKeys.has(key)
          : getNormalizedString(b.PRODUCT_NAME) === extensionTargetName;
      if (matchesTarget) {
        b.CLANG_ENABLE_MODULES = 'YES';
        b.INFOPLIST_FILE = `"${extensionTargetName}/BroadcastExtension-Info.plist"`;
        b.CODE_SIGN_ENTITLEMENTS = `"${extensionTargetName}/BroadcastExtension.entitlements"`;
        b.CODE_SIGN_STYLE = 'Automatic';
        b.CURRENT_PROJECT_VERSION =
          newConfig.ios?.buildNumber ?? DEFAULT_BUNDLE_VERSION;
        b.MARKETING_VERSION = newConfig.version ?? DEFAULT_BUNDLE_SHORT_VERSION;
        b.PRODUCT_BUNDLE_IDENTIFIER = `"${bundleIdentifier}"`;
        b.SWIFT_VERSION = '5.0';
        b.SWIFT_EMIT_LOC_STRINGS = 'YES';
        b.SWIFT_OBJC_BRIDGING_HEADER = `"${extensionTargetName}/BroadcastExtension-Bridging-Header.h"`;
        b.HEADER_SEARCH_PATHS = [
          '"$(inherited)"',
          `"$(SRCROOT)/${extensionTargetName}"`,
        ];
        b.TARGETED_DEVICE_FAMILY = TARGETED_DEVICE_FAMILY;
        if (deploymentTarget) b.IPHONEOS_DEPLOYMENT_TARGET = deploymentTarget;
        if (devTeam) b.DEVELOPMENT_TEAM = devTeam;
      }
    }

    /* ------------------------------------------------------------------ */
    /* 4. Apply DevelopmentTeam to both targets                           */
    /* ------------------------------------------------------------------ */
    if (devTeam) {
      xcodeProject.addTargetAttribute('DevelopmentTeam', devTeam);
      const broadcastTarget = xcodeProject.pbxTargetByName(extensionTargetName);
      xcodeProject.addTargetAttribute(
        'DevelopmentTeam',
        devTeam,
        broadcastTarget
      );
    }

    ScreenRecorderLog.log(
      `Successfully created ${extensionTargetName} target with files`
    );
    return newConfig;
  });
};
