#!/usr/bin/env bash
# Скачивает оригиналы из бакета в my/photos/. Использование: bash scripts/download-originals-s3.sh
# Проверка без загрузки: bash scripts/download-originals-s3.sh --dryrun

set -euo pipefail

cd "$(dirname "$0")/.."
source scripts/s3.conf
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

mkdir -p my/photos
# yaml исключены, поэтому даже с --delete описания фото в my/photos не удаляются
aws s3 sync "s3://$BUCKET/$ORIG_PREFIX" my/photos \
  --exclude "*.yaml" --exclude "*.yml" \
  --endpoint-url "https://$ACCOUNT_ID.r2.cloudflarestorage.com" \
  --profile "$PROFILE" --region auto "$@"
echo "Готово."
