// Создает свою папку my/ из шаблона starter/ и делает в ней отдельный git-репозиторий.
// Запуск: npm run setup

import { cp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (existsSync('my')) {
  console.log('Папка my/ уже есть, ничего не изменено.');
  process.exit(0);
}
await cp('starter', 'my', { recursive: true });
for (const d of ['photos', 'pages', 'content', 'custom']) await mkdir(`my/${d}`, { recursive: true });

const git = (...args) => spawnSync('git', args, { cwd: 'my', stdio: 'ignore' }).status === 0;
if (git('init')) git('symbolic-ref', 'HEAD', 'refs/heads/main');
else console.log('git не найден: папка my/ создана без репозитория.');

console.log('Готово: создана папка my/ (ваши настройки, тексты, страницы, фото).');
console.log('  1. Положите фото в my/photos/ГОД/ и запустите npm run dev.');
console.log('  2. Чтобы хранить my/ в своём репозитории:');
console.log('       cd my && git remote add origin <адрес> && cd .. && npm run save');
