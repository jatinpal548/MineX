// Local release APK build (no EAS account needed). Output:
//   apps/mobile/android/app/build/outputs/apk/release/app-release.apk
// EXPO_NO_METRO_WORKSPACE_ROOT=1 makes Metro resolve the entry from this app, not the monorepo root.
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const androidDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android');
const env = { ...process.env, EXPO_NO_METRO_WORKSPACE_ROOT: '1', NODE_ENV: 'production' };
env.ANDROID_HOME ||= path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'Android', 'Sdk');
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const r = spawnSync(`"${gradlew}"`, ['assembleRelease', '--console=plain'], { cwd: androidDir, env, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
