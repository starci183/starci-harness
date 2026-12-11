{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow the Bitnami chart conventions (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/*
Return the proper Qdrant image name
*/}}
{{- define "qdrant.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "qdrant.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "qdrant.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Get the API key secret (existing secret only, never chart-made).
*/}}
{{- define "qdrant.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Key of the read-write API key inside the secret
*/}}
{{- define "qdrant.secretApiKeyKey" -}}
{{- default "api-key" (tpl (.Values.auth.existingSecretApiKeyKey | toString) $) -}}
{{- end -}}

{{/*
Key the ServiceMonitor authenticates with: the read-only key when set, else the read-write key
*/}}
{{- define "qdrant.metricsApiKeyKey" -}}
{{- default (include "qdrant.secretApiKeyKey" .) .Values.auth.existingSecretReadOnlyApiKeyKey -}}
{{- end -}}

{{/*
Directory where config.yaml is mounted
*/}}
{{- define "qdrant.confDir" -}}
/opt/starci/qdrant/conf
{{- end -}}

{{/*
Return true if a configmap object should be created
*/}}
{{- define "qdrant.createConfigmap" -}}
{{- if empty .Values.existingConfigmap -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Get the configuration ConfigMap name.
*/}}
{{- define "qdrant.configmapName" -}}
{{- if .Values.existingConfigmap -}}
    {{- tpl .Values.existingConfigmap $ -}}
{{- else -}}
    {{- printf "%s-configuration" (include "common.names.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/*
Merged Qdrant configuration: configuration wins over commonConfiguration
*/}}
{{- define "qdrant.configuration" -}}
{{- $common := include "common.tplvalues.render" (dict "value" .Values.commonConfiguration "context" $) | fromYaml -}}
{{- $custom := include "common.tplvalues.render" (dict "value" .Values.configuration "context" $) | fromYaml -}}
{{- mergeOverwrite (dict) $common $custom | toYaml -}}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "qdrant.validateValues" -}}
{{- $messages := list -}}
{{- if and .Values.auth.enabled (not .Values.auth.existingSecret) -}}
{{- $messages = append $messages "qdrant: auth.existingSecret is required; this chart never generates API keys.\n    Create a Secret holding the key \"api-key\" (see auth.existingSecretApiKeyKey) and set auth.existingSecret\n    to its name (or set auth.enabled=false to run without an API key)." -}}
{{- end -}}
{{- if gt (int64 .Values.replicaCount) 1 -}}
{{- $messages = append $messages "qdrant: replicaCount must be 0 or 1; this chart runs Qdrant standalone only (no distributed mode)." -}}
{{- end -}}
{{- if $messages -}}
{{- printf "\nVALUES VALIDATION:\n%s" (join "\n" $messages) | fail -}}
{{- end -}}
{{- end -}}
