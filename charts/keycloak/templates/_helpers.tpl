{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow bitnami/charts/bitnami/keycloak (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper Keycloak image name
*/}}
{{- define "keycloak.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "keycloak.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" .) -}}
{{- end -}}

{{/*
Create a default fully qualified headless service name.
*/}}
{{- define "keycloak.headless.serviceName" -}}
{{- printf "%s-headless" (include "common.names.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Create the name of the service account to use
*/}}
{{- define "keycloak.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Return the secret containing the Keycloak admin password (existing secret only, never chart-made)
*/}}
{{- define "keycloak.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret . -}}
{{- end -}}
{{- end -}}

{{/*
Return the secret key that contains the Keycloak admin password
*/}}
{{- define "keycloak.secretKey" -}}
{{- default "admin-password" (tpl (.Values.auth.passwordSecretKey | toString) .) -}}
{{- end -}}

{{/*
Return the Database hostname
*/}}
{{- define "keycloak.database.host" -}}
{{- tpl .Values.externalDatabase.host . -}}
{{- end -}}

{{/*
Return the Database port
*/}}
{{- define "keycloak.database.port" -}}
{{- .Values.externalDatabase.port -}}
{{- end -}}

{{/*
Return the Database database name
*/}}
{{- define "keycloak.database.name" -}}
{{- tpl .Values.externalDatabase.database . -}}
{{- end -}}

{{/*
Return the Database user
*/}}
{{- define "keycloak.database.user" -}}
{{- tpl .Values.externalDatabase.user . -}}
{{- end -}}

{{/*
Return the Database schema
*/}}
{{- define "keycloak.database.schema" -}}
{{- default "public" .Values.externalDatabase.schema -}}
{{- end -}}

{{/*
Return the Database secret name (existing secret only)
*/}}
{{- define "keycloak.database.secretName" -}}
{{- if .Values.externalDatabase.existingSecret -}}
    {{- tpl .Values.externalDatabase.existingSecret . -}}
{{- end -}}
{{- end -}}

{{/*
Return the Database secret key with the password
*/}}
{{- define "keycloak.database.secretPasswordKey" -}}
{{- default "db-password" (tpl (.Values.externalDatabase.existingSecretPasswordKey | toString) .) -}}
{{- end -}}

{{/*
Return the Database secret key with the user name
*/}}
{{- define "keycloak.database.secretUserKey" -}}
{{- tpl (.Values.externalDatabase.existingSecretUserKey | toString) . -}}
{{- end -}}

{{/*
Return the public hostname (KC_HOSTNAME): `hostname`, else the ingress URL, else empty
*/}}
{{- define "keycloak.hostname" -}}
{{- if .Values.hostname -}}
    {{- tpl .Values.hostname . -}}
{{- else if and .Values.ingress.enabled .Values.ingress.hostname -}}
    {{- printf "%s://%s%s" (ternary "https" "http" (or .Values.ingress.tls (not (empty .Values.proxyHeaders)))) (tpl .Values.ingress.hostname .) (tpl .Values.ingress.path .) | trimSuffix "/" -}}
{{- end -}}
{{- end -}}

{{/*
Return the realm import ConfigMap name
*/}}
{{- define "keycloak.realmImport.configmapName" -}}
{{- if .Values.realmImport.existingConfigmap -}}
    {{- tpl .Values.realmImport.existingConfigmap . -}}
{{- else -}}
    {{- printf "%s-realms" (include "common.names.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "keycloak.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "keycloak.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "keycloak.validateValues.database" .) -}}
{{- $messages := append $messages (include "keycloak.validateValues.replicaCount" .) -}}
{{- $messages := append $messages (include "keycloak.validateValues.realmImport" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}
{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of Keycloak - the admin password must come from an existing secret */}}
{{- define "keycloak.validateValues.existingSecret" -}}
{{- if not (include "keycloak.secretName" .) -}}
keycloak: auth.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ include "keycloak.secretKey" . }}" and set auth.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/* Validate values of Keycloak - external database */}}
{{- define "keycloak.validateValues.database" -}}
{{- if not .Values.externalDatabase.host -}}
keycloak: externalDatabase.host is required; this chart never bundles PostgreSQL.
    Install the starci postgresql chart (or any PostgreSQL) and set externalDatabase.host to its Service.
{{- end -}}
{{- if not (include "keycloak.database.secretName" .) }}
keycloak: externalDatabase.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ include "keycloak.database.secretPasswordKey" . }}" and set externalDatabase.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/* Validate values of Keycloak - single instance */}}
{{- define "keycloak.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
keycloak: replicaCount
    Only 0 or 1 is supported: this chart runs a single Keycloak with a local cache (no Infinispan cluster).
{{- end -}}
{{- end -}}

{{/* Validate values of Keycloak - realm import source */}}
{{- define "keycloak.validateValues.realmImport" -}}
{{- if and .Values.realmImport.enabled (not .Values.realmImport.existingConfigmap) (empty .Values.realmImport.realms) -}}
keycloak: realmImport
    realmImport.enabled needs realmImport.existingConfigmap or at least one entry in realmImport.realms.
{{- end -}}
{{- end -}}
