// Сборка и публикация dist/ в отдельный репозиторий сайта (publishRepo в my/config.json).
// Запуск: npm run deploy

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';

const my = existsSync('my') ? 'my' : 'starter';
let cfg = {};
try { cfg = JSON.parse(readFileSync(`${my}/config.json`, 'utf8')); } catch {}
const win = process.platform === 'win32';
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', shell: win }).status;

if (!cfg.publishRepo) {
  console.log(`Не задан publishRepo в ${my}/config.json.`);
  console.log('Укажите адрес репозитория сайта, например: "publishRepo": "https://github.com/ЛОГИН/ЛОГИН.github.io.git"');
  process.exit(1);
}
if (cfg.imagesBase && !process.argv.includes('--yes')) {
  console.log(`Картинки берутся с ${cfg.imagesBase}`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('Они уже загружены в хранилище? (yes/no): ')).trim().toLowerCase();
  rl.close();
  if (!['yes', 'y', 'да', 'д'].includes(answer)) {
    console.log('Сначала: bash scripts/upload-images-s3.sh');
    process.exit(1);
  }
}
if (run('node', ['build.mjs']) !== 0) process.exit(1);


// Защита от публикации пустого сайта (например, на новом компьютере, где ещё нет оригиналов фото)
const built = JSON.parse(readFileSync('dist/data.json', 'utf8'));
if (!built.photos.length && !process.argv.includes('--yes')) {
  console.log('В сборке 0 фото: публикация отменена, чтобы не затереть сайт пустым.');
  console.log('Проверьте my/photos (на новом компьютере: bash scripts/download-originals-s3.sh). Принудительно: npm run deploy -- --yes');
  process.exit(1);
}

const branch = cfg.publishBranch || 'main';
console.log(`Публикация в ${cfg.publishRepo} (ветка ${branch})...`);
const code = run('npx', ['gh-pages', '-d', 'dist', '--no-history', '--nojekyll', '-r', cfg.publishRepo, '-b', branch]);
if (code === 0) console.log('Готово. Сайт опубликован.');
process.exit(code ?? 1);
