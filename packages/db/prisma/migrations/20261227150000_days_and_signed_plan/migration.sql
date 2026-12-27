SET LOCAL lock_timeout = '5s';
-- The day a date falls on, while a short month holds it back: the 30th is on 28/02 in February.
ALTER TABLE "Installment" ADD COLUMN "of_day" INTEGER;
ALTER TABLE "registrations" ADD COLUMN "ends_of_day" INTEGER;
ALTER TABLE "Contract" ADD COLUMN "ends_of_day" INTEGER;

-- What was signed stays on record, and a later change of the plan is told by comparing with it.
ALTER TABLE "Contract" ADD COLUMN "signed_plan" JSONB;

CREATE FUNCTION "contract_plan"("wanted_id" UUID) RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'endsOn', contract.ends_on,
    'monthlyCents', contract.monthly_amount_cents,
    'interestPct', contract.interest_rate_pct_monthly::float8,
    'punctualityPct', contract.punctuality_discount_pct::float8,
    'lateFeeCents', contract.fixed_late_fee_cents,
    'discountCents', contract.fixed_discount_cents,
    'installments', (
      SELECT coalesce(jsonb_agg(
        jsonb_build_object('due', line.due_date, 'cents', line.amount_cents)
        ORDER BY line.due_date, line.amount_cents
      ), '[]'::jsonb)
      FROM "Installment" line
      JOIN "Order" plan ON plan.id = line.order_id
      WHERE plan.contract_id = contract.id AND plan.kind = 'TUITION'
        -- Tuition posted later on its own is not of the document.
        AND plan.command_id IS NULL
        AND plan.deleted_at IS NULL AND plan.cancelled_at IS NULL
        AND line.deleted_at IS NULL AND line.waived_at IS NULL
    )
  )
  FROM "Contract" contract WHERE contract.id = "wanted_id"
$$;

-- Whether the plan changed on that day or later. On the same day nobody can tell which came first.
CREATE FUNCTION "contract_changed_since"("wanted_id" UUID, "since" DATE) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    -- An undo is a row of its own: with its change also since then, both leave the plan as it was.
    SELECT FROM "ContractRestructure" made
    LEFT JOIN "ContractRestructure" undone ON undone.id = (made.snapshot->>'undoes')::uuid
    CROSS JOIN LATERAL (SELECT coalesce(undone.snapshot, made.snapshot) AS facts) change
    WHERE made.contract_id = "wanted_id" AND made.deleted_at IS NULL
      AND (made.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= "since"
      AND (undone.id IS NULL OR (undone.created_at AT TIME ZONE 'America/Sao_Paulo')::date < "since")
      AND NOT EXISTS (
        SELECT FROM "ContractRestructure" back
        WHERE back.contract_id = made.contract_id AND back.deleted_at IS NULL
          AND back.snapshot->>'undoes' = made.id::text
      )
      AND (
        change.facts->>'endsOn' IS DISTINCT FROM change.facts->>'resultingEndsOn'
        OR change.facts#>'{terms,before}' IS DISTINCT FROM change.facts#>'{terms,after}'
        OR EXISTS (
          SELECT FROM jsonb_array_elements(change.facts->'orders') plan
          WHERE plan->>'kind' = 'TUITION' AND (
            plan->'removed' <> '[]' OR plan->'added' <> '[]' OR plan->'moved' <> '[]'
          )
        )
      )
  ) OR EXISTS (
    SELECT FROM "InstallmentAgreement" agreed
    JOIN "Installment" line ON line.id = agreed.installment_id
    JOIN "Order" plan ON plan.id = line.order_id
    WHERE plan.contract_id = "wanted_id" AND plan.kind = 'TUITION' AND agreed.deleted_at IS NULL
      AND agreed.new_due_date <> agreed.previous_due_date
      AND (agreed.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= "since"
  ) OR EXISTS (
    -- Saved on the finance page: a tuition of the document, or the period and terms around it.
    SELECT FROM "student_ledger_changes" saved
    JOIN "Contract" contract ON contract.id = "wanted_id" AND contract.student_id = saved.student_id
    WHERE NOT saved.undone
      AND (saved.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= "since"
      AND (
        EXISTS (
          SELECT FROM jsonb_array_elements(saved.enrollments) pair
          WHERE pair->>'id' IN (contract.id::text, contract.registration_id::text)
            AND pair->'before' <> 'null' AND pair->'after' <> 'null'
            AND (
              pair#>'{before,end}' IS DISTINCT FROM pair#>'{after,end}'
              OR pair#>'{before,monthly}' IS DISTINCT FROM pair#>'{after,monthly}'
              OR pair#>'{before,rules}' IS DISTINCT FROM pair#>'{after,rules}'
            )
        )
        OR (
          -- The save that wrote the contract itself did not change it.
          NOT EXISTS (
            SELECT FROM jsonb_array_elements(saved.enrollments) pair
            WHERE pair->>'id' IN (contract.id::text, contract.registration_id::text)
              AND pair->'before' = 'null'
          )
          AND EXISTS (
            SELECT FROM jsonb_array_elements(saved.charges) pair
            JOIN "Installment" line ON line.id = (pair->>'id')::uuid
            JOIN "Order" plan ON plan.id = line.order_id
            WHERE plan.contract_id = contract.id AND plan.kind = 'TUITION' AND plan.command_id IS NULL
              AND (
                pair#>'{before,due}' IS DISTINCT FROM pair#>'{after,due}'
                OR pair#>'{before,cents}' IS DISTINCT FROM pair#>'{after,cents}'
                OR pair#>'{before,canceled}' IS DISTINCT FROM pair#>'{after,canceled}'
              )
          )
        )
      )
  )
$$;

-- Signed and without a plan is a contract that changed since, with nobody knowing what was signed.
UPDATE "Contract" SET "signed_plan" = "contract_plan"(id)
WHERE "signed_on" IS NOT NULL AND NOT "contract_changed_since"(id, "signed_on");
