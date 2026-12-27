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

UPDATE "Contract" SET "signed_plan" = "contract_plan"(id) WHERE "signed_on" IS NOT NULL;
