{{/*
Copyright StarCi. All Rights Reserved.
SPDX-License-Identifier: Apache-2.0
*/}}

{{/*
Resource name: the release name (one release is one job) unless fullnameOverride is set.
*/}}
{{- define "job.fullname" -}}
{{- default .Release.Name .Values.fullnameOverride | trunc 52 | trimSuffix "-" -}}
{{- end -}}

{{/*
Name of the Job object: in plain job mode the revision is appended so an upgrade
creates a new Job instead of failing on the immutable pod template.
*/}}
{{- define "job.jobName" -}}
{{- if and (eq .Values.mode "job") .Values.appendRevision (not .Values.hook.enabled) -}}
{{- printf "%s-%d" (include "job.fullname" .) (int .Release.Revision) | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- include "job.fullname" . -}}
{{- end -}}
{{- end -}}

{{- define "job.component" -}}
{{- default "job" .Values.component -}}
{{- end -}}

{{/*
Resolved image tag: image.tag rendered as a template (so a parent can pass "{{ .Values.global.image.tag }}"
down), else global.image.tag. Empty when neither is set.
*/}}
{{- define "job.imageTag" -}}
{{- $tag := tpl (toString (default "" .Values.image.tag)) . -}}
{{- if not $tag -}}
{{- $tag = tpl (toString (default "" (dig "image" "tag" "" .Values.global))) . -}}
{{- end -}}
{{- $tag -}}
{{- end -}}

{{- define "job.version" -}}
{{- $image := .Values.image -}}
{{- $tag := include "job.imageTag" . -}}
{{- if $tag -}}
{{- include "common.labels.value" $tag -}}
{{- else if $image.digest -}}
{{- include "common.labels.value" (trimPrefix "sha256:" $image.digest | trunc 12) -}}
{{- else -}}
{{- include "common.labels.value" .Chart.AppVersion -}}
{{- end -}}
{{- end -}}

{{/*
Labels for every object. Usage: include "job.labels" (dict "extra" map "context" $)
*/}}
{{- define "job.labels" -}}
{{- $ctx := .context -}}
{{- $own := dict "app.kubernetes.io/component" (include "job.component" $ctx) "app.kubernetes.io/version" (include "job.version" $ctx) -}}
{{- with $ctx.Values.partOf -}}
{{- $_ := set $own "app.kubernetes.io/part-of" . -}}
{{- end -}}
{{- $custom := include "common.tplvalues.merge" (dict "values" (list (default (dict) .extra) $ctx.Values.commonLabels $own) "context" $ctx) | fromYaml -}}
{{- include "common.labels.standard" (dict "customLabels" $custom "context" $ctx) -}}
{{- end -}}

{{/*
Selector labels: name, instance and component only.
*/}}
{{- define "job.selectorLabels" -}}
{{- include "common.labels.matchLabels" (dict "customLabels" (dict) "context" .) }}
app.kubernetes.io/component: {{ include "job.component" . }}
{{- end -}}

{{/*
Annotations block from extra + commonAnnotations; empty when both are empty.
*/}}
{{- define "job.annotations" -}}
{{- $ctx := .context -}}
{{- if or .extra $ctx.Values.commonAnnotations -}}
{{- $merged := include "common.tplvalues.merge" (dict "values" (list (default (dict) .extra) $ctx.Values.commonAnnotations) "context" $ctx) -}}
annotations: {{- include "common.tplvalues.render" (dict "value" $merged "context" $ctx) | nindent 2 }}
{{- end -}}
{{- end -}}

{{/*
Hook annotations of the Job itself (map, empty when hook is off).
*/}}
{{- define "job.hookAnnotations" -}}
{{- if and .Values.hook.enabled (eq .Values.mode "job") -}}
helm.sh/hook: {{ .Values.hook.events | quote }}
helm.sh/hook-weight: {{ .Values.hook.weight | toString | quote }}
helm.sh/hook-delete-policy: {{ .Values.hook.deletePolicy | quote }}
{{- end -}}
{{- end -}}

{{/*
Annotations for objects the Job depends on (config, ServiceAccount, RBAC). With a hook
they become hooks of the same events at weight - 1, so they exist before the Job even
on pre-install. Usage: include "job.dependencyAnnotations" (dict "extra" map "context" $)
*/}}
{{- define "job.dependencyAnnotations" -}}
{{- $ctx := .context -}}
{{- $ann := deepCopy (default (dict) .extra) -}}
{{- if and $ctx.Values.hook.enabled (eq $ctx.Values.mode "job") -}}
{{- $_ := set $ann "helm.sh/hook" $ctx.Values.hook.events -}}
{{- $_ := set $ann "helm.sh/hook-weight" (toString (sub (int $ctx.Values.hook.weight) 1)) -}}
{{- $_ := set $ann "helm.sh/hook-delete-policy" $ctx.Values.hook.deletePolicy -}}
{{- end -}}
{{- include "job.annotations" (dict "extra" $ann "context" $ctx) -}}
{{- end -}}

{{/*
Validate values.
*/}}
{{- define "job.validateValues" -}}
{{- if not (has .Values.mode (list "job" "cronjob")) -}}
{{- fail (printf "mode must be job or cronjob, got %q" (toString .Values.mode)) -}}
{{- end -}}
{{- if not .Values.image.repository -}}
{{- fail "image.repository is required: set the job image, e.g. --set image.registry=registry.starci.org --set image.repository=<project>/<app> --set image.tag=<version>" -}}
{{- end -}}
{{- if and (not (include "job.imageTag" .)) (not .Values.image.digest) -}}
{{- fail (printf "image.tag, global.image.tag or image.digest is required for %s (the chart never guesses a version)" .Values.image.repository) -}}
{{- end -}}
{{- if not (has .Values.restartPolicy (list "OnFailure" "Never")) -}}
{{- fail (printf "restartPolicy must be OnFailure or Never, got %q" (toString .Values.restartPolicy)) -}}
{{- end -}}
{{- if and .Values.hook.enabled .Values.persistence.enabled (not .Values.persistence.existingClaim) (contains "pre-" .Values.hook.events) -}}
{{- fail "a pre-* hook runs before the chart's PVC exists: set persistence.existingClaim" -}}
{{- end -}}
{{- end -}}

{{- define "job.image" -}}
{{- $root := set (deepCopy .Values.image) "tag" (include "job.imageTag" .) -}}
{{- include "common.images.image" (dict "imageRoot" $root "global" .Values.global) -}}
{{- end -}}

{{- define "job.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "job.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "job.envVarsName" -}}
{{- printf "%s-env" (include "job.fullname" .) -}}
{{- end -}}

{{- define "job.externalSecretTargetName" -}}
{{- if .Values.externalSecret.target.name -}}
{{- tpl .Values.externalSecret.target.name . -}}
{{- else -}}
{{- printf "%s-external" (include "job.fullname" .) -}}
{{- end -}}
{{- end -}}

{{- define "job.envVarsCM.data" -}}
{{- range $k, $v := .Values.envVarsCM }}
{{ $k }}: {{ include "common.tplvalues.render" (dict "value" (toString $v) "context" $) | quote }}
{{- end }}
{{- end -}}

{{- define "job.envVarsSecret.data" -}}
{{- range $k, $v := .Values.envVarsSecret }}
{{ $k }}: {{ include "common.tplvalues.render" (dict "value" (toString $v) "context" $) | quote }}
{{- end }}
{{- end -}}

{{- define "job.checksumAnnotations" -}}
{{- if .Values.envVarsCM }}
checksum/env-configmap: {{ include "job.envVarsCM.data" . | sha256sum }}
{{- end }}
{{- if .Values.envVarsSecret }}
checksum/env-secret: {{ include "job.envVarsSecret.data" . | sha256sum }}
{{- end }}
{{- if .Values.externalSecret.enabled }}
checksum/external-secret: {{ toYaml .Values.externalSecret | sha256sum }}
{{- end }}
{{- end -}}

{{- define "job.envFrom" -}}
{{- $v := .Values -}}
{{- if $v.envVarsCM }}
- configMapRef:
    name: {{ include "job.envVarsName" . }}
{{- end }}
{{- if $v.envVarsSecret }}
- secretRef:
    name: {{ include "job.envVarsName" . }}
{{- end }}
{{- if $v.externalSecret.enabled }}
- secretRef:
    name: {{ include "job.externalSecretTargetName" . }}
{{- end }}
{{- if $v.extraEnvVarsCM }}
- configMapRef:
    name: {{ include "common.tplvalues.render" (dict "value" $v.extraEnvVarsCM "context" $) }}
{{- end }}
{{- if $v.extraEnvVarsSecret }}
- secretRef:
    name: {{ include "common.tplvalues.render" (dict "value" $v.extraEnvVarsSecret "context" $) }}
{{- end }}
{{- range $v.envFromConfigMaps }}
- configMapRef:
    name: {{ include "common.tplvalues.render" (dict "value" . "context" $) }}
{{- end }}
{{- range $v.envFromSecrets }}
- secretRef:
    name: {{ include "common.tplvalues.render" (dict "value" . "context" $) }}
{{- end }}
{{- if $v.extraEnvFrom }}
{{ include "common.tplvalues.render" (dict "value" $v.extraEnvFrom "context" $) }}
{{- end }}
{{- end -}}

{{/*
Job spec shared by the Job and the CronJob's jobTemplate.
*/}}
{{- define "job.jobSpec" -}}
backoffLimit: {{ .Values.backoffLimit }}
{{- if .Values.activeDeadlineSeconds }}
activeDeadlineSeconds: {{ .Values.activeDeadlineSeconds }}
{{- end }}
{{- if .Values.ttlSecondsAfterFinished }}
ttlSecondsAfterFinished: {{ .Values.ttlSecondsAfterFinished }}
{{- end }}
{{- if .Values.parallelism }}
parallelism: {{ .Values.parallelism }}
{{- end }}
{{- if .Values.completions }}
completions: {{ .Values.completions }}
{{- end }}
template:
  metadata:
    labels: {{- include "job.labels" (dict "extra" .Values.podLabels "context" $) | nindent 6 }}
    {{- $checksums := include "job.checksumAnnotations" . }}
    {{- if or $checksums .Values.podAnnotations }}
    annotations:
      {{- if $checksums }}
      {{- $checksums | trim | nindent 6 }}
      {{- end }}
      {{- if .Values.podAnnotations }}
      {{- include "common.tplvalues.render" (dict "value" .Values.podAnnotations "context" $) | nindent 6 }}
      {{- end }}
    {{- end }}
  spec:
    restartPolicy: {{ .Values.restartPolicy }}
    {{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) | nindent 4 }}
    serviceAccountName: {{ include "job.serviceAccountName" . }}
    automountServiceAccountToken: {{ .Values.automountServiceAccountToken }}
    {{- if .Values.hostAliases }}
    hostAliases: {{- include "common.tplvalues.render" (dict "value" .Values.hostAliases "context" $) | nindent 6 }}
    {{- end }}
    {{- if .Values.affinity }}
    affinity: {{- include "common.tplvalues.render" (dict "value" .Values.affinity "context" $) | nindent 6 }}
    {{- else if or .Values.podAffinityPreset .Values.podAntiAffinityPreset .Values.nodeAffinityPreset.type }}
    affinity:
      podAffinity: {{- include "common.affinities.pods" (dict "type" .Values.podAffinityPreset "component" (include "job.component" .) "customLabels" (dict) "context" $) | nindent 8 }}
      podAntiAffinity: {{- include "common.affinities.pods" (dict "type" .Values.podAntiAffinityPreset "component" (include "job.component" .) "customLabels" (dict) "context" $) | nindent 8 }}
      nodeAffinity: {{- include "common.affinities.nodes" (dict "type" .Values.nodeAffinityPreset.type "key" .Values.nodeAffinityPreset.key "values" .Values.nodeAffinityPreset.values) | nindent 8 }}
    {{- end }}
    {{- if .Values.nodeSelector }}
    nodeSelector: {{- include "common.tplvalues.render" (dict "value" .Values.nodeSelector "context" $) | nindent 6 }}
    {{- end }}
    {{- if .Values.tolerations }}
    tolerations: {{- include "common.tplvalues.render" (dict "value" .Values.tolerations "context" $) | nindent 6 }}
    {{- end }}
    {{- if .Values.topologySpreadConstraints }}
    topologySpreadConstraints: {{- include "common.tplvalues.render" (dict "value" .Values.topologySpreadConstraints "context" $) | nindent 6 }}
    {{- end }}
    {{- if .Values.priorityClassName }}
    priorityClassName: {{ .Values.priorityClassName | quote }}
    {{- end }}
    {{- if .Values.terminationGracePeriodSeconds }}
    terminationGracePeriodSeconds: {{ .Values.terminationGracePeriodSeconds }}
    {{- end }}
    {{- if .Values.podSecurityContext.enabled }}
    securityContext: {{- include "common.compatibility.renderSecurityContext" (dict "secContext" .Values.podSecurityContext "context" $) | nindent 6 }}
    {{- end }}
    {{- if .Values.initContainers }}
    initContainers: {{- include "common.tplvalues.render" (dict "value" .Values.initContainers "context" $) | nindent 6 }}
    {{- end }}
    containers:
      - name: {{ include "job.component" . }}
        image: {{ include "job.image" . }}
        imagePullPolicy: {{ .Values.image.pullPolicy | quote }}
        {{- if .Values.containerSecurityContext.enabled }}
        securityContext: {{- include "common.compatibility.renderSecurityContext" (dict "secContext" .Values.containerSecurityContext "context" $) | nindent 10 }}
        {{- end }}
        {{- if .Values.command }}
        command: {{- include "common.tplvalues.render" (dict "value" .Values.command "context" $) | nindent 10 }}
        {{- end }}
        {{- if .Values.args }}
        args: {{- include "common.tplvalues.render" (dict "value" .Values.args "context" $) | nindent 10 }}
        {{- end }}
        {{- if or .Values.podInfoEnvVars .Values.extraEnvVars }}
        env:
          {{- if .Values.podInfoEnvVars }}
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
          - name: NODE_NAME
            valueFrom:
              fieldRef:
                fieldPath: spec.nodeName
          {{- end }}
          {{- if .Values.extraEnvVars }}
          {{- include "common.tplvalues.render" (dict "value" .Values.extraEnvVars "context" $) | nindent 10 }}
          {{- end }}
        {{- end }}
        {{- $envFrom := include "job.envFrom" . }}
        {{- if $envFrom }}
        envFrom: {{- $envFrom | trim | nindent 10 }}
        {{- end }}
        {{- if .Values.resources }}
        resources: {{- toYaml .Values.resources | nindent 10 }}
        {{- else if ne .Values.resourcesPreset "none" }}
        resources: {{- include "common.resources.preset" (dict "type" .Values.resourcesPreset) | nindent 10 }}
        {{- end }}
        volumeMounts:
          - name: empty-dir
            mountPath: /tmp
            subPath: tmp-dir
          {{- if .Values.persistence.enabled }}
          - name: data
            mountPath: {{ .Values.persistence.mountPath }}
            {{- if .Values.persistence.subPath }}
            subPath: {{ .Values.persistence.subPath }}
            {{- end }}
          {{- end }}
          {{- if .Values.extraVolumeMounts }}
          {{- include "common.tplvalues.render" (dict "value" .Values.extraVolumeMounts "context" $) | nindent 10 }}
          {{- end }}
      {{- if .Values.sidecars }}
      {{- include "common.tplvalues.render" (dict "value" .Values.sidecars "context" $) | nindent 6 }}
      {{- end }}
    volumes:
      - name: empty-dir
        emptyDir:
          {{- if .Values.tmpDir.sizeLimit }}
          sizeLimit: {{ .Values.tmpDir.sizeLimit }}
          {{- else }} {}
          {{- end }}
      {{- if .Values.persistence.enabled }}
      - name: data
        persistentVolumeClaim:
          claimName: {{ default (printf "%s-data" (include "job.fullname" .)) (tpl .Values.persistence.existingClaim .) }}
      {{- end }}
      {{- if .Values.extraVolumes }}
      {{- include "common.tplvalues.render" (dict "value" .Values.extraVolumes "context" $) | nindent 6 }}
      {{- end }}
{{- end -}}
