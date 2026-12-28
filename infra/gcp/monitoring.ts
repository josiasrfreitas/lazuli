import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

// The administrative stack keeps recipient configuration outside the repository.
export function notificationChannel(project: string) {
  const config = new pulumi.Config();
  const channel = new gcp.monitoring.NotificationChannel(
    "operations",
    {
      project,
      displayName: "Lazuli · Operações",
      type: "email",
      labels: { email_address: config.requireSecret("operationsEmail") },
      forceDelete: false,
    },
    { protect: true, additionalSecretOutputs: ["labels"] },
  );
  if (!config.getBoolean("testNotifications")) return;
  const displayName = "TESTE Lazuli · Validação de entrega de alertas";
  new gcp.monitoring.AlertPolicy("delivery-test", {
    displayName,
    notificationChannels: [channel.id],
    combiner: "OR",
    documentation: {
      content: "Teste programado. Nenhum serviço falhou.",
      mimeType: "text/markdown",
    },
    alertStrategy: { notificationRateLimit: { period: "300s" } },
    conditions: [
      {
        displayName,
        conditionMatchedLog: {
          filter: `resource.type="global" AND logName="projects/${project}/logs/lazuli-notification-test" AND jsonPayload.test="delivery"`,
        },
      },
    ],
  });
}

export function monitoring(project: string, environment: string, region: string) {
  const config = new pulumi.Config();
  const channel = config.get("notificationChannel");
  if (!channel) return;
  if (!/^\d+$/.test(channel)) throw new Error("Use the numeric Cloud Monitoring channel ID.");
  const notificationChannels = [`projects/${project}/notificationChannels/${channel}`];
  const name = "lazuli-" + environment;
  const worker = `resource.type="cloud_run_worker_pool" AND resource.labels.worker_pool_name="${name}-worker" AND resource.labels.location="${region}"`;

  function threshold(
    key: string,
    title: string,
    filter: string,
    duration: string,
    comparison: string,
    thresholdValue: number,
    align: string,
  ) {
    const displayName = name + " · " + title;
    new gcp.monitoring.AlertPolicy(key, {
      displayName,
      notificationChannels,
      combiner: "OR",
      conditions: [
        {
          displayName,
          conditionThreshold: {
            filter,
            duration,
            comparison,
            thresholdValue,
            ...(comparison === "COMPARISON_LT"
              ? { evaluationMissingData: "EVALUATION_MISSING_DATA_ACTIVE" }
              : {}),
            aggregations: [
              {
                alignmentPeriod: "300s",
                perSeriesAligner: align,
                crossSeriesReducer: "REDUCE_SUM",
              },
            ],
          },
        },
      ],
    });
  }

  if (environment === "shared") {
    threshold(
      "sql-cpu",
      "CPU do PostgreSQL acima de 80%",
      `resource.type="cloudsql_database" AND resource.labels.database_id="${project}:lazuli-postgres" AND metric.type="cloudsql.googleapis.com/database/cpu/utilization"`,
      "600s",
      "COMPARISON_GT",
      0.8,
      "ALIGN_MEAN",
    );
    return;
  }
  if (config.get("migrationImage"))
    threshold(
      "migration-failure",
      "Falha na migração",
      `resource.type="cloud_run_job" AND resource.labels.job_name="${name}-migrate" AND metric.type="run.googleapis.com/job/completed_execution_count" AND metric.labels.result="failed"`,
      "0s",
      "COMPARISON_GT",
      0,
      "ALIGN_SUM",
    );
  if (environment === "prod" && config.getBoolean("productionVm"))
    new gcp.monitoring.AlertPolicy("vm-web-errors", {
      displayName: name + " · Resposta HTTP 5xx no Caddy",
      notificationChannels,
      combiner: "OR",
      alertStrategy: { notificationRateLimit: { period: "300s" } },
      conditions: [
        {
          displayName: "Falha HTTP no Caddy ou coleta indisponível",
          conditionMatchedLog: {
            filter: `resource.type="global" AND logName="projects/${project}/logs/lazuli-vm-web" AND severity=ERROR`,
          },
        },
      ],
    });
  if (!config.get("image")) return;
  threshold(
    "web-errors",
    "Resposta HTTP 5xx",
    `resource.type="cloud_run_revision" AND resource.labels.service_name="${name}-web" AND metric.type="run.googleapis.com/request_count" AND metric.labels.response_code_class="5xx"`,
    "0s",
    "COMPARISON_GT",
    0,
    "ALIGN_SUM",
  );
  if (config.getNumber("workerCount") !== 1) return;
  threshold(
    "worker-missing",
    "Worker indisponível",
    worker + ' AND metric.type="run.googleapis.com/container/instance_count"',
    "300s",
    "COMPARISON_LT",
    1,
    "ALIGN_MAX",
  );
  const displayName = name + " · Falha em tarefa do worker";
  new gcp.monitoring.AlertPolicy("worker-failure", {
    displayName,
    notificationChannels,
    combiner: "OR",
    alertStrategy: { notificationRateLimit: { period: "300s" } },
    conditions: [
      {
        displayName,
        conditionMatchedLog: { filter: worker + ' AND jsonPayload.message="Worker job failed"' },
      },
    ],
  });
}
