# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM golang:1.27.4-alpine AS backend-build
ARG IP2REGION_VERSION=v3.17.0
WORKDIR /src/backend
RUN apk add --no-cache git ca-certificates tzdata
# Fetch the same upstream version once for both target architectures.
# Raw GitHub may temporarily return HTTP 503. Fall back to the official Git repository.
RUN set -eu; \
    mkdir -p /out/data; \
    fetch_xdb() { \
        name="$1"; \
        for delay in 0 2 5; do \
            sleep "$delay"; \
            if wget -q -T 30 -O "/out/data/$name.tmp" "https://raw.githubusercontent.com/lionsoul2014/ip2region/${IP2REGION_VERSION}/data/$name" && test -s "/out/data/$name.tmp"; then \
                mv "/out/data/$name.tmp" "/out/data/$name"; \
                return 0; \
            fi; \
        done; \
        return 1; \
    }; \
    if ! fetch_xdb ip2region_v4.xdb || ! fetch_xdb ip2region_v6.xdb; then \
        git -c advice.detachedHead=false clone --depth 1 --single-branch --branch "$IP2REGION_VERSION" https://github.com/lionsoul2014/ip2region.git /tmp/ip2region; \
        cp /tmp/ip2region/data/ip2region_v4.xdb /tmp/ip2region/data/ip2region_v6.xdb /out/data/; \
        rm -rf /tmp/ip2region; \
    fi; \
    test -s /out/data/ip2region_v4.xdb; \
    test -s /out/data/ip2region_v6.xdb; \
    rm -f /out/data/*.tmp
ARG TARGETOS
ARG TARGETARCH
ENV GOPROXY=https://proxy.golang.org,direct
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath -ldflags="-s -w" -o /out/private-chat-backend ./cmd/privatechat

FROM --platform=$BUILDPLATFORM node:26-alpine AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY frontend/ ./
RUN npm run build:prod

FROM nginx:alpine AS runtime
RUN apk add --no-cache ca-certificates tzdata supervisor tini
WORKDIR /app
COPY --from=backend-build /out/private-chat-backend /app/private-chat-backend
COPY --from=backend-build /out/data/ /app/data/
COPY --from=frontend-build /src/frontend/dist/ /usr/share/nginx/html/
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/supervisord.conf /etc/supervisord.conf
COPY docker/entrypoint.sh /usr/local/bin/private-chat-entrypoint
RUN chmod 755 /usr/local/bin/private-chat-entrypoint && nginx -t && python3 -c 'import configparser; c=configparser.ConfigParser(); assert c.read("/etc/supervisord.conf"); assert c.has_section("supervisord"); assert c.has_section("program:backend"); assert c.has_section("program:nginx")'
EXPOSE 80 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/sbin/tini","--","/usr/local/bin/private-chat-entrypoint"]
