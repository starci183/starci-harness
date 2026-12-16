# {{project}}/{{app}} - the {{app}} command app: every one-off action (migrate, seed, prune, resume, sync, backup) is one
# command of this image, run with the command as its arguments, e.g. `docker run --rm {{project}}/{{app}}:<tag> migrate run`,
# or invoked via `/bin/sh -ec` for `starci app db bootstrap|adopt|migrate`. The build context is the APP ROOT (the folder
# holding the one package.json and package-lock.json), not this folder:
#
#   docker build -f be/apps/{{app}}/Dockerfile -t {{project}}/{{app}}:<tag> .
#
# It follows the image canon (knowledge/hfs/docker.md) and diverges from it nowhere. No secret is built in: credentials are
# mounted at run time and .dockerignore keeps them out of the build context.

FROM {{nodeImage}} AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY fe fe
RUN find fe -type f ! -name package.json -delete

FROM {{nodeImage}} AS build
WORKDIR /app
COPY --from=manifests /app ./
RUN npm ci --ignore-scripts

COPY turbo.json ./
COPY be/tsconfig.json be/tsconfig.build.json be/
COPY be/src be/src
{{copyBeInputs}}COPY be/apps/{{app}} be/apps/{{app}}
{{copyRootInputs}}RUN npm run build:be
RUN node -e '\
const fs = require("node:fs");\
const path = require("node:path");\
const out = "/out/starci";\
fs.mkdirSync(out, { recursive: true });\
const root = path.join("/app/node_modules", "starci-harness");\
if (!fs.existsSync(path.join(root, "package.json"))) process.exit(0);\
const seen = new Set();\
const queue = [root];\
while (queue.length > 0) {\
  const dir = queue.shift();\
  const real = fs.realpathSync(dir);\
  if (seen.has(real)) continue;\
  seen.add(real);\
  const rel = path.relative("/app/node_modules", dir);\
  if (rel.startsWith("..")) continue;\
  const dest = path.join(out, "node_modules", rel);\
  fs.mkdirSync(path.dirname(dest), { recursive: true });\
  fs.cpSync(dir, dest, { recursive: true, dereference: true });\
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));\
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {\
    let cur = dir;\
    while (true) {\
      const cand = path.join(cur, "node_modules", dep);\
      if (fs.existsSync(path.join(cand, "package.json"))) { queue.push(cand); break; }\
      const next = path.dirname(cur);\
      if (next === cur) break;\
      cur = next;\
    }\
  }\
}\
const binDir = path.join(out, "node_modules", ".bin");\
fs.mkdirSync(binDir, { recursive: true });\
fs.symlinkSync("../starci-harness/dist/main.js", path.join(binDir, "starci"));\
'

FROM {{nodeImage}} AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache postgresql17-client

COPY --from=manifests /app ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build --chown=node:node /out/starci/ ./
COPY --from=build /app/be/dist be/dist
COPY --chown=node:node hfs.json ./
{{copyCliRuntimeInputs}}

USER node
HEALTHCHECK NONE
ENTRYPOINT ["node", "be/dist/apps/{{app}}/src/main.js"]
CMD ["--help"]
