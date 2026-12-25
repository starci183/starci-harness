{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Names: every object of a part is <fullname>-<part>.
*/}}
{{- define "monitor.name" -}}
{{- printf "%s-%s" (include "common.names.fullname" .ctx) .part | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* The fully qualified service name of a part (nginx resolves it itself, without search domains). */}}
{{- define "monitor.fqdn" -}}
{{- printf "%s.%s.svc.%s" (include "monitor.name" .) (include "common.names.namespace" .ctx) .ctx.Values.clusterDomain -}}
{{- end -}}

{{- define "monitor.labels" -}}
{{- include "common.labels.standard" (dict "customLabels" .ctx.Values.commonLabels "context" .ctx) }}
app.kubernetes.io/component: {{ .part }}
{{- end -}}

{{- define "monitor.selector" -}}
{{- include "common.labels.matchLabels" (dict "customLabels" .ctx.Values.commonLabels "context" .ctx) }}
app.kubernetes.io/component: {{ .part }}
{{- end -}}

{{- define "monitor.image" -}}
{{- include "common.images.image" (dict "imageRoot" .image "global" .ctx.Values.global) -}}
{{- end -}}

{{/* A file of files/ with the chart's values put in its __TOKEN__ places (Prometheus' own {{ }} templates stay as they are). */}}
{{- define "monitor.file" -}}
{{- $text := .ctx.Files.Get (printf "files/%s" .path) -}}
{{- if not $text }}{{ fail (printf "monitor: files/%s is not in the chart" .path) }}{{ end -}}
{{- $text = replace "__NAME__" (include "common.names.fullname" .ctx) $text -}}
{{- $text = replace "__MEMORY_PERCENT__" (toString .ctx.Values.health.memoryAlertPercent) $text -}}
{{- $text = replace "__DISK_PERCENT__" (toString .ctx.Values.health.diskAlertPercent) $text -}}
{{- $text -}}
{{- end -}}

{{/* The pod of a part: restricted by default (no root, no escalation, no capability, seccomp, no API token). */}}
{{- define "monitor.podSpec" -}}
serviceAccountName: {{ .serviceAccount | default (include "common.names.fullname" .ctx) }}
automountServiceAccountToken: {{ not (empty .serviceAccount) }}
enableServiceLinks: false
{{- include "common.images.renderPullSecrets" (dict "images" (list .image) "context" .ctx) | nindent 0 }}
securityContext:
  runAsNonRoot: true
  runAsUser: {{ .uid }}
  runAsGroup: {{ .gid | default .uid }}
  fsGroup: {{ .gid | default .uid }}
  fsGroupChangePolicy: OnRootMismatch
  seccompProfile:
    type: RuntimeDefault
{{- with .ctx.Values.nodeSelector }}
nodeSelector: {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "monitor.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: ["ALL"]
{{- end -}}

{{/* A claim kept after an uninstall, so a way back finds its data. */}}
{{- define "monitor.pvc" -}}
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: {{ include "monitor.name" . }}
  namespace: {{ include "common.names.namespace" .ctx | quote }}
  labels: {{- include "monitor.labels" . | nindent 4 }}
  annotations:
    helm.sh/resource-policy: keep
spec:
  accessModes: ["ReadWriteOnce"]
  {{- include "common.storage.class" (dict "persistence" .persistence "global" .ctx.Values.global) | nindent 2 }}
  resources:
    requests:
      storage: {{ .persistence.size | quote }}
{{- end -}}

{{- define "monitor.service" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ include "monitor.name" . }}
  namespace: {{ include "common.names.namespace" .ctx | quote }}
  labels: {{- include "monitor.labels" . | nindent 4 }}
spec:
  type: ClusterIP
  selector: {{- include "monitor.selector" . | nindent 4 }}
  ports:
    {{- range $name, $port := .ports }}
    - name: {{ $name }}
      port: {{ $port }}
      targetPort: {{ $name }}
    {{- end }}
{{- end -}}

{{/*
A Secret the chart needs: the values name it, and on a live cluster it must hold every key, else the install stops with one plain sentence.
The check is skipped where nothing can be read (helm template) and where existingSecretCheck.enabled is false.
*/}}
{{- define "monitor.requireSecret" -}}
{{- if not .name -}}
{{- fail (printf "monitor: %s is required; this chart never generates credentials. Create a Secret with the key(s) %s and name it there." .value (join ", " .keys)) -}}
{{- end -}}
{{- if and .ctx.Values.existingSecretCheck.enabled (lookup "v1" "Namespace" "" (include "common.names.namespace" .ctx)) -}}
{{- $secret := lookup "v1" "Secret" (include "common.names.namespace" .ctx) .name -}}
{{- if not $secret -}}
{{- fail (printf "monitor: the Secret %s named by %s does not exist in namespace %s; create it before the install (keys: %s)." .name .value (include "common.names.namespace" .ctx) (join ", " .keys)) -}}
{{- end -}}
{{- $data := $secret.data | default dict -}}
{{- range .keys -}}
{{- if not (get $data .) -}}
{{- fail (printf "monitor: the Secret %s named by %s has no key %s; add it before the install." $.name $.value .) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/* The apps of the door: the registry file (files/ingest.yaml) under what the values add or change, as YAML. */}}
{{- define "monitor.apps" -}}
{{- $apps := dict -}}
{{- if .Values.door.registryFile -}}
{{- $file := fromYaml (include "monitor.file" (dict "ctx" . "path" "ingest.yaml")) -}}
{{- $apps = $file.apps -}}
{{- end -}}
{{- $apps = mergeOverwrite $apps (deepCopy (.Values.door.apps | default dict)) -}}
{{- toYaml $apps -}}
{{- end -}}

{{/* The keys of the fixed tokens: <app>.<instance>, one key of door.existingSecret each. */}}
{{- define "monitor.tokenKeys" -}}
{{- $keys := list -}}
{{- range $app, $spec := fromYaml (include "monitor.apps" .) -}}
{{- range $spec.fixed }}{{ $keys = append $keys (printf "%s.%s" $app .) }}{{ end -}}
{{- end -}}
{{- toJson (sortAlpha $keys) -}}
{{- end -}}

{{/* Every refusal of the values, before anything is rendered. */}}
{{- define "monitor.validate" -}}
{{- if .Values.grafana.enabled -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.grafana.existingSecret "value" "grafana.existingSecret" "keys" (list "admin-password" "secret-key")) -}}
{{- end -}}
{{- if .Values.glitchtip.enabled -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.glitchtip.existingSecret "value" "glitchtip.existingSecret" "keys" (list "secret-key")) -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.postgresql.auth.existingSecret "value" "postgresql.auth.existingSecret" "keys" (list "postgres-password" "password")) -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.redis.auth.existingSecret "value" "redis.auth.existingSecret" "keys" (list "redis-password")) -}}
{{- end -}}
{{- if .Values.door.enabled -}}
{{- $apps := fromYaml (include "monitor.apps" .) -}}
{{- if not $apps }}{{ fail "monitor: door.enabled needs at least one app (files/ingest.yaml with door.registryFile, or door.apps)." }}{{ end -}}
{{- $verifying := 0 -}}
{{- range $app, $spec := $apps -}}
{{- if not (regexMatch "^[a-z][a-z0-9]{0,30}$" $app) }}{{ fail (printf "monitor: door.apps.%s is no app id (lower-case letters and digits)." $app) }}{{ end -}}
{{- if not (regexMatch "^[a-z][a-z0-9_]{0,40}$" (toString $spec.label)) }}{{ fail (printf "monitor: door.apps.%s.label is no label name." $app) }}{{ end -}}
{{- range $spec.fixed }}{{ if not (regexMatch "^[A-Za-z0-9_-]{1,64}$" .) }}{{ fail (printf "monitor: door.apps.%s.fixed holds %s, which is no instance id." $app .) }}{{ end }}{{ end -}}
{{- if $spec.verify -}}
{{- $verifying = add1 $verifying -}}
{{- if not (or (regexMatch "^https://[a-z0-9.-]+(:[0-9]{1,5})?/[A-Za-z0-9._~/-]*$" $spec.verify) (regexMatch "^http://[a-z0-9.-]+\\.svc(\\.cluster\\.local)?(:[0-9]{1,5})?/[A-Za-z0-9._~/-]*$" $spec.verify)) }}{{ fail (printf "monitor: door.apps.%s.verify must be an https URL, or an http URL of a service of the cluster." $app) }}{{ end -}}
{{- if not (regexMatch "^[A-Za-z][A-Za-z0-9-]{0,62}$" (toString $spec.header)) }}{{ fail (printf "monitor: door.apps.%s.header is no header name." $app) }}{{ end -}}
{{- end -}}
{{- end -}}
{{- if gt $verifying 1 }}{{ fail "monitor: one door has one verify URL (a token no app holds fixed is asked there); only one app may set verify." }}{{ end -}}
{{- $keys := fromJsonArray (include "monitor.tokenKeys" .) -}}
{{- if $keys -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.door.existingSecret "value" "door.existingSecret" "keys" $keys) -}}
{{- end -}}
{{- end -}}
{{- if .Values.bot.enabled -}}
{{- $keys := list -}}
{{- range .Values.bot.bots }}{{ $keys = append $keys .tokenKey }}{{ end -}}
{{- if $keys -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.bot.existingSecret "value" "bot.existingSecret" "keys" $keys) -}}
{{- end -}}
{{- end -}}
{{- if .Values.backup.enabled -}}
{{- if not (and .Values.backup.s3.endpoint .Values.backup.s3.bucket) }}{{ fail "monitor: backup.enabled needs backup.s3.endpoint and backup.s3.bucket." }}{{ end -}}
{{- include "monitor.requireSecret" (dict "ctx" . "name" .Values.backup.s3.existingSecret "value" "backup.s3.existingSecret" "keys" (list "access-key" "secret-key")) -}}
{{- end -}}
{{- end -}}

{{/* GOMEMLIMIT of a Go process: nine tenths of its limit, so it collects before the kernel kills it. */}}
{{- define "monitor.gomemlimit" -}}
{{- $limit := toString . -}}
{{- $mb := 0 -}}
{{- if hasSuffix "Gi" $limit }}{{ $mb = mul (atoi (trimSuffix "Gi" $limit)) 1024 }}{{ else if hasSuffix "Mi" $limit }}{{ $mb = atoi (trimSuffix "Mi" $limit) }}{{ else }}{{ fail (printf "monitor: a memory limit is written in Mi or Gi, not %s" $limit) }}{{ end -}}
{{- printf "%dMiB" (div (mul $mb 9) 10) -}}
{{- end -}}

{{- define "monitor.glitchtip.env" -}}
- {name: DATABASE_HOST, value: {{ printf "%s-postgresql" .ctx.Release.Name | quote }}}
- {name: DATABASE_PORT, value: "5432"}
- {name: DATABASE_NAME, value: {{ .ctx.Values.postgresql.auth.database | quote }}}
- {name: DATABASE_USER, value: {{ .ctx.Values.postgresql.auth.username | quote }}}
- name: DATABASE_PASSWORD
  valueFrom: {secretKeyRef: {name: {{ .ctx.Values.postgresql.auth.existingSecret | quote }}, key: password}}
- {name: VALKEY_HOST, value: {{ printf "%s-redis" .ctx.Release.Name | quote }}}
- {name: VALKEY_PORT, value: "6379"}
- name: VALKEY_PASSWORD
  valueFrom: {secretKeyRef: {name: {{ .ctx.Values.redis.auth.existingSecret | quote }}, key: redis-password}}
- name: SECRET_KEY
  valueFrom: {secretKeyRef: {name: {{ .ctx.Values.glitchtip.existingSecret | quote }}, key: secret-key}}
- {name: GLITCHTIP_DOMAIN, value: {{ .domain | quote }}}
- {name: GLITCHTIP_MAX_EVENT_LIFE_DAYS, value: {{ .ctx.Values.glitchtip.retentionDays | quote }}}
- {name: ENABLE_USER_REGISTRATION, value: "false"}
- {name: ENABLE_ORGANIZATION_CREATION, value: "false"}
- {name: EMAIL_URL, value: "consolemail://"}
- {name: PYTHONDONTWRITEBYTECODE, value: "1"}
{{- end -}}
