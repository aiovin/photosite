// Коммит и отправка папки my/ в ее репозиторий. Запуск: npm run save (добавить сообщение: npm run save -- "текст")

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (!existsSync('my/.git')) {
  console.log('В my/ нет git-репозитория. Создайте папку командой npm run setup.');
  process.exit(1);
}
const git = (...args) => spawnSync('git', args, { cwd: 'my', stdio: 'inherit' });
const out = (...args) => (spawnSync('git', args, { cwd: 'my', encoding: 'utf8' }).stdout || '').trim();

git('add', '-A');
if (out('status', '--porcelain')) {
  const msg = process.argv.slice(2).join(' ') || `Update ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  git('commit', '-q', '-m', msg);
  console.log(`Сохранено: ${msg}`);
} else {
  console.log('Новых изменений нет.');
}
if (out('remote')) git('push', '-u', 'origin', 'HEAD');
else console.log('Адрес репозитория не задан: cd my && git remote add origin <адрес>');
