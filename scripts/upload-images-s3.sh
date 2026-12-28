#!/usr/bin/env bash
# Заливает сжатые копии dist-img/ в бакет. Использование: bash scripts/upload-images-s3.sh

set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/s3.conf
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

[ -d dist-img ] || { echo "Нет папки dist-img. Сначала npm run build с заполненным imagesBase."; exit 1; }

# Имена содержат хеш. Достаточно сравнить размеры. Без --delete отсутствующие фото локально из бакета НЕ удаляет
aws s3 sync dist-img "s3://$BUCKET/$IMG_PREFIX" \
  --endpoint-url "https://$ACCOUNT_ID.r2.cloudflarestorage.com" \
  --profile "$PROFILE" --region auto --size-only \
  --cache-control "public, max-age=31536000, immutable" "$@"
echo "Готово."
