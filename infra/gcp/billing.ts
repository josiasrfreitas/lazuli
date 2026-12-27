import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

export function billing(project: string) {
  const provider = new gcp.Provider("billing-api", {
    project,
    billingProject: project,
    userProjectOverride: true,
  });
  new gcp.billing.Budget(
    "monthly",
    {
      billingAccount: new pulumi.Config().requireSecret("billingAccount"),
      displayName: "Lazuli mensal",
      budgetFilter: {
        projects: ["projects/638318145145"],
        creditTypesTreatment: "EXCLUDE_ALL_CREDITS",
        calendarPeriod: "MONTH",
      },
      amount: { specifiedAmount: { currencyCode: "BRL", units: "250" } },
      thresholdRules: [
        ...[0.5, 0.8, 1].map((thresholdPercent) => ({
          thresholdPercent,
          spendBasis: "CURRENT_SPEND",
        })),
        { thresholdPercent: 1, spendBasis: "FORECASTED_SPEND" },
      ],
    },
    { provider, protect: true },
  );
}
