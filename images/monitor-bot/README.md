# monitor-bot

Kind: **source**: no upstream image holds it. It is the Telegram bot of the monitoring centre (`charts/monitor`), built from
`cli/src/shared/monitor-bot` (Node built-ins only) on the official Node image. `.github/workflows/images.yml` publishes it as
`ghcr.io/starci183/monitor-bot:<node version>-starci.<n>`; the chart then records its digest in `bot.image.digest`.

Build it locally with the sources as the named context:

```console
starci docker build -- --build-context bot=cli/src/shared/monitor-bot -t ghcr.io/starci183/monitor-bot:22.20.0-starci.1 images/monitor-bot
```
