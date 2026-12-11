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
Image of one provisioning.statics entry: the app's own image, its tag rendered as a template, falling back to
global.image.tag (the one tag an umbrella hands to every image of the app). Params: image, context.
*/}}
{{- define "minio.statics.imageTag" -}}
{{- $tag := tpl (toString (default "" .image.tag)) .context -}}
{{- if not $tag -}}
{{- $tag = tpl (toString (default "" (dig "image" "tag" "" .context.Values.global))) .context -}}
{{- end -}}
{{- $tag -}}
{{- end -}}

{{- define "minio.statics.image" -}}
{{- $root := set (deepCopy .image) "tag" (include "minio.statics.imageTag" .) -}}
{{- include "common.images.image" (dict "imageRoot" $root "global" .context.Values.global) -}}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "minio.imagePullSecrets" -}}
{{- $images := list .Values.image .Values.provisioning.image -}}
{{- range .Values.provisioning.statics -}}
{{- $images = append $images .image -}}
{{- end -}}
{{- include "common.images.renderPullSecrets" (dict "images" $images "context" $) -}}
{{- end -}}

{{/*
Object-key prefix as mc takes it: no leading slash, one trailing slash, so a policy or a mirror covers `<prefix>/*` and
never a sibling that merely starts with the same letters. Empty stays empty.
*/}}
{{- define "minio.prefix" -}}
{{- $p := trimAll "/" (trimSuffix "*" (toString (default "" .))) -}}
{{- if $p -}}{{- printf "%s/" $p -}}{{- end -}}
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
{{- $bucket := .name -}}
{{- range $idx, $rule := .anonymous -}}
{{- if not (include "minio.prefix" $rule.prefix) -}}
{{- $messages = append $messages (printf "minio: provisioning.buckets[%s].anonymous[%d].prefix is required (use the bucket's `policy` for the whole bucket)." $bucket $idx) -}}
{{- end -}}
{{- if not (has (toString $rule.access) (list "none" "download" "upload" "public")) -}}
{{- $messages = append $messages (printf "minio: provisioning.buckets[%s].anonymous[%d].access must be none, download, upload or public." $bucket $idx) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- $bucketNames := list -}}
{{- range .Values.provisioning.buckets -}}
{{- $bucketNames = append $bucketNames .name -}}
{{- end -}}
{{- range $idx, $s := .Values.provisioning.statics -}}
{{- if not (regexMatch "^[a-z0-9]([-a-z0-9]{0,40}[a-z0-9])?$" (toString $s.name)) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].name must be a lowercase DNS label of at most 42 characters." $idx) -}}
{{- end -}}
{{- if not (has $s.bucket $bucketNames) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].bucket %q must be declared in provisioning.buckets." $idx (toString $s.bucket)) -}}
{{- end -}}
{{- if not (and $s.image $s.image.repository) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].image.repository is required." $idx) -}}
{{- else if and (not (include "minio.statics.imageTag" (dict "image" $s.image "context" $))) (not $s.image.digest) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].image.tag, global.image.tag or image.digest is required (the chart never guesses a version)." $idx) -}}
{{- end -}}
{{- if not (hasPrefix "/" (toString $s.path)) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].path must be an absolute path inside the image." $idx) -}}
{{- end -}}
{{- if and $s.remove (not (include "minio.prefix" $s.prefix)) -}}
{{- $messages = append $messages (printf "minio: provisioning.statics[%d].remove needs a prefix: it would delete every other object of the bucket." $idx) -}}
{{- end -}}
{{- end -}}
{{- if $messages -}}
{{- printf "\nVALUES VALIDATION:\n%s" (join "\n" $messages) | fail -}}
{{- end -}}
{{- end -}}
