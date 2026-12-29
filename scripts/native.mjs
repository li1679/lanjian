import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../store/', import.meta.url));
const abis = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];
const build = spawnSync('cargo', [
  'ndk', '-P', '28', ...abis.flatMap(abi => ['-t', abi]),
  '-o', '../android/app/src/main/jniLibs', 'build', '--locked', '--release',
], { cwd: root, stdio: 'inherit' });
if (build.error) throw build.error;
process.exitCode = build.status ?? 1;
