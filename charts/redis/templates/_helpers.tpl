{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow bitnami/charts/bitnami/redis (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper Redis image name
*/}}
{{- define "redis.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Redis metrics image name
*/}}
{{- define "redis.metrics.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.metrics.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "redis.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image .Values.metrics.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "redis.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Get the password secret (existing secret only, never chart-made).
*/}}
{{- define "redis.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Get the password key to be retrieved from Redis(R) secret.
*/}}
{{- define "redis.secretPasswordKey" -}}
{{- default "redis-password" (tpl (.Values.auth.existingSecretPasswordKey | toString) $) -}}
{{- end -}}

{{/*
Directory where the password file is mounted
*/}}
{{- define "redis.secretsDir" -}}
/opt/starci/redis/secrets
{{- end -}}

{{/*
Directory where redis.conf is mounted
*/}}
{{- define "redis.confDir" -}}
/opt/starci/redis/conf
{{- end -}}

{{/*
Return true if a configmap object should be created
*/}}
{{- define "redis.createConfigmap" -}}
{{- if empty .Values.existingConfigmap -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Get the configuration ConfigMap name.
*/}}
{{- define "redis.configmapName" -}}
{{- if .Values.existingConfigmap -}}
    {{- tpl .Values.existingConfigmap $ -}}
{{- else -}}
    {{- printf "%s-configuration" (include "common.names.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/*
Shell snippet that loads the password into REDIS_PASSWORD (from the mounted file or the env var)
*/}}
{{- define "redis.loadPassword" -}}
{{- if .Values.auth.enabled }}
{{- if .Values.auth.usePasswordFiles }}
REDIS_PASSWORD="$(cat "$REDIS_PASSWORD_FILE")"
{{- end }}
: "${REDIS_PASSWORD:?the Redis password from auth.existingSecret is empty}"
{{- end }}
{{- end -}}

{{/*
redis-cli ping used by the probes. $ok is the list of accepted answers.
Usage: {{ include "redis.probe" (dict "ok" (list "PONG") "context" $) }}
*/}}
{{- define "redis.probe" -}}
{{- $ctx := .context -}}
{{- if $ctx.Values.auth.enabled }}
{{- if $ctx.Values.auth.usePasswordFiles }}
export REDISCLI_AUTH="$(cat "$REDIS_PASSWORD_FILE")"
{{- else }}
export REDISCLI_AUTH="$REDIS_PASSWORD"
{{- end }}
{{- end }}
response="$(redis-cli -h 127.0.0.1 -p {{ $ctx.Values.containerPorts.redis }} ping 2>&1)"
case "$response" in
{{- range .ok }}
  {{ . }}*) exit 0 ;;
{{- end }}
esac
echo "$response"
exit 1
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "redis.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "redis.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "redis.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}

{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of Redis(R) - the password must come from an existing secret */}}
{{- define "redis.validateValues.existingSecret" -}}
{{- if and .Values.auth.enabled (not (include "redis.secretName" .)) -}}
redis: auth.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ include "redis.secretPasswordKey" . }}" and set auth.existingSecret
    to its name (or set auth.enabled=false to run without a password).
{{- end -}}
{{- end -}}

{{/* Validate values of Redis(R) - standalone only */}}
{{- define "redis.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
redis: replicaCount
    Only 0 or 1 is supported: this chart deploys a single standalone Redis(R).
{{- end -}}
{{- end -}}
