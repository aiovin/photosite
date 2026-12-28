#!/usr/bin/env bash
# Заливает оригиналы из my/photos/ в бакет (без yaml). Использование: bash scripts/upload-originals-s3.sh
# Проверка без загрузки: bash scripts/upload-originals-s3.sh --dryrun

set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/s3.conf
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

[ -d my/photos ] || { echo "Нет папки my/photos. Создайте её командой npm run setup."; exit 1; }

# Структура папок и имена остаются как в my/photos/, иначе ссылки "Оригинал" не совпадут
aws s3 sync my/photos "s3://$BUCKET/$ORIG_PREFIX" \
  --exclude "*.yaml" --exclude "*.yml" \
  --endpoint-url "https://$ACCOUNT_ID.r2.cloudflarestorage.com" \
  --profile "$PROFILE" --region auto "$@"
echo "Готово."
