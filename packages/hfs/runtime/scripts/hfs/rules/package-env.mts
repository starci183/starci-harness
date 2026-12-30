// package-env.mts - `env-required-unset`: the settings a package of ours reads itself, by the function an app hands its environment to. The app names none
// of them in its own code, so the call is what says that they are read.

/** The function of a package -> the keys it reads, each of them optional. */
export const PACKAGE_ENV_READERS: Readonly<Record<string, readonly string[]>> = {
  // @starci/monitor
  parseMonitorConfig: ['APP_ENV', 'APP_BUILD_VERSION', 'APP_COMMIT', 'METRICS_PORT', 'GLITCHTIP_DSN', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_TRACES_SAMPLER_ARG', 'OTEL_SERVICE_NAME'],
};
