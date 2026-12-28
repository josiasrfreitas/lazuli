import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

export function githubBuild(environment: string, repo: gcp.artifactregistry.Repository) {
  const name = "lazuli-" + environment + "-build";
  const pool = new gcp.iam.WorkloadIdentityPool("github", { workloadIdentityPoolId: name });
  const provider = new gcp.iam.WorkloadIdentityPoolProvider("github", {
    workloadIdentityPoolId: pool.workloadIdentityPoolId,
    workloadIdentityPoolProviderId: "github",
    oidc: { issuerUri: "https://token.actions.githubusercontent.com" },
    attributeMapping: {
      "google.subject": "assertion.sub",
      "attribute.repository_id": "assertion.repository_id",
    },
    attributeCondition: [
      "assertion.repository_owner_id == '64496154'",
      "assertion.repository_id == '1276171509'",
      "assertion.ref == 'refs/heads/main'",
      "assertion.event_name == 'workflow_dispatch'",
      "assertion.workflow_ref == 'josiasrfreitas/lazuli/.github/workflows/gcp-build.yml@refs/heads/main'",
      `assertion.environment == 'app-${environment}'`,
    ].join(" && "),
  });
  const builder = new gcp.serviceaccount.Account("build", { accountId: name });
  new gcp.serviceaccount.IAMMember(
    "github-build",
    {
      serviceAccountId: builder.name,
      role: "roles/iam.workloadIdentityUser",
      member: pulumi.interpolate`principalSet://iam.googleapis.com/projects/638318145145/locations/global/workloadIdentityPools/${pool.workloadIdentityPoolId}/attribute.repository_id/1276171509`,
    },
    { dependsOn: [provider] },
  );
  new gcp.artifactregistry.RepositoryIamMember("push", {
    location: repo.location,
    repository: repo.repositoryId,
    role: "roles/artifactregistry.writer",
    member: builder.member,
  });
}
