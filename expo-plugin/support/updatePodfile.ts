// updatePodfile.ts
import fs from 'fs';
import {
  getBroadcastExtensionPodfileSnippet,
  getBroadcastExtensionTargetName,
} from './iosConstants';
import { ScreenRecorderLog } from './ScreenRecorderLog';
import { FileManager } from './FileManager';
import type { ConfigProps } from '../@types';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function updatePodfile(iosPath: string, props: ConfigProps) {
  const podfilePath = `${iosPath}/Podfile`;
  let podfile = await FileManager.readFile(podfilePath);
  const targetName = getBroadcastExtensionTargetName(props);

  // Match an exact `target '<targetName>' do` declaration rather than a substring,
  // so an app name like `NitroScreenRecorderExample` doesn't collide with `ScreenRecorder`.
  const existingTargetRegex = new RegExp(
    `^\\s*target\\s+['"]${escapeRegExp(targetName)}['"]\\s+do\\b`,
    'm'
  );
  if (existingTargetRegex.test(podfile)) {
    ScreenRecorderLog.log('Extension target already in Podfile. Skipping…');
    return;
  }

  const snippet = getBroadcastExtensionPodfileSnippet(props).trim();
  const separator = podfile.endsWith('\n') ? '\n' : '\n\n';
  podfile = `${podfile}${separator}${snippet}\n`;

  await fs.promises.writeFile(podfilePath, podfile, 'utf8');
  ScreenRecorderLog.log(`Inserted ${targetName} target into Podfile.`);
}
