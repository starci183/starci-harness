{{/* The containers of the backup and the restore: the database's own client, Python's SQLite for Grafana, mc for the bucket. */}}
{{- define "monitor.backup.postgres" -}}
image: {{ .Values.backup.postgresImage | quote }}
{{ include "monitor.containerSecurity" . }}
  runAsUser: 999
env:
  - {name: PGHOST, value: {{ printf "%s-postgresql" .Release.Name | quote }}}
  - {name: PGDATABASE, value: {{ .Values.postgresql.auth.database | quote }}}
  - {name: PGUSER, value: {{ .Values.postgresql.auth.username | quote }}}
  - name: PGPASSWORD
    valueFrom: {secretKeyRef: {name: {{ .Values.postgresql.auth.existingSecret | quote }}, key: password}}
resources: {{- toYaml .Values.backup.resources | nindent 2 }}
volumeMounts:
  - {name: work, mountPath: /work}
  - {name: tmp, mountPath: /tmp}
{{- end -}}

{{- define "monitor.backup.sqlite" -}}
image: {{ include "monitor.image" (dict "ctx" . "image" .Values.glitchtip.image) }}
{{ include "monitor.containerSecurity" . }}
resources: {{- toYaml .Values.backup.resources | nindent 2 }}
volumeMounts:
  - {name: work, mountPath: /work}
  - {name: grafana, mountPath: /grafana}
  - {name: tmp, mountPath: /tmp}
{{- end -}}

{{- define "monitor.backup.mc" -}}
image: {{ include "monitor.image" (dict "ctx" . "image" .Values.backup.image) }}
{{ include "monitor.containerSecurity" . }}
  runAsUser: 10001
command: ["/bin/sh", "-ec"]
env:
  - {name: MC_CONFIG_DIR, value: /tmp/.mc}
  - {name: S3_ENDPOINT, value: {{ .Values.backup.s3.endpoint | quote }}}
  - {name: S3_BUCKET, value: {{ .Values.backup.s3.bucket | quote }}}
  - name: S3_ACCESS_KEY
    valueFrom: {secretKeyRef: {name: {{ .Values.backup.s3.existingSecret | quote }}, key: access-key}}
  - name: S3_SECRET_KEY
    valueFrom: {secretKeyRef: {name: {{ .Values.backup.s3.existingSecret | quote }}, key: secret-key}}
resources: {{- toYaml .Values.backup.resources | nindent 2 }}
volumeMounts:
  - {name: work, mountPath: /work}
  - {name: tmp, mountPath: /tmp}
{{- end -}}

{{- define "monitor.backup.volumes" -}}
- name: work
  emptyDir: {sizeLimit: 2Gi}
- name: tmp
  emptyDir: {sizeLimit: 64Mi}
- name: grafana
  {{- if .Values.grafana.enabled }}
  persistentVolumeClaim: {claimName: {{ include "monitor.name" (dict "ctx" . "part" "grafana") }}}
  {{- else }}
  emptyDir: {}
  {{- end }}
{{- end -}}
