# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM golang:1.23-alpine AS backend-build
ARG TARGETOS
ARG TARGETARCH
ARG IP2REGION_VERSION=v3.17.0
WORKDIR /src/backend
RUN apk add --no-cache git ca-certificates tzdata
ENV GOPROXY=https://proxy.golang.org,direct
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN mkdir -p /out/data
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath -ldflags="-s -w" -o /out/private-chat-backend ./cmd/privatechat
RUN wget -q -O /out/data/ip2region_v4.xdb "https://raw.githubusercontent.com/lionsoul2014/ip2region/${IP2REGION_VERSION}/data/ip2region_v4.xdb" \
    && wget -q -O /out/data/ip2region_v6.xdb "https://raw.githubusercontent.com/lionsoul2014/ip2region/${IP2REGION_VERSION}/data/ip2region_v6.xdb"

FROM --platform=$BUILDPLATFORM node:20-alpine AS frontend-build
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
RUN chmod 755 /usr/local/bin/private-chat-entrypoint \\\n    && nginx -t \\\n    && python3 -c 'import configparser; c=configparser.ConfigParser(); assert c.read("/etc/supervisord.conf"); assert c.has_section("supervisord"); assert c.has_section("program:backend"); assert c.has_section("program:nginx")'
EXPOSE 80 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/sbin/tini","--","/usr/local/bin/private-chat-entrypoint"]
