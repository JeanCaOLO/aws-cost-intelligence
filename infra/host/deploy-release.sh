#!/bin/bash
# Instala una versión en el host finops-tooling (se ejecuta como root vía SSM Run Command).
#   deploy-release.sh s3://finops-deploy-<cuenta>/releases/<sha>.tar.gz
# El tarball es un `git archive` del repo. Los .env salen de SSM Parameter Store (SecureString):
#   /finops/backend-env -> backend/.env      /finops/host-env -> infra/host/.env
set -euo pipefail

RELEASE_URI="$1"
REGION="${AWS_REGION:-us-east-1}"
BASE=/opt/finops
NEW="$BASE/app.new"

mkdir -p "$BASE"
rm -rf "$NEW" && mkdir -p "$NEW"
aws s3 cp --region "$REGION" --only-show-errors "$RELEASE_URI" /tmp/finops-release.tar.gz
tar -xzf /tmp/finops-release.tar.gz -C "$NEW"
rm -f /tmp/finops-release.tar.gz

umask 077
aws ssm get-parameter --region "$REGION" --name /finops/backend-env --with-decryption \
  --query Parameter.Value --output text > "$NEW/backend/.env"
aws ssm get-parameter --region "$REGION" --name /finops/host-env --with-decryption \
  --query Parameter.Value --output text > "$NEW/infra/host/.env"
# Compose (root) lee los .env e inyecta las variables; quedan en 600 dentro del host.
umask 022

rm -rf "$BASE/app.prev"
[ -d "$BASE/app" ] && mv "$BASE/app" "$BASE/app.prev"
mv "$NEW" "$BASE/app"

cd "$BASE/app"
docker compose -f infra/host/docker-compose.prod.yml --env-file infra/host/.env up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose -f infra/host/docker-compose.prod.yml --env-file infra/host/.env ps
