{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow bitnami/charts/bitnami/postgresql (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Create a global name for the chart to use and parse with other naming functions
Please use instead of "common.names.fullname" to preserve support for .Values.global.postgresql.fullnameOverride
*/}}
{{- define "postgresql.v1.chart.fullname" -}}
{{- default (include "common.names.fullname" .) ((.Values.global).postgresql).fullnameOverride -}}
{{- end -}}

{{/*
Fully qualified name of the PostgreSQL objects. Standalone only, so it is the chart fullname (as Bitnami does in standalone mode).
*/}}
{{- define "postgresql.v1.primary.fullname" -}}
{{- include "postgresql.v1.chart.fullname" . -}}
{{- end -}}

{{/*
Create the default FQDN for PostgreSQL primary headless service
We truncate at 63 chars because of the DNS naming spec.
*/}}
{{- define "postgresql.v1.primary.svc.headless" -}}
{{- printf "%s-hl" (include "postgresql.v1.primary.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Return the proper PostgreSQL image name
*/}}
{{- define "postgresql.v1.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Custom queries for postgres_exporter: metrics.customMetrics plus the built-in replication slot query.
Empty when there is nothing to run.
*/}}
{{- define "postgresql.v1.metrics.customMetrics" -}}
{{- $queries := deepCopy (default (dict) .Values.metrics.customMetrics) -}}
{{- if .Values.metrics.replicationSlotMetrics -}}
{{- $_ := set $queries "pg_slot" (dict
  "query" "SELECT slot_name, slot_type, CASE WHEN active THEN 1 ELSE 0 END AS active, COALESCE(pg_wal_lsn_diff(CASE WHEN pg_is_in_recovery() THEN pg_last_wal_receive_lsn() ELSE pg_current_wal_lsn() END, restart_lsn), 0) AS retained_wal_bytes FROM pg_replication_slots"
  "metrics" (list
    (dict "slot_name" (dict "usage" "LABEL" "description" "Name of the replication slot"))
    (dict "slot_type" (dict "usage" "LABEL" "description" "physical or logical"))
    (dict "active" (dict "usage" "GAUGE" "description" "1 when a consumer is connected to the slot"))
    (dict "retained_wal_bytes" (dict "usage" "GAUGE" "description" "WAL bytes kept on disk for the slot (current LSN minus restart_lsn)"))
  )) -}}
{{- end -}}
{{- if $queries -}}
{{- toYaml $queries -}}
{{- end -}}
{{- end -}}

{{/*
Return the proper PostgreSQL metrics image name
*/}}
{{- define "postgresql.v1.metrics.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.metrics.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "postgresql.v1.imagePullSecrets" -}}
{{ include "common.images.renderPullSecrets" (dict "images" (list .Values.image .Values.metrics.image) "context" $) }}
{{- end -}}

{{/*
Return the name of the bootstrap superuser (POSTGRES_USER)
*/}}
{{- define "postgresql.v1.username" -}}
{{- coalesce (((.Values.global).postgresql).auth).username .Values.auth.username "postgres" -}}
{{- end -}}

{{/*
Return the name for a custom database to create
*/}}
{{- define "postgresql.v1.database" -}}
{{- $db := coalesce (((.Values.global).postgresql).auth).database .Values.auth.database -}}
{{- if $db -}}
    {{- tpl $db $ -}}
{{- end -}}
{{- end -}}

{{/*
Get the password secret. There is no chart-managed secret: the value is required.
*/}}
{{- define "postgresql.v1.secretName" -}}
{{- $secret := coalesce (((.Values.global).postgresql).auth).existingSecret .Values.auth.existingSecret -}}
{{- if $secret -}}
    {{- tpl $secret $ -}}
{{- end -}}
{{- end -}}

{{/*
Get the key that holds the superuser password inside the existing secret.
"postgres" superuser -> adminPasswordKey, custom superuser -> userPasswordKey (Bitnami key names).
*/}}
{{- define "postgresql.v1.passwordKey" -}}
{{- $gkeys := ((((.Values.global).postgresql).auth).secretKeys) | default dict -}}
{{- if eq (include "postgresql.v1.username" .) "postgres" -}}
    {{- tpl (coalesce $gkeys.adminPasswordKey .Values.auth.secretKeys.adminPasswordKey "postgres-password") $ -}}
{{- else -}}
    {{- tpl (coalesce $gkeys.userPasswordKey .Values.auth.secretKeys.userPasswordKey "password") $ -}}
{{- end -}}
{{- end -}}

{{/*
Directory where the existing secret is mounted when auth.usePasswordFiles=true
*/}}
{{- define "postgresql.v1.secretsDir" -}}
/opt/starci/postgresql/secrets
{{- end -}}

{{/*
Return PostgreSQL service port
*/}}
{{- define "postgresql.v1.service.port" -}}
{{- coalesce ((((.Values.global).postgresql).service).ports).postgresql .Values.primary.service.ports.postgresql -}}
{{- end -}}

{{/*
Return true if the chart renders its own configuration ConfigMap (main config wrapper + pg_hba)
*/}}
{{- define "postgresql.v1.primary.createConfigmap" -}}
{{- if and (or .Values.primary.configuration .Values.primary.pgHbaConfiguration .Values.primary.extendedConfiguration .Values.primary.existingExtendedConfigmap) (not .Values.primary.existingConfigmap) -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Get the configuration ConfigMap name.
*/}}
{{- define "postgresql.v1.primary.configmapName" -}}
{{- if .Values.primary.existingConfigmap -}}
    {{- tpl .Values.primary.existingConfigmap $ -}}
{{- else -}}
    {{- printf "%s-configuration" (include "postgresql.v1.primary.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/*
Return true if a configuration ConfigMap is mounted (chart-made or existing) and passed with -c config_file
*/}}
{{- define "postgresql.v1.primary.mountConfigurationCM" -}}
{{- if or (include "postgresql.v1.primary.createConfigmap" .) .Values.primary.existingConfigmap -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Return true if the chart renders its own extended configuration ConfigMap
*/}}
{{- define "postgresql.v1.primary.createExtendedConfigmap" -}}
{{- if and .Values.primary.extendedConfiguration (not .Values.primary.existingExtendedConfigmap) -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Get the extended configuration ConfigMap name.
*/}}
{{- define "postgresql.v1.primary.extendedConfigmapName" -}}
{{- if .Values.primary.existingExtendedConfigmap -}}
    {{- tpl .Values.primary.existingExtendedConfigmap $ -}}
{{- else -}}
    {{- printf "%s-extended-configuration" (include "postgresql.v1.primary.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/*
Paths used by the configuration mounts
*/}}
{{- define "postgresql.v1.confDir" -}}
/opt/starci/postgresql/conf
{{- end -}}
{{- define "postgresql.v1.extendedConfDir" -}}
/opt/starci/postgresql/conf.d
{{- end -}}

{{/*
Return true if the chart renders the initdb scripts ConfigMap (inline scripts and/or the extensions script)
*/}}
{{- define "postgresql.v1.initdb.createConfigmap" -}}
{{- if or (and .Values.primary.initdb.scripts (not .Values.primary.initdb.scriptsConfigMap)) .Values.primary.extensions -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Return true if anything is projected into /docker-entrypoint-initdb.d
*/}}
{{- define "postgresql.v1.initdb.mount" -}}
{{- if or (include "postgresql.v1.initdb.createConfigmap" .) .Values.primary.initdb.scriptsConfigMap .Values.primary.initdb.scriptsSecret -}}
    {{- true -}}
{{- end -}}
{{- end -}}

{{/*
Get the initialization scripts ConfigMap name.
*/}}
{{- define "postgresql.v1.initdb.scriptsCM" -}}
{{- printf "%s-init-scripts" (include "postgresql.v1.primary.fullname" .) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "postgresql.v1.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "postgresql.v1.chart.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
pg_isready command used by the probes
*/}}
{{- define "postgresql.v1.pgIsReady" -}}
{{- $db := include "postgresql.v1.database" . -}}
exec pg_isready -U {{ include "postgresql.v1.username" . | quote }} {{- if $db }} -d {{ printf "dbname=%s" $db | quote }}{{- end }} -h 127.0.0.1 -p {{ .Values.containerPorts.postgresql }}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "postgresql.v1.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "postgresql.v1.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "postgresql.v1.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}

{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/*
Validate values of PostgreSQL - credentials must come from an existing secret
*/}}
{{- define "postgresql.v1.validateValues.existingSecret" -}}
{{- if not (include "postgresql.v1.secretName" .) -}}
postgresql: auth.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ include "postgresql.v1.passwordKey" . }}" (the password of
    user "{{ include "postgresql.v1.username" . }}") and set auth.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/*
Validate values of PostgreSQL - standalone only
*/}}
{{- define "postgresql.v1.validateValues.replicaCount" -}}
{{- if gt (int .Values.primary.replicaCount) 1 -}}
postgresql: primary.replicaCount
    Only 0 or 1 is supported: this chart deploys a single standalone PostgreSQL.
{{- end -}}
{{- end -}}
