{{- define "monitor.collector.conf" -}}
{{- $apps := fromYaml (include "monitor.apps" .) -}}
{{- $pii := include "monitor.file" (dict "ctx" . "path" "ingest-pii.regex") | trim -}}
// The disk under this pod's own volume is the disk every local-path volume lives on.
prometheus.exporter.unix "disk" {
  set_collectors = ["filesystem"]
}
{{- if .Values.loki.enabled }}
loki.source.api "ingest" {
  http {
    listen_address = "0.0.0.0"
    listen_port    = 3500
  }
  use_incoming_timestamp = true
  forward_to = [{{ $first := true }}{{ range $app, $spec := $apps }}{{ if not $first }}, {{ end }}{{ $first = false }}loki.relabel.{{ $app }}.receiver{{ end }}]
}
{{- range $app, $spec := $apps }}
{{- $logs := $spec.logs | default dict }}
loki.relabel "{{ $app }}" {
  forward_to = [loki.process.{{ $app }}.receiver]
  rule {
    regex  = "{{ $spec.label }}"
    action = "labeldrop"
  }
  rule {
    source_labels = ["__tenant_id__"]
    regex         = "{{ $app }}[.]([A-Za-z0-9_-]{1,64})"
    target_label  = "{{ $spec.label }}"
  }
  rule {
    source_labels = ["{{ $spec.label }}"]
    regex         = ".+"
    action        = "keep"
  }
  rule {
    regex  = "__tenant_id__"
    action = "labeldrop"
  }
}
loki.process "{{ $app }}" {
  forward_to = [loki.write.store.receiver]
  stage.limit {
    rate                = {{ $logs.lines | default 500 }}
    burst               = {{ $logs.lineBurst | default 2000 }}
    by_label_name       = "{{ $spec.label }}"
    max_distinct_labels = 10000
    drop                = true
  }
  // a database writes whole rows beside an error (PostgreSQL DETAIL, the statement and its parameters): names and addresses, never stored
  stage.drop {
    expression          = `(DETAIL|HINT|CONTEXT|QUERY|STATEMENT):|Failing row contains|params:`
    drop_counter_reason = "row"
  }
  stage.drop {
    expression          = `{{ $pii }}`
    drop_counter_reason = "pii"
  }
}
{{- end }}
loki.write "store" {
  endpoint {
    url = "http://{{ include "monitor.name" (dict "ctx" . "part" "loki") }}:3100/loki/api/v1/push"
  }
}
{{- end }}
{{- if .Values.tempo.enabled }}
otelcol.receiver.otlp "ingest" {
  http {
    endpoint              = "0.0.0.0:4318"
    include_metadata      = true
    max_request_body_size = "4MiB"
  }
  output {
    traces = [otelcol.processor.attributes.tenant.input]
  }
}
// The tenant the door set from the token, over whatever the span says of itself.
otelcol.processor.attributes "tenant" {
  action {
    key          = "starci.tenant"
    from_context = "metadata.x-scope-orgid"
    action       = "upsert"
  }
  output {
    traces = [otelcol.processor.memory_limiter.traces.input]
  }
}
otelcol.processor.memory_limiter "traces" {
  check_interval = "1s"
  limit          = "128MiB"
  output {
    traces = [otelcol.processor.batch.traces.input]
  }
}
otelcol.processor.batch "traces" {
  output {
    traces = [otelcol.exporter.otlp.tempo.input]
  }
}
otelcol.exporter.otlp "tempo" {
  client {
    endpoint = "{{ include "monitor.name" (dict "ctx" . "part" "tempo") }}:4317"
    tls {
      insecure = true
    }
  }
}
{{- end }}
{{- end -}}
