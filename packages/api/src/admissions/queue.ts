import { Prisma } from "@lazuli/db/prisma";

// One place per person, stage and queue. Keep the oldest open request for the list.
export const allocationQueue = Prisma.sql`
 select distinct on (coalesce(student_id,id),stage_id,queue) id,stage_id,queue from (
 select id,student_id,stage_id,allocation_pending_at,
 case when schedule_type='PERSONALIZED' then 'ppt' when schedule_type is null then 'unspecified' else 'regular' end queue
 from "AdmissionCandidate" where deleted_at is null and status='WAITING' and allocation_pending_at is not null
 ) candidates order by coalesce(student_id,id),stage_id,queue,allocation_pending_at,id`;
