{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Based on bitnami/charts/bitnami/minio templates/_helpers.tpl (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/*
Return the proper MinIO(R) image name
*/}}
{{- define "minio.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper MinIO(R) Client (mc) image name used by the provisioning Job
*/}}
{{- define "minio.provisioning.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.provisioning.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "minio.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image .Values.provisioning.image) "context" $) -}}
{{- end -}}

{{/*
Create the name of the service account to use
*/}}
{{- define "minio.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Name of the Secret holding the root credentials. This chart never creates it.
*/}}
{{- define "minio.secretName" -}}
{{- include "common.tplvalues.render" (dict "value" .Values.auth.existingSecret "context" $) -}}
{{- end -}}

{{- define "minio.rootUserKey" -}}
{{- default "root-user" .Values.auth.rootUserSecretKey -}}
{{- end -}}

{{- define "minio.rootPasswordKey" -}}
{{- default "root-password" .Values.auth.rootPasswordSecretKey -}}
{{- end -}}

{{/*
Directory where the credential files are mounted
*/}}
{{- define "minio.secretsDir" -}}
/opt/starci/minio/secrets
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "minio.validateValues" -}}
{{- $messages := list -}}
{{- if not .Values.auth.existingSecret -}}
{{- $messages = append $messages "minio: auth.existingSecret is required; this chart never generates passwords.\n    Create a Secret holding the keys \"root-user\" and \"root-password\" (see auth.rootUserSecretKey and\n    auth.rootPasswordSecretKey) and set auth.existingSecret to its name." -}}
{{- end -}}
{{- if gt (int64 .Values.replicaCount) 1 -}}
{{- $messages = append $messages "minio: replicaCount must be 0 or 1; this chart runs MinIO(R) standalone only." -}}
{{- end -}}
{{- range .Values.provisioning.buckets -}}
{{- if not (has (toString (default "Unchanged" .versioning)) (list "Versioned" "Suspended" "Unchanged" "true" "false")) -}}
{{- $messages = append $messages (printf "minio: provisioning.buckets[%s].versioning must be Versioned, Suspended or Unchanged." .name) -}}
{{- end -}}
{{- if and .policy (not (has .policy (list "none" "download" "upload" "public"))) -}}
{{- $messages = append $messages (printf "minio: provisioning.buckets[%s].policy must be none, download, upload or public." .name) -}}
{{- end -}}
{{- end -}}
{{- if $messages -}}
{{- printf "\nVALUES VALIDATION:\n%s" (join "\n" $messages) | fail -}}
{{- end -}}
{{- end -}}
