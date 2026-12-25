{{/*
The door's nginx.conf. Who a sender is comes from its Bearer token alone: a fixed token of door.existingSecret, else the answer of the one
verify URL (200 and the instance id in a header). Errors are GlitchTip's envelope API, whose key GlitchTip checks itself.
*/}}
{{- define "monitor.door.conf" -}}
{{- $v := .ctx.Values -}}
{{- $limits := $v.door.limits -}}
{{- $up := dict -}}
{{- range $signal, $part := dict "metrics" (list "vmagent" 8429) "logs" (list "collector" 3500) "traces" (list "collector" 4318) "errors" (list "glitchtip" 8000) -}}
{{- $_ := set $up $signal (printf "%s:%d" (include "monitor.fqdn" (dict "ctx" $.ctx "part" (index $part 0))) (int (index $part 1))) -}}
{{- end -}}
{{- $signals := list -}}
{{- if $v.prometheus.enabled }}{{ $signals = append $signals "metrics" }}{{ end -}}
{{- if $v.loki.enabled }}{{ $signals = append $signals "logs" }}{{ end -}}
{{- if $v.tempo.enabled }}{{ $signals = append $signals "traces" }}{{ end -}}
worker_processes 1;
pid /tmp/nginx.pid;
events { worker_connections 1024; }
http {
  server_tokens off;
  client_body_temp_path /tmp/body;
  proxy_temp_path /tmp/proxy;
  fastcgi_temp_path /tmp/fastcgi;
  uwsgi_temp_path /tmp/uwsgi;
  scgi_temp_path /tmp/scgi;
  client_body_buffer_size 1m;
  client_header_timeout 10s;
  client_body_timeout 30s;
  send_timeout 30s;
  map_hash_bucket_size 256;
  include /run/door/resolver.conf;
  include /run/door/tokens.conf;
  resolver_timeout 3s;
  # The sender's own address behind the ingress: only a private peer may name it.
  set_real_ip_from 10.0.0.0/8;
  set_real_ip_from 172.16.0.0/12;
  set_real_ip_from 192.168.0.0/16;
  real_ip_header X-Forwarded-For;
  real_ip_recursive on;
  log_format door '$time_iso8601 $request_method $uri $status $door_app $door_id $request_length $request_time';
  map $status $door_log { ~^2 0; default 1; }
  access_log /dev/stdout door if=$door_log;
  error_log /dev/stderr warn;
  proxy_cache_path /tmp/verify levels=1:2 keys_zone=verify:5m max_size=32m inactive=10m use_temp_path=off;
  map $door_fixed $door_app { "~^(?<a>[^:]+):" $a; default "{{ .verifyApp }}"; }
  map "$door_fixed|$door_header" $door_id { "~^[^:|]+:(?<f>[A-Za-z0-9_-]{1,64})\|" $f; "~^\|(?<h>[A-Za-z0-9_-]{1,64})$" $h; default ""; }
  map $door_app $door_label { default "";{{ range $app, $spec := .apps }} {{ $app }} {{ $spec.label }};{{ end }} }
  # A push whose sender has no valid id goes to the refusal server, whatever it carried.
  map $door_id $door_metrics { "" 127.0.0.1:8081; default {{ $up.metrics }}; }
  map $door_id $door_logs { "" 127.0.0.1:8081; default {{ $up.logs }}; }
  map $door_id $door_traces { "" 127.0.0.1:8081; default {{ $up.traces }}; }
  # Limits: per token and signal, and per address for a token no app holds fixed (random tokens do not get a bucket of their own for free).
  map $door_fixed $door_stranger { "" $binary_remote_addr; default ""; }
  limit_req_status 429;
  limit_conn_status 429;
  limit_req_zone $door_stranger zone=stranger:10m rate={{ $v.door.addressLimit.rate }}r/s;
  limit_conn_zone $binary_remote_addr zone=address:10m;
  limit_req_zone $http_authorization zone=metrics:10m rate={{ $limits.metrics.rate }}r/s;
  limit_req_zone $http_authorization zone=logs:10m rate={{ $limits.logs.rate }}r/s;
  limit_req_zone $http_authorization zone=traces:10m rate={{ $limits.traces.rate }}r/s;
  limit_req_zone $binary_remote_addr zone=errors:10m rate={{ $limits.errors.rate }}r/s;
  server { listen 127.0.0.1:8081; location / { return 403 "the token names no instance\n"; } }
  server {
    listen 8080 default_server;
    limit_conn address {{ $v.door.addressLimit.connections }};
    location = /healthz { access_log off; limit_conn address 1000; return 200 "ok\n"; }
    {{- range $signal := $signals }}
    location = {{ get (dict "metrics" "/api/v1/write" "logs" "/loki/api/v1/push" "traces" "/v1/traces") $signal }} {
      client_max_body_size {{ (get $limits $signal).body }};
      limit_req zone=stranger burst={{ $v.door.addressLimit.burst }} nodelay;
      limit_req zone={{ $signal }} burst={{ (get $limits $signal).burst }} nodelay;
      auth_request /_verify/{{ $signal }};
      error_page 500 = @verify_down;
      set $door_header "";
      {{- if $.verifyApp }}
      auth_request_set $door_header $upstream_http_{{ $.verifyHeader | lower | replace "-" "_" }};
      {{- end }}
      proxy_set_header Authorization "";
      {{- if eq $signal "metrics" }}
      proxy_set_header X-Scope-OrgID "";
      # a variable proxy_pass with a URI replaces path and query whole: the client's own extra_label never passes
      proxy_pass http://$door_metrics/api/v1/write?extra_label=$door_label=$door_id;
      {{- else if eq $signal "logs" }}
      proxy_set_header X-Scope-OrgID $door_app.$door_id;
      proxy_pass http://$door_logs/loki/api/v1/push;
      {{- else }}
      proxy_set_header X-Scope-OrgID $door_app.$door_id;
      proxy_pass http://$door_traces/v1/traces;
      {{- end }}
    }
    location = /_verify/{{ $signal }} {
      internal;
      if ($door_fixed != "") { return 200; }
      {{- if $.verifyURL }}
      set $door_verify "{{ $.verifyURL }}";
      proxy_pass $door_verify;
      proxy_method GET;
      proxy_pass_request_body off;
      proxy_set_header Content-Length "";
      proxy_set_header X-Ingest-Signal {{ $signal }};
      proxy_set_header X-Original-URI $request_uri;
      proxy_set_header X-Scope-OrgID "";
      proxy_set_header {{ $.verifyHeader }} "";
      proxy_ssl_server_name on;
      proxy_ssl_verify on;
      proxy_ssl_verify_depth 4;
      proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
      proxy_cache verify;
      proxy_cache_key "{{ $signal }}|$http_authorization";
      proxy_cache_valid 200 60s;
      proxy_cache_valid 401 403 10s;
      proxy_cache_use_stale error timeout updating http_404 http_429 http_500 http_502 http_503 http_504;
      proxy_cache_lock on;
      proxy_ignore_headers Cache-Control Expires Set-Cookie Vary;
      proxy_connect_timeout 3s;
      proxy_read_timeout 5s;
      {{- else }}
      return 401;
      {{- end }}
    }
    {{- end }}
    {{- if $v.glitchtip.enabled }}
    location ~ "^/api/[0-9]+/(envelope|store)/$" {
      client_max_body_size {{ $limits.errors.body }};
      limit_req zone=errors burst={{ $limits.errors.burst }} nodelay;
      set $door_errors {{ $up.errors }};
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header X-Forwarded-For $remote_addr;
      proxy_pass http://$door_errors;
    }
    {{- end }}
    location @verify_down {
      add_header Retry-After 30 always;
      return 503 "the verify door did not answer, retry later\n";
    }
    location / { return 404; }
  }
}
{{- end -}}
