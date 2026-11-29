-- Run as the database owner after applying migrations. Test accounts and records roll back.
begin;

insert into auth.users(id) values
  ('71000000-0000-4000-a000-000000000001'),
  ('71000000-0000-4000-a000-000000000002');

do $permissions$
begin
  assert not has_function_privilege('anon', 'public.kaamsaathi_get_snapshot(uuid)', 'EXECUTE'), 'Anonymous snapshot read';
  assert not has_function_privilege('anon', 'public.kaamsaathi_put_snapshot(uuid, integer, uuid, jsonb)', 'EXECUTE'), 'Anonymous sync';
  assert not has_table_privilege('authenticated', 'public.work_records', 'UPDATE'), 'A direct write bypasses ledger checks';
end;
$permissions$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-a000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-a000-000000000001","role":"authenticated"}', true);

do $ledger$
declare
  first_entry uuid := '71000000-0000-4000-a000-000000000021';
  second_entry uuid := '71000000-0000-4000-a000-000000000022';
  payment_id uuid := '71000000-0000-4000-a000-000000000031';
  operation_id uuid := '71000000-0000-4000-a000-000000000041';
  original jsonb := '{
    "profile":{"name":"Test worker","language":"te-IN","occupation":"Construction","dailyWage":70000,"standardHours":8,
      "overtimeRate":6667,"employerId":"71000000-0000-4000-a000-000000000011","playback":true,"notifications":false},
    "employers":[{"id":"71000000-0000-4000-a000-000000000011","name":"Builder"},
      {"id":"71000000-0000-4000-a000-000000000012","name":"Other employer"}],
    "work":[{"id":"71000000-0000-4000-a000-000000000021","date":"2024-11-29","employerId":"71000000-0000-4000-a000-000000000011",
      "project":"Test site","hours":8,"baseWage":70000,"overtimeHours":0,"overtimeRate":6667,"notes":""}],
    "payments":[{"id":"71000000-0000-4000-a000-000000000031","date":"2024-11-29","employerId":"71000000-0000-4000-a000-000000000011",
      "amount":40000,"method":"cash","notes":"","allocations":[{"workId":"71000000-0000-4000-a000-000000000021","amount":40000}]}],
    "reminders":[{"id":"71000000-0000-4000-a000-000000000051","employerId":"71000000-0000-4000-a000-000000000011",
      "title":"Ask about wages","description":"","amount":30000,"datetime":"2026-11-30T18:30:00+05:30","completed":false}]
  }'::jsonb;
  working jsonb;
  result jsonb;
begin
  assert public.kaamsaathi_get_snapshot(auth.uid()) = '{"version":0,"data":null}', 'New user read';
  result := public.kaamsaathi_put_snapshot(auth.uid(), 0, operation_id, original);
  assert result = '{"status":"ok","version":1}', 'First snapshot write';
  assert public.kaamsaathi_get_snapshot(auth.uid()) -> 'data' = original, 'Snapshot read-back';
  assert (
    select work.total_earnings_paise - sum(allocation.allocated_amount_paise)
    from public.work_records as work join public.payment_allocations as allocation
      on allocation.work_record_id = work.id where work.id = first_entry
    group by work.total_earnings_paise
  ) = 30000, '₹700 earned and ₹400 received leaves ₹300';
  assert (select reminder_datetime from public.reminders) = '2026-11-30T13:00:00Z'::timestamptz, 'Reminder timezone';

  assert public.kaamsaathi_put_snapshot(auth.uid(), 0, operation_id, original) = result, 'Identical retry';
  assert (select count(*) from public.payments) = 1, 'Retry created a payment';
  assert (select count(*) from public.audit_logs) = 7, 'Retry or initial audit log cardinality';
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 1, operation_id, jsonb_set(original, '{profile,name}', '"Changed"'));
    raise exception 'An operation ID was reused with a different payload';
  exception when invalid_parameter_value then null;
  end;
  assert public.kaamsaathi_put_snapshot(auth.uid(), 0, gen_random_uuid(), original)
    = jsonb_build_object('status', 'conflict', 'version', 1, 'data', original), 'Conflicting device work';

  working := jsonb_insert(original, '{work,1}', '{
    "id":"71000000-0000-4000-a000-000000000022","date":"2024-11-28","employerId":"71000000-0000-4000-a000-000000000011",
    "project":"","hours":8,"baseWage":50000,"overtimeHours":1.5,"overtimeRate":6667,"notes":""
  }');
  working := jsonb_insert(working, '{payments,1}', '{
    "id":"71000000-0000-4000-a000-000000000032","date":"2024-11-29","employerId":"71000000-0000-4000-a000-000000000011",
    "amount":40000,"method":"cash","notes":"","allocations":[
      {"workId":"71000000-0000-4000-a000-000000000021","amount":30000},
      {"workId":"71000000-0000-4000-a000-000000000022","amount":10000}
    ]
  }');
  assert public.kaamsaathi_put_snapshot(auth.uid(), 1, gen_random_uuid(), working) = '{"status":"ok","version":2}', 'Split payment';
  assert (select total_earnings_paise from public.work_records where id = first_entry) = 70000, 'Payments changed earnings';
  assert (select overtime_earnings_paise from public.work_records where id = second_entry) = 10001, 'Paise rounding';
  assert (select sum(allocated_amount_paise) from public.payment_allocations where work_record_id = first_entry) = 70000,
    'Multiple payments to one shift';
  assert (select count(*) from public.payment_allocations) = 3, 'Missing split allocation';

  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(),
      jsonb_set(working, '{payments,1,allocations,1,amount}', '10001'));
    raise exception 'An allocation exceeded its payment';
  exception when check_violation then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(), jsonb_set(working, '{work,0,baseWage}', '60000'));
    raise exception 'An allocation exceeded its work record';
  exception when check_violation then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(), jsonb_set(working, '{work,1,employerId}',
      '"71000000-0000-4000-a000-000000000012"'));
    raise exception 'A payment crossed employers';
  exception when check_violation then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(),
      jsonb_insert(working, '{work,1}', working #> '{work,0}'));
    raise exception 'A duplicate record ID was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(), jsonb_set(working, '{work,0,baseWage}', '70000.01'));
    raise exception 'A fractional paise amount was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(), jsonb_set(working, '{work,0,date}', '"2026-02-30"'));
    raise exception 'An invalid calendar date was accepted';
  exception when datetime_field_overflow then null;
  end;
  assert public.kaamsaathi_get_snapshot(auth.uid()) = jsonb_build_object('version', 2, 'data', working), 'Failed writes changed snapshot';
  assert (select sum(allocated_amount_paise) from public.payment_allocations) = 80000, 'Failed write changed allocations';

  working := jsonb_set(working, '{work,0,baseWage}', '80000');
  assert public.kaamsaathi_put_snapshot(auth.uid(), 2, gen_random_uuid(), working) = '{"status":"ok","version":3}', 'Work edit';
  assert (select total_earnings_paise from public.work_records where id = first_entry) = 80000, 'Edit did not update earnings';
  assert (select original_result.status from (select public.kaamsaathi_put_snapshot(auth.uid(), 0, operation_id, original) ->> 'status' as status)
    as original_result) = 'ok', 'Late retry of an acknowledged operation';
  assert (public.kaamsaathi_get_snapshot(auth.uid()) ->> 'version')::int = 3, 'Late retry changed current snapshot';

  -- The confirmed deletion retains receipts, but releases allocations on the deleted record.
  working := working #- '{work,0}' #- '{payments,0,allocations,0}' #- '{payments,1,allocations,0}';
  assert public.kaamsaathi_put_snapshot(auth.uid(), 3, gen_random_uuid(), working) = '{"status":"ok","version":4}', 'Work deletion';
  assert (select amount_paise from public.payments where id = payment_id) = 40000, 'Work deletion removed payment';
  assert (select count(*) from public.payment_allocations) = 1, 'Work deletion retained an orphan allocation';
end;
$ledger$;

select set_config('request.jwt.claim.sub', '71000000-0000-4000-a000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-a000-000000000002","role":"authenticated"}', true);

do $isolation$
declare
  other_id uuid := '71000000-0000-4000-a000-000000000001';
begin
  assert public.kaamsaathi_get_snapshot(auth.uid()) = '{"version":0,"data":null}', 'Saw another account snapshot';
  assert (select count(*) from public.profiles) = 0, 'Saw another profile';
  assert (select count(*) from public.work_records) = 0, 'Saw another ledger';
  assert (select count(*) from public.payments) = 0, 'Saw another account payment';
  assert (select count(*) from public.audit_logs) = 0, 'Saw another account audit log';
  begin
    perform public.kaamsaathi_get_snapshot(other_id);
    raise exception 'Used the old account identity to fetch a ledger after a session change';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(other_id, 0, gen_random_uuid(), '{}');
    raise exception 'Submitted ledger for the previous account after a session change';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_my_account(other_id);
    raise exception 'Deleted account after a session change';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.kaamsaathi_put_snapshot(auth.uid(), 0, gen_random_uuid(), '{
      "profile":null,"employers":[],"payments":[],"reminders":[],
      "work":[{"id":"71000000-0000-4000-a000-000000000061","date":"2024-11-29",
        "employerId":"71000000-0000-4000-a000-000000000011","project":"","hours":8,
        "baseWage":70000,"overtimeHours":0,"overtimeRate":0,"notes":""}]
    }');
    raise exception 'Linked another account employer';
  exception when foreign_key_violation then null;
  end;
  assert public.delete_my_account(auth.uid()), 'Second user deletion failed';
end;
$isolation$;

select set_config('request.jwt.claim.sub', '71000000-0000-4000-a000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-a000-000000000001","role":"authenticated"}', true);

do $deletion$
begin
  assert (public.kaamsaathi_get_snapshot(auth.uid()) ->> 'version')::int = 4, 'Other user deletion changed this ledger';
  assert public.delete_my_account(auth.uid()), 'Ledger owner deletion failed';
  assert (select count(*) from public.profiles) = 0, 'Account deletion retained profile';
  assert (select count(*) from public.payments) = 0, 'Account deletion retained payment';
  assert public.kaamsaathi_get_snapshot(auth.uid()) = '{"version":0,"data":null}', 'Account deletion retained ledger';
end;
$deletion$;

rollback;
