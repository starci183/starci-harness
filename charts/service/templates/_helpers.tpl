{{/*
Copyright StarCi. All Rights Reserved.
SPDX-License-Identifier: Apache-2.0
*/}}

{{/*
Resource name. One release is one service, so the release name is the name
(api, web, mcp...) unless fullnameOverride is set. Bitnami's fullname would
append the chart name ("api-service"), which reads badly for a shared chart.
*/}}
{{- define "service.fullname" -}}
{{- default .Release.Name .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Component label value.
*/}}
{{- define "service.component" -}}
{{- default "service" .Values.component -}}
{{- end -}}

{{/*
Resolved image tag: the image's own tag rendered as a template (so a parent can pass
"{{ .Values.global.image.tag }}" down), else global.image.tag. Empty when neither is set.
Params: image (an image values block), context (the root context).
*/}}
{{- define "service.imageTag" -}}
{{- $ctx := .context -}}
{{- $tag := tpl (toString (default "" .image.tag)) $ctx -}}
{{- if not $tag -}}
{{- $tag = tpl (toString (default "" (dig "image" "tag" "" $ctx.Values.global))) $ctx -}}
{{- end -}}
{{- $tag -}}
{{- end -}}

{{/*
Image values block with the tag resolved ("service.imageTag"), as YAML for common.images.image.
Params: image, context.
*/}}
{{- define "service.imageRootOf" -}}
{{- toYaml (set (deepCopy .image) "tag" (include "service.imageTag" .)) -}}
{{- end -}}

{{/*
Version label: the image tag when set, else the short digest, else the chart appVersion.
*/}}
{{- define "service.version" -}}
{{- $root := .root -}}
{{- $image := .image -}}
{{- $tag := include "service.imageTag" (dict "image" $image "context" $root) -}}
{{- if $tag -}}
{{- include "common.labels.value" $tag -}}
{{- else if $image.digest -}}
{{- include "common.labels.value" (trimPrefix "sha256:" $image.digest | trunc 12) -}}
{{- else -}}
{{- include "common.labels.value" $root.Chart.AppVersion -}}
{{- end -}}
{{- end -}}

{{/*
Labels for every object: standard labels + component + part-of + version + commonLabels.
Usage: {{ include "service.labels" (dict "extra" .Values.something "context" $) }}
*/}}
{{- define "service.labels" -}}
{{- $ctx := .context -}}
{{- $own := dict "app.kubernetes.io/component" (include "service.component" $ctx) "app.kubernetes.io/version" (include "service.version" (dict "root" $ctx "image" $ctx.Values.image)) -}}
{{- with $ctx.Values.partOf -}}
{{- $_ := set $own "app.kubernetes.io/part-of" . -}}
{{- end -}}
{{- $custom := include "common.tplvalues.merge" (dict "values" (list (default (dict) .extra) $ctx.Values.commonLabels $own) "context" $ctx) | fromYaml -}}
{{- include "common.labels.standard" (dict "customLabels" $custom "context" $ctx) -}}
{{- end -}}

{{/*
Selector labels. Only name, instance and component: custom labels never enter a
selector, so commonLabels/podLabels can change without breaking the immutable selector.
*/}}
{{- define "service.selectorLabels" -}}
{{- include "common.labels.matchLabels" (dict "customLabels" (dict) "context" .) }}
app.kubernetes.io/component: {{ include "service.component" . }}
{{- end -}}

{{/*
Annotations for an object: merge of extra annotations and commonAnnotations.
Usage: {{ include "service.annotations" (dict "extra" .Values.x.annotations "context" $) }}
Renders nothing when both are empty.
*/}}
{{- define "service.annotations" -}}
{{- $ctx := .context -}}
{{- if or .extra $ctx.Values.commonAnnotations -}}
{{- $merged := include "common.tplvalues.merge" (dict "values" (list (default (dict) .extra) $ctx.Values.commonAnnotations) "context" $ctx) -}}
annotations: {{- include "common.tplvalues.render" (dict "value" $merged "context" $ctx) | nindent 2 }}
{{- end -}}
{{- end -}}

{{/*
Fail early when the image is missing. A shared chart must never fall back to a
default image: every service sets its own.
*/}}
{{- define "service.validateImage" -}}
{{- $image := .Values.image -}}
{{- if not $image.repository -}}
{{- fail "image.repository is required: set the service image, e.g. --set image.registry=registry.starci.org --set image.repository=<project>/<app> --set image.tag=<version>" -}}
{{- end -}}
{{- if and (not (include "service.imageTag" (dict "image" $image "context" .))) (not $image.digest) -}}
{{- fail (printf "image.tag, global.image.tag or image.digest is required for %s (the chart never guesses a version)" $image.repository) -}}
{{- end -}}
{{- end -}}

{{/*
Main image reference.
*/}}
{{- define "service.image" -}}
{{- $root := include "service.imageRootOf" (dict "image" .Values.image "context" .) | fromYaml -}}
{{- include "common.images.image" (dict "imageRoot" $root "global" .Values.global) -}}
{{- end -}}

{{/*
Migration image: its own when migrate.image.repository is set, else the service image.
*/}}
{{- define "service.migrate.imageRoot" -}}
{{- if .Values.migrate.image.repository -}}
{{- $m := .Values.migrate.image -}}
{{- if and (not (include "service.imageTag" (dict "image" $m "context" .))) (not $m.digest) -}}
{{- fail "migrate.image.tag, global.image.tag or migrate.image.digest is required when migrate.image.repository is set" -}}
{{- end -}}
{{- include "service.imageRootOf" (dict "image" $m "context" .) -}}
{{- else -}}
{{- include "service.imageRootOf" (dict "image" .Values.image "context" .) -}}
{{- end -}}
{{- end -}}

{{/*
Helm hook events of the migration Job, comma separated, from the migrate.hookEvents list.
*/}}
{{- define "service.migrate.hookEvents" -}}
{{- $events := list -}}
{{- range .Values.migrate.hookEvents -}}
{{- $event := trim (toString .) -}}
{{- if not (has $event (list "pre-install" "post-install" "pre-upgrade" "post-upgrade")) -}}
{{- fail (printf "migrate.hookEvents: %q is not a hook phase for a migration (use pre-install, post-install, pre-upgrade or post-upgrade)" $event) -}}
{{- end -}}
{{- $events = append $events $event -}}
{{- end -}}
{{- if not $events -}}
{{- fail "migrate.hookEvents must name at least one hook phase" -}}
{{- end -}}
{{- join "," (uniq $events) -}}
{{- end -}}

{{- define "service.migrate.image" -}}
{{- $root := include "service.migrate.imageRoot" . | fromYaml -}}
{{- include "common.images.image" (dict "imageRoot" $root "global" .Values.global) -}}
{{- end -}}

{{/*
Pull secrets (global + image + migrate image).
*/}}
{{- define "service.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) -}}
{{- end -}}

{{/*
ServiceAccount name.
*/}}
{{- define "service.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "service.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{/*
Names of chart-rendered config objects. `suffix` is "" for the regular objects and
"-migrate" for the hook copies used by the migration Job.
*/}}
{{- define "service.envVarsConfigMapName" -}}
{{- printf "%s-env%s" (include "service.fullname" .context) (default "" .suffix) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "service.envVarsSecretName" -}}
{{- printf "%s-env%s" (include "service.fullname" .context) (default "" .suffix) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "service.externalSecretTargetName" -}}
{{- if and .context.Values.externalSecret.target.name (not .suffix) -}}
{{- tpl .context.Values.externalSecret.target.name .context -}}
{{- else -}}
{{- printf "%s-external%s" (include "service.fullname" .context) (default "" .suffix) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{/*
Rendered data of the env ConfigMap / Secret. Every value is rendered as a
template and quoted, so numbers and booleans are valid ConfigMap data.
*/}}
{{- define "service.envVarsCM.data" -}}
{{- range $k, $v := .Values.envVarsCM }}
{{ $k }}: {{ include "common.tplvalues.render" (dict "value" (toString $v) "context" $) | quote }}
{{- end }}
{{- end -}}

{{- define "service.envVarsSecret.data" -}}
{{- range $k, $v := .Values.envVarsSecret }}
{{ $k }}: {{ include "common.tplvalues.render" (dict "value" (toString $v) "context" $) | quote }}
{{- end }}
{{- end -}}

{{/*
ConfigMap with plain env vars. Params: context, suffix, hook (dict with weight/deletePolicy or empty).
*/}}
{{- define "service.envVarsConfigMap" -}}
{{- $ctx := .context -}}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ include "service.envVarsConfigMapName" . }}
  namespace: {{ include "common.names.namespace" $ctx | quote }}
  labels: {{- include "service.labels" (dict "context" $ctx) | nindent 4 }}
  {{- with include "service.hookAnnotations" . }}{{ . | nindent 2 }}{{- end }}
data: {{- include "service.envVarsCM.data" $ctx | trim | nindent 2 }}
{{- end -}}

{{/*
Secret with values-supplied env vars (never generated).
*/}}
{{- define "service.envVarsSecret" -}}
{{- $ctx := .context -}}
apiVersion: v1
kind: Secret
metadata:
  name: {{ include "service.envVarsSecretName" . }}
  namespace: {{ include "common.names.namespace" $ctx | quote }}
  labels: {{- include "service.labels" (dict "context" $ctx) | nindent 4 }}
  {{- with include "service.hookAnnotations" . }}{{ . | nindent 2 }}{{- end }}
type: Opaque
stringData: {{- include "service.envVarsSecret.data" $ctx | trim | nindent 2 }}
{{- end -}}

{{/*
ExternalSecret body.
*/}}
{{- define "service.externalSecret" -}}
{{- $ctx := .context -}}
{{- $es := $ctx.Values.externalSecret -}}
{{- if not $es.secretStoreRef.name -}}
{{- fail "externalSecret.secretStoreRef.name is required when externalSecret.enabled is true" -}}
{{- end -}}
{{- if and (not $es.data) (not $es.dataFrom) -}}
{{- fail "externalSecret.data or externalSecret.dataFrom is required when externalSecret.enabled is true" -}}
{{- end -}}
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: {{ include "service.fullname" $ctx }}{{ default "" .suffix }}
  namespace: {{ include "common.names.namespace" $ctx | quote }}
  labels: {{- include "service.labels" (dict "context" $ctx) | nindent 4 }}
  {{- with include "service.hookAnnotations" . }}{{ . | nindent 2 }}{{- end }}
spec:
  refreshInterval: {{ $es.refreshInterval | quote }}
  secretStoreRef:
    name: {{ tpl $es.secretStoreRef.name $ctx }}
    kind: {{ $es.secretStoreRef.kind }}
  target:
    name: {{ include "service.externalSecretTargetName" . }}
    creationPolicy: {{ $es.target.creationPolicy }}
    {{- if $es.target.template }}
    template: {{- include "common.tplvalues.render" (dict "value" $es.target.template "context" $ctx) | nindent 6 }}
    {{- end }}
  {{- if $es.data }}
  data: {{- include "common.tplvalues.render" (dict "value" $es.data "context" $ctx) | nindent 4 }}
  {{- end }}
  {{- if $es.dataFrom }}
  dataFrom: {{- include "common.tplvalues.render" (dict "value" $es.dataFrom "context" $ctx) | nindent 4 }}
  {{- end }}
{{- end -}}

{{/*
Annotations block for config objects: hook annotations when .hook is set,
commonAnnotations otherwise.
*/}}
{{- define "service.hookAnnotations" -}}
{{- $ctx := .context -}}
{{- $ann := dict -}}
{{- if .hook -}}
{{- $_ := set $ann "helm.sh/hook" .hook.events -}}
{{- $_ := set $ann "helm.sh/hook-weight" (toString .hook.weight) -}}
{{- $_ := set $ann "helm.sh/hook-delete-policy" .hook.deletePolicy -}}
{{- end -}}
{{- include "service.annotations" (dict "extra" $ann "context" $ctx) -}}
{{- end -}}

{{/*
envFrom entries shared by the Deployment and the migration Job.
Params: context, suffix ("" or "-migrate").
*/}}
{{- define "service.envFrom" -}}
{{- $ctx := .context -}}
{{- $v := $ctx.Values -}}
{{- if $v.envVarsCM }}
- configMapRef:
    name: {{ include "service.envVarsConfigMapName" . }}
{{- end }}
{{- if $v.envVarsSecret }}
- secretRef:
    name: {{ include "service.envVarsSecretName" . }}
{{- end }}
{{- if $v.externalSecret.enabled }}
- secretRef:
    name: {{ include "service.externalSecretTargetName" . }}
{{- end }}
{{- if $v.extraEnvVarsCM }}
- configMapRef:
    name: {{ include "common.tplvalues.render" (dict "value" $v.extraEnvVarsCM "context" $ctx) }}
{{- end }}
{{- if $v.extraEnvVarsSecret }}
- secretRef:
    name: {{ include "common.tplvalues.render" (dict "value" $v.extraEnvVarsSecret "context" $ctx) }}
{{- end }}
{{- range $v.envFromConfigMaps }}
- configMapRef:
    name: {{ include "common.tplvalues.render" (dict "value" . "context" $ctx) }}
{{- end }}
{{- range $v.envFromSecrets }}
- secretRef:
    name: {{ include "common.tplvalues.render" (dict "value" . "context" $ctx) }}
{{- end }}
{{- if $v.extraEnvFrom }}
{{ include "common.tplvalues.render" (dict "value" $v.extraEnvFrom "context" $ctx) }}
{{- end }}
{{- end -}}

{{/*
Downward API env vars (each listed once).
*/}}
{{- define "service.podInfoEnv" -}}
- name: POD_NAME
  valueFrom:
    fieldRef:
      fieldPath: metadata.name
- name: POD_NAMESPACE
  valueFrom:
    fieldRef:
      fieldPath: metadata.namespace
- name: POD_UID
  valueFrom:
    fieldRef:
      fieldPath: metadata.uid
- name: POD_IP
  valueFrom:
    fieldRef:
      fieldPath: status.podIP
- name: HOST_IP
  valueFrom:
    fieldRef:
      fieldPath: status.hostIP
- name: NODE_NAME
  valueFrom:
    fieldRef:
      fieldPath: spec.nodeName
- name: SERVICE_ACCOUNT
  valueFrom:
    fieldRef:
      fieldPath: spec.serviceAccountName
{{- end -}}

{{/*
HTTP probe from a probe values block.
*/}}
{{- define "service.httpProbe" -}}
httpGet:
  path: {{ .probe.path }}
  port: {{ .probe.port }}
{{ omit .probe "enabled" "path" "port" | toYaml }}
{{- end -}}

{{/*
Checksum of the rendered env data. Only the data is hashed, so a chart version
bump does not restart pods, but any env value change does.
*/}}
{{- define "service.checksumAnnotations" -}}
{{- if .Values.envVarsCM }}
checksum/env-configmap: {{ include "service.envVarsCM.data" . | sha256sum }}
{{- end }}
{{- if .Values.envVarsSecret }}
checksum/env-secret: {{ include "service.envVarsSecret.data" . | sha256sum }}
{{- end }}
{{- if .Values.externalSecret.enabled }}
checksum/external-secret: {{ toYaml .Values.externalSecret | sha256sum }}
{{- end }}
{{- end -}}

{{/*
Validate values: mutually exclusive features and required fields.
*/}}
{{- define "service.validateValues" -}}
{{- if and .Values.autoscaling.hpa.enabled .Values.autoscaling.keda.enabled -}}
{{- fail "autoscaling.hpa.enabled and autoscaling.keda.enabled are mutually exclusive: KEDA creates its own HPA" -}}
{{- end -}}
{{- end -}}

{{/*
Traefik rule built from hosts and paths.
*/}}
{{- define "service.ingressRoute.match" -}}
{{- $r := .Values.ingressRoute -}}
{{- if $r.match -}}
{{- tpl $r.match . -}}
{{- else -}}
{{- $hosts := list -}}
{{- range $r.hosts -}}
{{- $hosts = append $hosts (printf "Host(`%s`)" (tpl . $)) -}}
{{- end -}}
{{- $paths := list -}}
{{- range $r.paths -}}
{{- $paths = append $paths (printf "PathPrefix(`%s`)" .) -}}
{{- end -}}
{{- $parts := list -}}
{{- if $hosts -}}
{{- $parts = append $parts (ternary (first $hosts) (printf "(%s)" (join " || " $hosts)) (eq (len $hosts) 1)) -}}
{{- end -}}
{{- if $paths -}}
{{- $parts = append $parts (ternary (first $paths) (printf "(%s)" (join " || " $paths)) (eq (len $paths) 1)) -}}
{{- end -}}
{{- join " && " $parts -}}
{{- end -}}
{{- end -}}
