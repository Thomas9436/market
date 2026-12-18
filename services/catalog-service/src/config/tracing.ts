import { env } from "./env.js";
import { logger } from "./logger.js";

let sdk: { shutdown: () => Promise<void> } | undefined;

export async function startTracing(): Promise<void> {
  const e = env();
  if (!e.OTEL_ENABLED || !e.OTEL_EXPORTER_OTLP_ENDPOINT) {
    logger().debug("OpenTelemetry désactivé (OTEL_ENABLED=false ou endpoint absent)");
    return;
  }
  const [{ NodeSDK }, { getNodeAutoInstrumentations }, { OTLPTraceExporter }] = await Promise.all([
    import("@opentelemetry/sdk-node"),
    import("@opentelemetry/auto-instrumentations-node"),
    import("@opentelemetry/exporter-trace-otlp-http"),
  ]);

  const instance = new NodeSDK({
    serviceName: e.SERVICE_NAME,
    traceExporter: new OTLPTraceExporter({ url: `${e.OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces` }),
    instrumentations: [
      getNodeAutoInstrumentations({
        "@opentelemetry/instrumentation-fs": { enabled: false },
      }),
    ],
  });
  instance.start();
  sdk = instance;
  logger().info({ endpoint: e.OTEL_EXPORTER_OTLP_ENDPOINT }, "Traces OpenTelemetry activées");
}

export async function stopTracing(): Promise<void> {
  if (!sdk) return;
  await sdk.shutdown();
  sdk = undefined;
}

export async function currentTraceId(): Promise<string | undefined> {
  if (!sdk) return undefined;
  try {
    const api = await import("@opentelemetry/api");
    const span = api.trace.getActiveSpan();
    const id = span?.spanContext().traceId;
    return id && id !== "00000000000000000000000000000000" ? id : undefined;
  } catch {
    return undefined;
  }
}
