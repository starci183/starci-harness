# The monitor bot of charts/monitor: the sources of cli/src/shared/monitor-bot, compiled and put on Node with nothing else installed.
# No upstream image holds it. The build takes them as the named context `bot` (images.yml build-contexts).
FROM --platform=$BUILDPLATFORM node:22.20.0-alpine3.21@sha256:f40aebdd0c1959821ab6d72daecafb2cd1d4c9a958e9952c1d71b84d4458f875 AS build
RUN npm install --global --no-audit --no-fund typescript@5.9.3
WORKDIR /build
COPY --from=bot . src/
RUN rm -f src/*.test.ts \
 && echo '{"type":"module"}' > package.json \
 && tsc --noCheck --module nodenext --moduleResolution nodenext --target es2022 --rootDir src --outDir out src/*.ts \
 && cp package.json out/package.json

FROM node:22.20.0-alpine3.21@sha256:f40aebdd0c1959821ab6d72daecafb2cd1d4c9a958e9952c1d71b84d4458f875
ARG IMAGE_VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/starci183/starci-harness" \
      org.opencontainers.image.title="StarCi monitor bot" \
      org.opencontainers.image.version="${IMAGE_VERSION}"
COPY --from=build /build/out /app
USER 1000
ENV NODE_ENV=production
CMD ["node", "/app/main.js"]
