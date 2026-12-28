import type { ConfigProps } from '../@types';
import {
  getAppGroup,
  getBroadcastExtensionBundleIdentifier,
  getBroadcastExtensionTargetName,
} from '../support/iosConstants';
import type { ExpoConfig } from '@expo/config-types';
import assert from 'assert';

export default function getEasManagedCredentialsConfigExtra(
  config: ExpoConfig,
  props: ConfigProps
): { [k: string]: any } {
  const needsMainBundleId =
    !props.iosExtensionBundleIdentifier || !props.iosAppGroupIdentifier;
  if (needsMainBundleId) {
    assert(
      config.ios?.bundleIdentifier,
      "Missing 'ios.bundleIdentifier' in app config"
    );
  }

  const mainBundleId = config.ios?.bundleIdentifier ?? '';
  const extensionTargetName = getBroadcastExtensionTargetName(props);
  const bundleIdentifier = getBroadcastExtensionBundleIdentifier(
    mainBundleId,
    props
  );
  const appGroup = getAppGroup(mainBundleId, props);

  const existingExtensions: any[] =
    config.extra?.eas?.build?.experimental?.ios?.appExtensions ?? [];
  const nextEntry = {
    targetName: extensionTargetName,
    bundleIdentifier,
    entitlements: {
      'com.apple.security.application-groups': [appGroup],
    },
  };
  const filteredExtensions = existingExtensions.filter(
    (ext) =>
      ext?.targetName !== extensionTargetName &&
      ext?.bundleIdentifier !== bundleIdentifier
  );

  return {
    ...config.extra,
    eas: {
      ...config.extra?.eas,
      build: {
        ...config.extra?.eas?.build,
        experimental: {
          ...config.extra?.eas?.build?.experimental,
          ios: {
            ...config.extra?.eas?.build?.experimental?.ios,
            appExtensions: [...filteredExtensions, nextEntry],
          },
        },
      },
    },
  };
}
