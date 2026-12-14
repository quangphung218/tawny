import { execSync } from 'node:child_process';
import path from 'node:path';

/* Bộ QA chỉ chạy bản desktop: dựng dist/ (renderer) và dist-electron/ (tiến trình chính) một lần trước mọi spec. */
export default function globalSetup() {
  const root = path.resolve(import.meta.dirname, '../../..');
  execSync('npm run build', { cwd: root, stdio: 'inherit' });
  execSync('node node_modules/typescript/bin/tsc -p electron', { cwd: root, stdio: 'inherit' });
}
