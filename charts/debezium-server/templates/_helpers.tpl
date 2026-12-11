{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow the Bitnami chart conventions (bitnami/charts, Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper Debezium Server image name
*/}}
{{- define "debezium-server.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "debezium-server.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "debezium-server.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Return the application.properties ConfigMap name
*/}}
{{- define "debezium-server.configmapName" -}}
{{- if .Values.existingConfigmap -}}
    {{- tpl .Values.existingConfigmap $ -}}
{{- else -}}
    {{- include "common.names.fullname" . -}}
{{- end -}}
{{- end -}}

{{/*
Return the PostgreSQL password Secret name (existing secret only, never chart-made)
*/}}
{{- define "debezium-server.source.secretName" -}}
{{- if .Values.source.postgresql.existingSecret -}}
    {{- tpl .Values.source.postgresql.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Return the Redis password Secret name (existing secret only, optional)
*/}}
{{- define "debezium-server.sink.secretName" -}}
{{- if .Values.sink.redis.existingSecret -}}
    {{- tpl .Values.sink.redis.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Return "true" when the workload is a StatefulSet (file offsets)
*/}}
{{- define "debezium-server.isStatefulSet" -}}
{{- if eq .Values.offsetStorage.type "file" -}}
true
{{- end -}}
{{- end -}}

{{/*
Render application.properties. Passwords are never written: they are ${ENV} references resolved by Quarkus
from variables filled by secretKeyRef.
*/}}
{{- define "debezium-server.applicationProperties" -}}
{{- $pg := .Values.source.postgresql -}}
{{- $redis := .Values.sink.redis -}}
# Sink: Redis streams
debezium.sink.type=redis
debezium.sink.redis.address={{ tpl $redis.address . }}
{{- if $redis.user }}
debezium.sink.redis.user={{ $redis.user }}
{{- end }}
{{- if include "debezium-server.sink.secretName" . }}
debezium.sink.redis.password=${DEBEZIUM_SINK_REDIS_PASSWORD}
{{- end }}
debezium.sink.redis.ssl.enabled={{ $redis.ssl }}
debezium.sink.redis.message.format={{ $redis.messageFormat }}
debezium.sink.redis.memory.threshold.percentage={{ $redis.memoryThresholdPercentage }}
# Source: PostgreSQL
debezium.source.connector.class=io.debezium.connector.postgresql.PostgresConnector
debezium.source.database.hostname={{ tpl $pg.host . }}
debezium.source.database.port={{ $pg.port }}
debezium.source.database.user={{ tpl $pg.user . }}
debezium.source.database.password=${DEBEZIUM_SOURCE_DATABASE_PASSWORD}
debezium.source.database.dbname={{ tpl $pg.database . }}
debezium.source.database.sslmode={{ $pg.sslMode }}
debezium.source.topic.prefix={{ $pg.topicPrefix }}
debezium.source.plugin.name={{ $pg.plugin }}
debezium.source.slot.name={{ $pg.slotName }}
debezium.source.publication.name={{ $pg.publicationName }}
debezium.source.publication.autocreate.mode={{ $pg.publicationAutocreateMode }}
debezium.source.snapshot.mode={{ $pg.snapshotMode }}
{{- if $pg.tableIncludeList }}
debezium.source.table.include.list={{ $pg.tableIncludeList }}
{{- end }}
# Offsets
{{- if eq .Values.offsetStorage.type "redis" }}
debezium.source.offset.storage=io.debezium.storage.redis.offset.RedisOffsetBackingStore
debezium.source.offset.storage.redis.address={{ tpl $redis.address . }}
{{- if $redis.user }}
debezium.source.offset.storage.redis.user={{ $redis.user }}
{{- end }}
{{- if include "debezium-server.sink.secretName" . }}
debezium.source.offset.storage.redis.password=${DEBEZIUM_SINK_REDIS_PASSWORD}
{{- end }}
debezium.source.offset.storage.redis.ssl.enabled={{ $redis.ssl }}
debezium.source.offset.storage.redis.key={{ .Values.offsetStorage.redis.key }}
{{- else }}
debezium.source.offset.storage=org.apache.kafka.connect.storage.FileOffsetBackingStore
debezium.source.offset.storage.file.filename=/debezium/data/offsets.dat
{{- end }}
debezium.source.offset.flush.interval.ms={{ .Values.offsetStorage.flushIntervalMs | int64 }}
{{- if $redis.streamName }}
# One stream for every table
debezium.transforms=stream
debezium.transforms.stream.type=org.apache.kafka.connect.transforms.RegexRouter
debezium.transforms.stream.regex=.*
debezium.transforms.stream.replacement={{ tpl $redis.streamName . }}
{{- end }}
# Quarkus
quarkus.http.port={{ .Values.containerPorts.http }}
quarkus.log.level={{ .Values.logLevel }}
quarkus.log.console.json={{ .Values.logJson }}
{{- if .Values.extraProperties }}
# Extra properties
{{- range $key, $value := .Values.extraProperties }}
{{ $key }}={{ tpl ($value | toString) $ }}
{{- end }}
{{- end }}
{{- end -}}

{{/*
Pod template shared by the Deployment (redis offsets) and the StatefulSet (file offsets)
*/}}
{{- define "debezium-server.podTemplate" -}}
{{- $podLabels := include "common.tplvalues.merge" ( dict "values" ( list .Values.podLabels .Values.commonLabels ) "context" . ) }}
metadata:
  annotations:
    {{- if not .Values.existingConfigmap }}
    checksum/configmap: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
    {{- end }}
    {{- if .Values.podAnnotations }}
    {{- include "common.tplvalues.render" (dict "value" .Values.podAnnotations "context" $) | nindent 4 }}
    {{- end }}
  labels: {{- include "common.labels.standard" ( dict "customLabels" $podLabels "context" $ ) | nindent 4 }}
    app.kubernetes.io/component: debezium-server
spec:
  serviceAccountName: {{ template "debezium-server.serviceAccountName" . }}
  {{- include "debezium-server.imagePullSecrets" . | nindent 2 }}
  automountServiceAccountToken: {{ .Values.automountServiceAccountToken }}
  {{- if .Values.hostAliases }}
  hostAliases: {{- include "common.tplvalues.render" (dict "value" .Values.hostAliases "context" $) | nindent 4 }}
  {{- end }}
  {{- if .Values.affinity }}
  affinity: {{- include "common.tplvalues.render" ( dict "value" .Values.affinity "context" $) | nindent 4 }}
  {{- else }}
  affinity:
    podAffinity: {{- include "common.affinities.pods" (dict "type" .Values.podAffinityPreset "component" "debezium-server" "customLabels" $podLabels "context" $) | nindent 6 }}
    podAntiAffinity: {{- include "common.affinities.pods" (dict "type" .Values.podAntiAffinityPreset "component" "debezium-server" "customLabels" $podLabels "context" $) | nindent 6 }}
    nodeAffinity: {{- include "common.affinities.nodes" (dict "type" .Values.nodeAffinityPreset.type "key" .Values.nodeAffinityPreset.key "values" .Values.nodeAffinityPreset.values) | nindent 6 }}
  {{- end }}
  {{- if .Values.nodeSelector }}
  nodeSelector: {{- include "common.tplvalues.render" ( dict "value" .Values.nodeSelector "context" $) | nindent 4 }}
  {{- end }}
  {{- if .Values.tolerations }}
  tolerations: {{- include "common.tplvalues.render" (dict "value" .Values.tolerations "context" .) | nindent 4 }}
  {{- end }}
  {{- if .Values.priorityClassName }}
  priorityClassName: {{ .Values.priorityClassName | quote }}
  {{- end }}
  {{- if .Values.schedulerName }}
  schedulerName: {{ .Values.schedulerName }}
  {{- end }}
  {{- if .Values.topologySpreadConstraints }}
  topologySpreadConstraints: {{- include "common.tplvalues.render" (dict "value" .Values.topologySpreadConstraints "context" .) | nindent 4 }}
  {{- end }}
  {{- if .Values.podSecurityContext.enabled }}
  securityContext: {{- include "common.compatibility.renderSecurityContext" (dict "secContext" .Values.podSecurityContext "context" $) | nindent 4 }}
  {{- end }}
  terminationGracePeriodSeconds: {{ .Values.terminationGracePeriodSeconds }}
  {{- if .Values.dnsPolicy }}
  dnsPolicy: {{ .Values.dnsPolicy | quote }}
  {{- end }}
  {{- if .Values.dnsConfig }}
  dnsConfig: {{- include "common.tplvalues.render" (dict "value" .Values.dnsConfig "context" $) | nindent 4 }}
  {{- end }}
  {{- if .Values.initContainers }}
  initContainers: {{- include "common.tplvalues.render" (dict "value" .Values.initContainers "context" $) | nindent 4 }}
  {{- end }}
  containers:
    - name: debezium-server
      image: {{ template "debezium-server.image" . }}
      imagePullPolicy: {{ .Values.image.pullPolicy }}
      {{- if and .Values.lifecycleHooks (not .Values.diagnosticMode.enabled) }}
      lifecycle: {{- include "common.tplvalues.render" (dict "value" .Values.lifecycleHooks "context" $) | nindent 8 }}
      {{- end }}
      {{- if .Values.containerSecurityContext.enabled }}
      securityContext: {{- include "common.compatibility.renderSecurityContext" (dict "secContext" .Values.containerSecurityContext "context" $) | nindent 8 }}
      {{- end }}
      {{- if .Values.diagnosticMode.enabled }}
      command: {{- include "common.tplvalues.render" (dict "value" .Values.diagnosticMode.command "context" $) | nindent 8 }}
      args: {{- include "common.tplvalues.render" (dict "value" .Values.diagnosticMode.args "context" $) | nindent 8 }}
      {{- else }}
      {{- if .Values.command }}
      command: {{- include "common.tplvalues.render" (dict "value" .Values.command "context" $) | nindent 8 }}
      {{- end }}
      {{- if .Values.args }}
      args: {{- include "common.tplvalues.render" (dict "value" .Values.args "context" $) | nindent 8 }}
      {{- end }}
      {{- end }}
      env:
        - name: DEBEZIUM_SOURCE_DATABASE_PASSWORD
          valueFrom:
            secretKeyRef:
              name: {{ include "debezium-server.source.secretName" . }}
              key: {{ .Values.source.postgresql.existingSecretPasswordKey }}
        {{- if include "debezium-server.sink.secretName" . }}
        - name: DEBEZIUM_SINK_REDIS_PASSWORD
          valueFrom:
            secretKeyRef:
              name: {{ include "debezium-server.sink.secretName" . }}
              key: {{ .Values.sink.redis.existingSecretPasswordKey }}
        {{- end }}
        {{- if .Values.javaOpts }}
        - name: JAVA_OPTS
          value: {{ .Values.javaOpts | quote }}
        {{- end }}
        {{- if .Values.metrics.enabled }}
        - name: JMX_EXPORTER_PORT
          value: {{ .Values.metrics.containerPort | quote }}
        {{- end }}
        {{- if .Values.extraEnvVars }}
        {{- include "common.tplvalues.render" (dict "value" .Values.extraEnvVars "context" $) | nindent 8 }}
        {{- end }}
      {{- if or .Values.extraEnvVarsCM .Values.extraEnvVarsSecret }}
      envFrom:
        {{- if .Values.extraEnvVarsCM }}
        - configMapRef:
            name: {{ include "common.tplvalues.render" (dict "value" .Values.extraEnvVarsCM "context" $) }}
        {{- end }}
        {{- if .Values.extraEnvVarsSecret }}
        - secretRef:
            name: {{ include "common.tplvalues.render" (dict "value" .Values.extraEnvVarsSecret "context" $) }}
        {{- end }}
      {{- end }}
      ports:
        - name: http
          containerPort: {{ .Values.containerPorts.http }}
          protocol: TCP
        {{- if .Values.metrics.enabled }}
        - name: metrics
          containerPort: {{ .Values.metrics.containerPort }}
          protocol: TCP
        {{- end }}
        {{- if .Values.extraContainerPorts }}
        {{- include "common.tplvalues.render" (dict "value" .Values.extraContainerPorts "context" $) | nindent 8 }}
        {{- end }}
      {{- if .Values.resources }}
      resources: {{- toYaml .Values.resources | nindent 8 }}
      {{- else if ne .Values.resourcesPreset "none" }}
      resources: {{- include "common.resources.preset" (dict "type" .Values.resourcesPreset) | nindent 8 }}
      {{- end }}
      {{- if not .Values.diagnosticMode.enabled }}
      {{- if .Values.customStartupProbe }}
      startupProbe: {{- include "common.tplvalues.render" (dict "value" .Values.customStartupProbe "context" $) | nindent 8 }}
      {{- else if .Values.startupProbe.enabled }}
      startupProbe: {{- omit .Values.startupProbe "enabled" | toYaml | nindent 8 }}
        httpGet:
          path: /q/health/started
          port: http
      {{- end }}
      {{- if .Values.customLivenessProbe }}
      livenessProbe: {{- include "common.tplvalues.render" (dict "value" .Values.customLivenessProbe "context" $) | nindent 8 }}
      {{- else if .Values.livenessProbe.enabled }}
      livenessProbe: {{- omit .Values.livenessProbe "enabled" | toYaml | nindent 8 }}
        httpGet:
          path: /q/health/live
          port: http
      {{- end }}
      {{- if .Values.customReadinessProbe }}
      readinessProbe: {{- include "common.tplvalues.render" (dict "value" .Values.customReadinessProbe "context" $) | nindent 8 }}
      {{- else if .Values.readinessProbe.enabled }}
      readinessProbe: {{- omit .Values.readinessProbe "enabled" | toYaml | nindent 8 }}
        httpGet:
          path: /q/health/ready
          port: http
      {{- end }}
      {{- end }}
      volumeMounts:
        - name: empty-dir
          mountPath: /tmp
          subPath: tmp-dir
        - name: configuration
          mountPath: /debezium/config/application.properties
          subPath: application.properties
          readOnly: true
        {{- if and (include "debezium-server.isStatefulSet" .) .Values.offsetStorage.persistence.enabled }}
        - name: data
          mountPath: /debezium/data
        {{- else }}
        - name: empty-dir
          mountPath: /debezium/data
          subPath: data-dir
        {{- end }}
        {{- if .Values.extraVolumeMounts }}
        {{- include "common.tplvalues.render" (dict "value" .Values.extraVolumeMounts "context" $) | nindent 8 }}
        {{- end }}
    {{- if .Values.sidecars }}
    {{- include "common.tplvalues.render" ( dict "value" .Values.sidecars "context" $) | nindent 4 }}
    {{- end }}
  volumes:
    - name: empty-dir
      emptyDir: {}
    - name: configuration
      configMap:
        name: {{ include "debezium-server.configmapName" . }}
    {{- if and (include "debezium-server.isStatefulSet" .) .Values.offsetStorage.persistence.enabled .Values.offsetStorage.persistence.existingClaim }}
    - name: data
      persistentVolumeClaim:
        claimName: {{ tpl .Values.offsetStorage.persistence.existingClaim . }}
    {{- end }}
    {{- if .Values.extraVolumes }}
    {{- include "common.tplvalues.render" (dict "value" .Values.extraVolumes "context" $) | nindent 4 }}
    {{- end }}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "debezium-server.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "debezium-server.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "debezium-server.validateValues.source" .) -}}
{{- $messages := append $messages (include "debezium-server.validateValues.sink" .) -}}
{{- $messages := append $messages (include "debezium-server.validateValues.offsetStorage" .) -}}
{{- $messages := append $messages (include "debezium-server.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}
{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of Debezium Server - the database password comes from an existing secret */}}
{{- define "debezium-server.validateValues.existingSecret" -}}
{{- if not (include "debezium-server.source.secretName" .) -}}
debezium-server: source.postgresql.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the key "{{ .Values.source.postgresql.existingSecretPasswordKey }}" and set source.postgresql.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/* Validate values of Debezium Server - source */}}
{{- define "debezium-server.validateValues.source" -}}
{{- if or (not .Values.source.postgresql.host) (not .Values.source.postgresql.database) -}}
debezium-server: source.postgresql.host and source.postgresql.database are required.
{{- end -}}
{{- end -}}

{{/* Validate values of Debezium Server - sink */}}
{{- define "debezium-server.validateValues.sink" -}}
{{- if not .Values.sink.redis.address -}}
debezium-server: sink.redis.address is required (host:port of the Redis that receives the streams).
{{- end -}}
{{- end -}}

{{/* Validate values of Debezium Server - offset storage */}}
{{- define "debezium-server.validateValues.offsetStorage" -}}
{{- if not (has .Values.offsetStorage.type (list "redis" "file")) -}}
debezium-server: offsetStorage.type
    Only "redis" or "file" is supported.
{{- end -}}
{{- end -}}

{{/* Validate values of Debezium Server - one reader per replication slot */}}
{{- define "debezium-server.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
debezium-server: replicaCount
    Only 0 or 1 is supported: two servers would read the same replication slot.
{{- end -}}
{{- end -}}
