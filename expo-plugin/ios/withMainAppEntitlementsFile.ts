import { type ConfigPlugin, withXcodeProject } from '@expo/config-plugins';
import { type ConfigProps } from '../@types';
import { ScreenRecorderLog } from '../support/ScreenRecorderLog';
import { getBroadcastExtensionTargetName } from '../support/iosConstants';

const getNormalizedString = (value: unknown): string | undefined => {
  return typeof value === 'string' ? value.replace(/"/g, '') : undefined;
};

const isRecord = (value: unknown): value is Record<string, any> => {
  return typeof value === 'object' && value !== null;
};

const getChildReferenceKey = (child: unknown): string | undefined => {
  if (typeof child === 'string') {
    return child;
  }

  if (!isRecord(child)) {
    return undefined;
  }

  return typeof child.value === 'string' ? child.value : undefined;
};

const getMainAppBuildConfigurations = (xcodeProject: any): any[] => {
  const objects = xcodeProject?.hash?.project?.objects;
  const nativeTargets = objects?.PBXNativeTarget;
  const configLists = objects?.XCConfigurationList;
  const allConfigs = xcodeProject.pbxXCBuildConfigurationSection?.();

  if (!isRecord(allConfigs)) {
    return [];
  }

  if (isRecord(nativeTargets) && isRecord(configLists)) {
    for (const [key, target] of Object.entries(nativeTargets)) {
      if (key.endsWith('_comment') || !isRecord(target)) continue;
      const productType = getNormalizedString(target.productType);
      if (productType !== 'com.apple.product-type.application') continue;

      const configListKey = getChildReferenceKey(target.buildConfigurationList);
      const configList = configListKey ? configLists[configListKey] : undefined;
      const buildConfigs = isRecord(configList)
        ? configList.buildConfigurations
        : undefined;
      if (!Array.isArray(buildConfigs)) continue;

      const resolved = buildConfigs
        .map((ref: unknown) => {
          const refKey = getChildReferenceKey(ref);
          return refKey ? allConfigs[refKey] : undefined;
        })
        .filter((cfg: unknown) => isRecord(cfg) && isRecord(cfg.buildSettings));

      if (resolved.length > 0) {
        return resolved;
      }
    }
  }

  return Object.entries(allConfigs)
    .filter(
      ([key, cfg]) =>
        !key.endsWith('_comment') &&
        isRecord(cfg) &&
        isRecord(cfg.buildSettings)
    )
    .map(([, cfg]) => cfg);
};

const getMainAppEntitlementsPath = (
  xcodeProject: any,
  fallbackGroupName: string,
  fallbackEntitlementsFileName: string,
  extensionTargetName: string
): string => {
  const configurations = getMainAppBuildConfigurations(xcodeProject);

  for (const config of configurations) {
    const buildSettings = config.buildSettings;
    if (!isRecord(buildSettings)) {
      continue;
    }

    const productName = getNormalizedString(buildSettings.PRODUCT_NAME);
    const isExtensionProduct =
      !!productName &&
      (productName === extensionTargetName ||
        productName.includes('Extension') ||
        productName.includes('Widget'));

    if (isExtensionProduct) {
      continue;
    }

    const codeSignEntitlements = getNormalizedString(
      buildSettings.CODE_SIGN_ENTITLEMENTS
    );

    if (
      codeSignEntitlements &&
      !codeSignEntitlements.includes('BroadcastExtension.entitlements')
    ) {
      return codeSignEntitlements;
    }
  }

  return `${fallbackGroupName}/${fallbackEntitlementsFileName}`;
};

/**
 * Add the main app's entitlements file to the Xcode project navigator
 * This ensures the .entitlements file is visible in Xcode's file tree
 */
export const withMainAppEntitlementsFile: ConfigPlugin<ConfigProps> = (
  config,
  props = {}
) => {
  return withXcodeProject(config, (newConfig) => {
    const xcodeProject = newConfig.modResults;
    const objects = xcodeProject?.hash?.project?.objects;
    const files = objects?.PBXFileReference;
    const groups = objects?.PBXGroup;

    if (!isRecord(files) || !isRecord(groups)) {
      ScreenRecorderLog.log(
        'Xcode project PBXFileReference or PBXGroup missing. Skipping entitlements file addition.'
      );
      return newConfig;
    }

    const projectName =
      newConfig.modRequest?.projectName ?? newConfig.name ?? '';
    const extensionTargetName = getBroadcastExtensionTargetName(props);
    let mainAppGroupKey: string | null = null;
    let mainAppGroupName: string | null = null;
    let mainAppGroupPath: string | null = null;

    ScreenRecorderLog.log('Available groups:');
    for (const [key, group] of Object.entries(groups)) {
      if (!key.endsWith('_comment') && isRecord(group) && group.name) {
        ScreenRecorderLog.log(`  - ${group.name} (key: ${key})`);
      }
    }

    const normalizedProjectName = projectName.replace(/\s/g, '');
    const configDisplayName = newConfig.name ?? '';
    const normalizedDisplayName = configDisplayName.replace(/\s/g, '');
    const searchNames = Array.from(
      new Set(
        [
          projectName,
          normalizedProjectName,
          `${projectName}/`,
          `${normalizedProjectName}/`,
          configDisplayName,
          normalizedDisplayName,
        ].filter(Boolean)
      )
    );

    for (const searchName of searchNames) {
      for (const [key, group] of Object.entries(groups)) {
        if (key.endsWith('_comment') || !isRecord(group)) continue;
        const groupName = getNormalizedString(group.name);
        const groupPath = getNormalizedString(group.path);
        const hasMatchedGroup =
          groupName === searchName || groupPath === searchName;

        if (hasMatchedGroup) {
          mainAppGroupKey = key;
          mainAppGroupName = groupPath ?? groupName ?? null;
          mainAppGroupPath = groupPath ?? null;
          ScreenRecorderLog.log(
            `Found main app group with name: ${searchName}`
          );
          break;
        }
      }
      if (mainAppGroupKey) break;
    }

    // If still not found, try to find the group that contains AppDelegate or main source files
    if (!mainAppGroupKey) {
      ScreenRecorderLog.log(
        'Trying to find main app group by looking for AppDelegate...'
      );

      for (const [key, group] of Object.entries(groups)) {
        if (key.endsWith('_comment') || !isRecord(group)) continue;
        if (!Array.isArray(group.children)) continue;

        const hasMainAppFiles = group.children.some((childKey: unknown) => {
          const childReferenceKey = getChildReferenceKey(childKey);
          if (!childReferenceKey) {
            return false;
          }

          const file = files[childReferenceKey];
          if (!isRecord(file)) {
            return false;
          }

          const filePath = getNormalizedString(file.path);
          const fileName = getNormalizedString(file.name);

          return (
            !!filePath?.includes('AppDelegate') ||
            !!filePath?.includes('Info.plist') ||
            !!fileName?.includes('AppDelegate')
          );
        });

        if (hasMainAppFiles) {
          mainAppGroupKey = key;
          const groupName = getNormalizedString(group.name);
          const groupPath = getNormalizedString(group.path);
          mainAppGroupName = groupPath ?? groupName ?? null;
          mainAppGroupPath = groupPath ?? null;
          ScreenRecorderLog.log(
            `Found main app group by AppDelegate: ${group.name || 'unnamed'}`
          );
          break;
        }
      }
    }

    if (!mainAppGroupKey) {
      ScreenRecorderLog.log(
        `Could not find main app group for ${projectName}. Available groups logged above.`
      );
      return newConfig;
    }

    const resolvedMainAppGroupName =
      mainAppGroupName ?? normalizedProjectName ?? normalizedDisplayName;
    const entitlementsFileName = `${resolvedMainAppGroupName}.entitlements`;
    const entitlementsPath = getMainAppEntitlementsPath(
      xcodeProject,
      resolvedMainAppGroupName,
      entitlementsFileName,
      extensionTargetName
    );
    const resolvedEntitlementsFileName =
      entitlementsPath.split('/').pop() ?? entitlementsFileName;

    const entitlementsFileExists = Object.entries(files).some(([key, file]) => {
      if (key.endsWith('_comment') || !isRecord(file)) return false;
      const filePath = getNormalizedString(file.path);
      const fileName = getNormalizedString(file.name);

      return (
        filePath === entitlementsPath ||
        filePath === resolvedEntitlementsFileName ||
        fileName === resolvedEntitlementsFileName
      );
    });

    if (entitlementsFileExists) {
      ScreenRecorderLog.log(
        `${resolvedEntitlementsFileName} already exists in project. Skipping...`
      );
      return newConfig;
    }

    // If the group already sets a `path` (e.g. `MyApp`), avoid doubling it (`MyApp/MyApp/...`).
    const groupPrefix = mainAppGroupPath
      ? `${mainAppGroupPath.replace(/\/$/, '')}/`
      : null;
    const fileRefPath =
      groupPrefix && entitlementsPath.startsWith(groupPrefix)
        ? entitlementsPath.slice(groupPrefix.length)
        : entitlementsPath;

    try {
      const fileRef = xcodeProject.addFile(fileRefPath, mainAppGroupKey, {
        lastKnownFileType: 'text.plist.entitlements',
        defaultEncoding: 4,
        target: undefined,
      });

      if (fileRef) {
        ScreenRecorderLog.log(
          `Successfully added ${resolvedEntitlementsFileName} to Xcode project navigator`
        );
      }
    } catch (error) {
      ScreenRecorderLog.log(
        `Error adding entitlements file to project: ${error}`
      );
    }

    return newConfig;
  });
};
