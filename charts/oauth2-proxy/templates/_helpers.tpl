{{/*
Copyright StarCi. SPDX-License-Identifier: APACHE-2.0
Helpers follow bitnami/charts/bitnami/oauth2-proxy (Copyright Broadcom, Inc., Apache-2.0).
*/}}

{{/* vim: set filetype=mustache: */}}

{{/*
Return the proper OAuth2 Proxy image name
*/}}
{{- define "oauth2-proxy.image" -}}
{{ include "common.images.image" (dict "imageRoot" .Values.image "global" .Values.global) }}
{{- end -}}

{{/*
Return the proper Docker Image Registry Secret Names
*/}}
{{- define "oauth2-proxy.imagePullSecrets" -}}
{{- include "common.images.renderPullSecrets" (dict "images" (list .Values.image) "context" $) -}}
{{- end -}}

{{/*
Return the name of the service account to use
*/}}
{{- define "oauth2-proxy.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
    {{ default (include "common.names.fullname" .) .Values.serviceAccount.name }}
{{- else -}}
    {{ default "default" .Values.serviceAccount.name }}
{{- end -}}
{{- end -}}

{{/*
Return the configuration ConfigMap name
*/}}
{{- define "oauth2-proxy.configmapName" -}}
{{- if .Values.configuration.existingConfigmap -}}
    {{- tpl .Values.configuration.existingConfigmap $ -}}
{{- else -}}
    {{- include "common.names.fullname" . -}}
{{- end -}}
{{- end -}}

{{/*
Return the Secret with the client ID, client secret and cookie secret (existing secret only, never chart-made)
*/}}
{{- define "oauth2-proxy.secretName" -}}
{{- if .Values.auth.existingSecret -}}
    {{- tpl .Values.auth.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Return the Redis session store Secret name (existing secret only)
*/}}
{{- define "oauth2-proxy.redis.secretName" -}}
{{- if .Values.sessionStorage.redis.existingSecret -}}
    {{- tpl .Values.sessionStorage.redis.existingSecret $ -}}
{{- end -}}
{{- end -}}

{{/*
Render a TOML string list: ["a", "b"]
*/}}
{{- define "oauth2-proxy.tomlList" -}}
[{{- range $i, $v := . }}{{ if $i }}, {{ end }}{{ $v | toString | quote }}{{- end }}]
{{- end -}}

{{/*
Render oauth2_proxy.cfg from the configuration values
*/}}
{{- define "oauth2-proxy.configuration" -}}
{{- $c := .Values.configuration -}}
provider = {{ $c.provider | quote }}
{{- if $c.providerDisplayName }}
provider_display_name = {{ $c.providerDisplayName | quote }}
{{- end }}
{{- if $c.oidcIssuerUrl }}
oidc_issuer_url = {{ tpl $c.oidcIssuerUrl . | quote }}
{{- end }}
{{- if $c.redirectUrl }}
redirect_url = {{ tpl $c.redirectUrl . | quote }}
{{- end }}
{{- if $c.scope }}
scope = {{ $c.scope | quote }}
{{- end }}
email_domains = {{ include "oauth2-proxy.tomlList" $c.emailDomains }}
upstreams = {{ include "oauth2-proxy.tomlList" $c.upstreams }}
{{- if $c.whiteList }}
whitelist_domains = {{ include "oauth2-proxy.tomlList" $c.whiteList }}
{{- end }}
cookie_name = {{ $c.cookieName | quote }}
{{- if $c.cookieDomains }}
cookie_domains = {{ include "oauth2-proxy.tomlList" $c.cookieDomains }}
{{- end }}
cookie_secure = {{ $c.cookieSecure }}
cookie_expire = {{ $c.cookieExpire | quote }}
cookie_refresh = {{ $c.cookieRefresh | toString | quote }}
reverse_proxy = {{ $c.reverseProxy }}
skip_provider_button = {{ $c.skipProviderButton }}
set_xauthrequest = {{ $c.setXauthrequest }}
pass_access_token = {{ $c.passAccessToken }}
session_store_type = {{ .Values.sessionStorage.type | quote }}
{{- if eq .Values.sessionStorage.type "redis" }}
redis_connection_url = {{ tpl .Values.sessionStorage.redis.connectionUrl . | quote }}
{{- end }}
{{- if $c.content }}
{{ include "common.tplvalues.render" (dict "value" $c.content "context" $) }}
{{- end }}
{{- end -}}

{{/*
Compile all warnings into a single message, and call fail.
*/}}
{{- define "oauth2-proxy.validateValues" -}}
{{- $messages := list -}}
{{- $messages := append $messages (include "oauth2-proxy.validateValues.existingSecret" .) -}}
{{- $messages := append $messages (include "oauth2-proxy.validateValues.oidc" .) -}}
{{- $messages := append $messages (include "oauth2-proxy.validateValues.sessionStorage" .) -}}
{{- $messages := append $messages (include "oauth2-proxy.validateValues.replicaCount" .) -}}
{{- $messages := without $messages "" -}}
{{- $message := join "\n" $messages -}}
{{- if $message -}}
{{- printf "\nVALUES VALIDATION:\n%s" $message | fail -}}
{{- end -}}
{{- end -}}

{{/* Validate values of OAuth2 Proxy - credentials come from an existing secret */}}
{{- define "oauth2-proxy.validateValues.existingSecret" -}}
{{- if not (include "oauth2-proxy.secretName" .) -}}
oauth2-proxy: auth.existingSecret is required; this chart never generates passwords.
    Create a Secret holding the keys "{{ .Values.auth.clientIDKey }}", "{{ .Values.auth.clientSecretKey }}" and "{{ .Values.auth.cookieSecretKey }}" and set auth.existingSecret to its name.
{{- end -}}
{{- end -}}

{{/* Validate values of OAuth2 Proxy - the oidc providers need an issuer */}}
{{- define "oauth2-proxy.validateValues.oidc" -}}
{{- if and (not .Values.configuration.existingConfigmap) (has .Values.configuration.provider (list "oidc" "keycloak-oidc")) (not .Values.configuration.oidcIssuerUrl) -}}
oauth2-proxy: configuration.oidcIssuerUrl
    The "{{ .Values.configuration.provider }}" provider needs configuration.oidcIssuerUrl.
{{- end -}}
{{- end -}}

{{/* Validate values of OAuth2 Proxy - session storage */}}
{{- define "oauth2-proxy.validateValues.sessionStorage" -}}
{{- if not (has .Values.sessionStorage.type (list "cookie" "redis")) -}}
oauth2-proxy: sessionStorage.type
    Only "cookie" or "redis" is supported.
{{- else if and (eq .Values.sessionStorage.type "redis") (not .Values.sessionStorage.redis.connectionUrl) -}}
oauth2-proxy: sessionStorage.redis.connectionUrl
    sessionStorage.type=redis needs the URL of an external Redis (this chart never bundles one).
{{- end -}}
{{- end -}}

{{/* Validate values of OAuth2 Proxy - single instance */}}
{{- define "oauth2-proxy.validateValues.replicaCount" -}}
{{- if gt (int .Values.replicaCount) 1 -}}
oauth2-proxy: replicaCount
    Only 0 or 1 is supported.
{{- end -}}
{{- end -}}
