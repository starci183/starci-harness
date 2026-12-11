{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow the Bitnami chart conventions (bitnami/charts, Copyright Broadcom, Inc., Apache-2.0);
the Rancher contract follows Rancher's own chart 2.16.0 (rancher/rancher, Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper Rancher image name
*/}}
{{- define "rancher.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Rancher assets image name
*/}}
{{- define "rancher.assets.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.assets.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the Rancher assets image as repository:tag (CATTLE_CHARTS_IMAGE, as Rancher's chart sets it)
*/}}
{{- define "rancher.assets.imageRef" -}}
{{- $registry := default .Values.assets.image.registry .Values.global.imageRegistry -}}
{{- printf "%s/%s:%s" $registry .Values.assets.image.repository .Values.assets.image.tag -}}
{{- end -}}

{{/*
Return the proper audit log sidecar image name
*/}}
{{- define "rancher.auditLog.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.auditLog.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "rancher.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image .Values.assets.image .Values.auditLog.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "rancher.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Return the bootstrap password Secret name (existing secret only, never chart-made)
*/}}
{{- define "rancher.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Return "true" when Rancher must keep the CA certs (Rancher's chart: private CA or Rancher self-signed)
*/}}
{{- define "rancher.keepCACerts" -}}
{{- if or .Values.privateCA (eq .Values.tls "rancher") -}}
true
{{- end -}}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "rancher.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "rancher.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "rancher.validateValues.namespace" .) -}}
{{- $messages := append $messages (include "rancher.validateValues.tls" .) -}}
{{- $messages := append $messages (include "rancher.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}
{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of Rancher - the bootstrap password comes from an existing secret */}}
{{- define "rancher.validateValues.existingSecret" -}}
{{- if not (include "rancher.secretName" .) -}}
rancher: auth.existingSecret is required; this chart never generates passwords.
    Create the Secret "bootstrap-secret" with the key "bootstrapPassword" in cattle-system (Rancher's own convention) and set auth.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/* Validate values of Rancher - Rancher only runs in cattle-system */}}
{{- define "rancher.validateValues.namespace" -}}
{{- if ne (include "common.names.namespace" .) "cattle-system" -}}
rancher: namespace
    Rancher must be installed in the namespace "cattle-system" (got "{{ include "common.names.namespace" . }}"): it reads its Secrets, the rancher-config ConfigMap and its peer Service there.
{{- end -}}
{{- end -}}

{{/* Validate values of Rancher - TLS mode */}}
{{- define "rancher.validateValues.tls" -}}
{{- if not (has .Values.tls (list "external" "rancher")) -}}
rancher: tls
    Only "external" or "rancher" is supported.
{{- end -}}
{{- end -}}

{{/* Validate values of Rancher - single replica */}}
{{- define "rancher.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
rancher: replicaCount
    Only 0 or 1 is supported.
{{- end -}}
{{- end -}}
