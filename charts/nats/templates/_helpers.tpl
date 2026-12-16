{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow Bitnami chart conventions on the Bitnami `common` library (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper NATS image name
*/}}
{{- define "nats.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "nats.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "nats.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Get the auth token secret name (existing secret only, never chart-made).
*/}}
{{- define "nats.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Get the auth token key to be retrieved from the NATS secret.
*/}}
{{- define "nats.secretTokenKey" -}}
{{- default "nats-token" (tpl (.Values.auth.existingSecretTokenKey | toString) $) -}}
{{- end -}}

{{/*
Directory where the auth token file is mounted
*/}}
{{- define "nats.secretsDir" -}}
/opt/starci/nats/secrets
{{- end -}}

{{/*
Compile all validation errors into a single message, and call fail.
*/}}
{{- define "nats.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "nats.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "nats.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}

{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of NATS - when auth is enabled, the token must come from an existing secret */}}
{{- define "nats.validateValues.existingSecret" -}}
{{- if and .Values.auth.enabled (not (include "nats.secretName" .)) -}}
nats: auth.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ include "nats.secretTokenKey" . }}" and set auth.existingSecret
    to its name (or set auth.enabled=false to run without token authentication).
{{- end -}}
{{- end -}}

{{/* Validate values of NATS - standalone only */}}
{{- define "nats.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
nats: replicaCount
    Only 0 or 1 is supported: this chart deploys a single standalone NATS instance.
{{- end -}}
{{- end -}}
