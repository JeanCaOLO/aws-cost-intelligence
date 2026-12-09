# syntax=docker/dockerfile:1
# Frontend AWS Cost Intelligence: build estático con Vite servido por nginx.
# Compatible con linux/arm64 (t4g) y linux/amd64:
#   docker buildx build --platform linux/arm64 \
#     --build-arg VITE_SUPABASE_URL=https://<ref>.supabase.co \
#     --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
#     --build-arg VITE_SIMULATOR_API_URL=https://finops.example.internal/api/v1 \
#     -t aws-cost-frontend .

# ---- build: corre en la arquitectura del builder; la salida (HTML/JS/CSS) es independiente de la plataforma ----
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Variables PÚBLICAS incrustadas en el bundle. Nunca pasar aquí una service_role/secret key.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SIMULATOR_API_URL=http://localhost:8000/api/v1
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    VITE_SIMULATOR_API_URL=$VITE_SIMULATOR_API_URL

RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" \
    || (echo "Faltan los build args VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY" >&2; exit 1)
RUN npm run build

# ---- runtime ----
FROM nginx:alpine AS runtime

# Orígenes permitidos para fetch/WebSocket en la CSP (Supabase + API del simulador).
# Se sustituye al arrancar (envsubst de la imagen oficial); se puede sobrescribir con -e CSP_CONNECT_SRC=...
ENV CSP_CONNECT_SRC="'self' https: wss: http://localhost:8000 http://127.0.0.1:8000"

RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
