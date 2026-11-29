create schema kaamsaathi_private;
revoke all on schema kaamsaathi_private from public, anon, authenticated;

create table public.employers (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  employer_name text not null check (char_length(trim(employer_name)) between 1 and 120),
  employer_phone text,
  company_name text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid() unique,
  full_name text not null check (char_length(trim(full_name)) between 1 and 120),
  preferred_language text not null check (preferred_language in ('en-IN', 'hi-IN', 'te-IN', 'ta-IN', 'mr-IN', 'bn-IN')),
  occupation text not null check (char_length(occupation) <= 160),
  phone_number text,
  default_daily_wage_paise bigint not null check (default_daily_wage_paise >= 0),
  standard_working_hours numeric(4,2) not null check (standard_working_hours between 0 and 24),
  default_overtime_rate_paise bigint not null check (default_overtime_rate_paise >= 0),
  default_employer_id uuid,
  voice_playback boolean not null,
  notifications boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, default_employer_id) references public.employers(user_id, id)
);

create table public.work_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  employer_id uuid,
  work_date date not null,
  project_name text not null check (char_length(project_name) <= 200),
  working_hours numeric(4,2) not null check (working_hours > 0 and working_hours <= 24),
  base_wage_paise bigint not null check (base_wage_paise >= 0),
  overtime_hours numeric(4,2) not null check (overtime_hours between 0 and 24),
  overtime_rate_paise bigint not null check (overtime_rate_paise >= 0),
  overtime_earnings_paise bigint generated always as (round(overtime_hours * overtime_rate_paise)::bigint) stored,
  total_earnings_paise bigint generated always as
    (base_wage_paise + round(overtime_hours * overtime_rate_paise)::bigint) stored check (total_earnings_paise <= 9999999999),
  notes text not null check (char_length(notes) <= 2000),
  idempotency_key uuid generated always as (id) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, employer_id) references public.employers(user_id, id)
);
create index work_records_date_idx on public.work_records (user_id, work_date desc);
create index work_records_employer_idx on public.work_records (user_id, employer_id, work_date desc);

create table public.payments (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  employer_id uuid,
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  payment_method text not null check (char_length(payment_method) <= 80),
  notes text not null check (char_length(notes) <= 2000),
  idempotency_key uuid generated always as (id) stored,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, employer_id) references public.employers(user_id, id)
);
create index payments_date_idx on public.payments (user_id, payment_date desc);
create index payments_employer_idx on public.payments (user_id, employer_id, payment_date desc);

create table public.payment_allocations (
  user_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null,
  work_record_id uuid not null,
  id uuid not null default gen_random_uuid() unique,
  allocated_amount_paise bigint not null check (allocated_amount_paise > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, payment_id, work_record_id),
  foreign key (user_id, payment_id) references public.payments(user_id, id) on delete cascade,
  foreign key (user_id, work_record_id) references public.work_records(user_id, id) on delete cascade
);
create index payment_allocations_work_idx on public.payment_allocations (user_id, work_record_id);

create table public.reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  employer_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null check (char_length(description) <= 2000),
  amount_paise bigint check (amount_paise >= 0),
  reminder_datetime timestamptz not null,
  status text not null check (status in ('upcoming', 'completed')),
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, employer_id) references public.employers(user_id, id)
);
create index reminders_due_idx on public.reminders (user_id, reminder_datetime) where status = 'upcoming';
create index reminders_employer_idx on public.reminders (user_id, employer_id);

create table public.voice_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  detected_language text,
  intent text,
  processing_status text not null,
  created_at timestamptz not null default now()
);
create index voice_sessions_user_idx on public.voice_sessions (user_id, created_at desc);

create table public.audit_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  entity_type text not null,
  entity_id uuid,
  previous_values jsonb,
  updated_values jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_user_idx on public.audit_logs (user_id, created_at desc);

create table kaamsaathi_private.ledger_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version integer not null check (version > 0),
  data jsonb not null
);

create table kaamsaathi_private.sync_operations (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  version integer not null check (version > 0),
  payload_hash bytea not null,
  primary key (user_id, id)
);

create table kaamsaathi_private.voice_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_bucket timestamptz not null,
  minute_count integer not null,
  day_bucket date not null,
  day_count integer not null
);

do $policies$
declare
  table_name text;
begin
  foreach table_name in array array['profiles', 'employers', 'work_records', 'payments',
    'payment_allocations', 'reminders', 'voice_sessions', 'audit_logs']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    execute format('create policy own_rows on public.%I for select to authenticated using ((select auth.uid()) = user_id)', table_name);
  end loop;
end;
$policies$;

alter table kaamsaathi_private.ledger_snapshots enable row level security;
alter table kaamsaathi_private.sync_operations enable row level security;
alter table kaamsaathi_private.voice_quota enable row level security;

create function kaamsaathi_private.audit_ledger_row() returns trigger
language plpgsql security definer set search_path = ''
as $audit$
declare
  prior jsonb;
  next jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then prior := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then next := to_jsonb(new); end if;
  -- Account deletion cascades after its auth row has already been removed.
  if exists(select 1 from auth.users where id = coalesce(new.user_id, old.user_id)) then
    insert into public.audit_logs(user_id, action, entity_type, entity_id, previous_values, updated_values)
    values (coalesce(new.user_id, old.user_id), tg_op, tg_table_name, coalesce(new.id, old.id), prior, next);
  end if;
  return null;
end;
$audit$;

do $triggers$
declare
  table_name text;
begin
  foreach table_name in array array['profiles','employers','work_records','payments','payment_allocations','reminders']
  loop
    execute format('create trigger audit_ledger_row after insert or update or delete on public.%I
      for each row execute function kaamsaathi_private.audit_ledger_row()', table_name);
  end loop;
end;
$triggers$;

create function kaamsaathi_private.assert_object(input jsonb, shape jsonb) returns void
language plpgsql immutable set search_path = ''
as $validate$
declare
  field record;
  field_value jsonb;
  field_text text;
  json_type text;
  expected text;
  numeric_value numeric;
begin
  if jsonb_typeof(input) is distinct from 'object'
    or not (input ?& array(select jsonb_object_keys(shape)))
    or exists(select 1 from jsonb_object_keys(input) as actual(key) where not (shape ? actual.key))
  then
    raise exception using errcode = '22023', message = 'Invalid ledger fields';
  end if;

  for field in select key, value from jsonb_each_text(shape) loop
    field_value := input -> field.key;
    field_text := input ->> field.key;
    json_type := jsonb_typeof(field_value);
    expected := field.value;
    if expected like 'nullable_%' then
      if json_type = 'null' then continue; end if;
      expected := substr(expected, 10);
    end if;

    case expected
      when 'object', 'array', 'string', 'boolean' then
        if expected = json_type then continue; end if;
      when 'uuid' then
        if json_type = 'string' and field_text ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
          continue;
        end if;
      when 'language' then
        if json_type = 'string' and field_text in ('en-IN','hi-IN','te-IN','ta-IN','mr-IN','bn-IN') then
          continue;
        end if;
      when 'paise', 'hours' then
        if json_type = 'number' then
          numeric_value := field_text::numeric;
          if expected = 'paise' and numeric_value between 0 and 9999999999 and trunc(numeric_value) = numeric_value then
            continue;
          end if;
          if expected = 'hours' and numeric_value between 0 and 24 and round(numeric_value, 2) = numeric_value then
            continue;
          end if;
        end if;
      when 'date' then
        if json_type = 'string' and field_text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
          perform field_text::date;
          continue;
        end if;
      when 'datetime' then
        if json_type = 'string'
          and field_text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
          perform field_text::timestamptz;
          continue;
        end if;
    end case;
    raise exception using errcode = '22023', message = 'Invalid ledger field: ' || field.key;
  end loop;
end;
$validate$;

create function public.kaamsaathi_get_snapshot(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $read$
declare
  owner_id uuid := auth.uid();
  snapshot jsonb;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'Sign in to synchronise your records';
  end if;
  select jsonb_build_object('version', version, 'data', data) into snapshot
    from kaamsaathi_private.ledger_snapshots where user_id = owner_id;
  return coalesce(snapshot, '{"version":0,"data":null}'::jsonb);
end;
$read$;

create function public.kaamsaathi_put_snapshot(p_user_id uuid, p_expected_version integer, p_operation_id uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $sync$
declare
  owner_id uuid := auth.uid();
  current_version integer;
  current_data jsonb;
  previous_operation kaamsaathi_private.sync_operations%rowtype;
  payload_hash bytea;
  worker jsonb;
  record_data jsonb;
  allocation_data jsonb;
  list_key text;
  local_date date := (statement_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'Sign in to synchronise your records';
  end if;
  if p_expected_version is null or p_expected_version < 0 or p_operation_id is null
    or p_data is null or octet_length(p_data::text) > 3145728
  then
    raise exception using errcode = '22023', message = 'Invalid sync request';
  end if;

  -- This also serialises creation of a user's first snapshot and account deletion.
  perform pg_advisory_xact_lock(hashtextextended('ledger:' || owner_id::text, 0));
  payload_hash := sha256(convert_to(p_data::text, 'UTF8'));
  select * into previous_operation from kaamsaathi_private.sync_operations
    where user_id = owner_id and id = p_operation_id;
  if found then
    if previous_operation.payload_hash <> payload_hash then
      raise exception using errcode = '22023', message = 'Sync operation was already used with different records';
    end if;
    return jsonb_build_object('status', 'ok', 'version', previous_operation.version);
  end if;

  select version, data into current_version, current_data
    from kaamsaathi_private.ledger_snapshots where user_id = owner_id;
  current_version := coalesce(current_version, 0);
  if current_version <> p_expected_version then
    return jsonb_build_object('status', 'conflict', 'version', current_version, 'data', current_data);
  end if;

  perform kaamsaathi_private.assert_object(p_data,
    '{"profile":"nullable_object","employers":"array","work":"array","payments":"array","reminders":"array"}');
  foreach list_key in array array['employers', 'work', 'payments', 'reminders'] loop
    if exists (
      select 1 from jsonb_array_elements(p_data -> list_key) as entry(value)
      group by entry.value ->> 'id' having count(*) > 1
    ) then
      raise exception using errcode = '22023', message = 'Duplicate record IDs in ledger';
    end if;
  end loop;
  worker := p_data -> 'profile';
  if worker <> 'null'::jsonb then
    perform kaamsaathi_private.assert_object(worker,
      '{"name":"string","language":"language","occupation":"string","dailyWage":"paise","standardHours":"hours",
        "overtimeRate":"paise","employerId":"nullable_uuid","playback":"boolean","notifications":"boolean"}');
  end if;
  for record_data in select value from jsonb_array_elements(p_data -> 'employers') loop
    perform kaamsaathi_private.assert_object(record_data, '{"id":"uuid","name":"string"}');
  end loop;
  for record_data in select value from jsonb_array_elements(p_data -> 'work') loop
    perform kaamsaathi_private.assert_object(record_data,
      '{"id":"uuid","date":"date","employerId":"nullable_uuid","project":"string","hours":"hours",
        "baseWage":"paise","overtimeHours":"hours","overtimeRate":"paise","notes":"string"}');
    if (record_data ->> 'date')::date > local_date then
      raise exception using errcode = '22023', message = 'Work date cannot be in the future';
    end if;
  end loop;
  for record_data in select value from jsonb_array_elements(p_data -> 'payments') loop
    perform kaamsaathi_private.assert_object(record_data,
      '{"id":"uuid","date":"date","employerId":"nullable_uuid","amount":"paise","method":"string","notes":"string","allocations":"array"}');
    if (record_data ->> 'date')::date > local_date then
      raise exception using errcode = '22023', message = 'Payment date cannot be in the future';
    end if;
    for allocation_data in select value from jsonb_array_elements(record_data -> 'allocations') loop
      perform kaamsaathi_private.assert_object(allocation_data, '{"workId":"uuid","amount":"paise"}');
    end loop;
    if exists (
      select 1 from jsonb_array_elements(record_data -> 'allocations') as entry(value)
      group by entry.value ->> 'workId' having count(*) > 1
    ) then
      raise exception using errcode = '22023', message = 'Duplicate allocations in payment';
    end if;
  end loop;
  for record_data in select value from jsonb_array_elements(p_data -> 'reminders') loop
    perform kaamsaathi_private.assert_object(record_data,
      '{"id":"uuid","employerId":"nullable_uuid","title":"string","description":"string","amount":"nullable_paise",
        "datetime":"datetime","completed":"boolean"}');
  end loop;

  insert into public.employers as original (user_id, id, employer_name)
    select owner_id, entry.id, entry.name
    from jsonb_to_recordset(p_data -> 'employers') as entry(id uuid, name text)
  on conflict (user_id, id) do update set employer_name = excluded.employer_name, updated_at = now()
    where original.employer_name is distinct from excluded.employer_name;

  if worker = 'null'::jsonb then
    delete from public.profiles where user_id = owner_id;
  else
    insert into public.profiles as original (user_id, full_name, preferred_language, occupation, default_daily_wage_paise,
      standard_working_hours, default_overtime_rate_paise, default_employer_id, voice_playback, notifications)
    select owner_id, worker ->> 'name', worker ->> 'language', worker ->> 'occupation',
      (worker ->> 'dailyWage')::numeric::bigint, (worker ->> 'standardHours')::numeric,
      (worker ->> 'overtimeRate')::numeric::bigint, (worker ->> 'employerId')::uuid,
      (worker ->> 'playback')::boolean, (worker ->> 'notifications')::boolean
    on conflict (user_id) do update set (full_name, preferred_language, occupation, default_daily_wage_paise,
        standard_working_hours, default_overtime_rate_paise, default_employer_id, voice_playback, notifications, updated_at) =
      (excluded.full_name, excluded.preferred_language, excluded.occupation, excluded.default_daily_wage_paise,
        excluded.standard_working_hours, excluded.default_overtime_rate_paise, excluded.default_employer_id,
        excluded.voice_playback, excluded.notifications, now())
    where (original.full_name, original.preferred_language, original.occupation, original.default_daily_wage_paise,
        original.standard_working_hours, original.default_overtime_rate_paise, original.default_employer_id,
        original.voice_playback, original.notifications) is distinct from
      (excluded.full_name, excluded.preferred_language, excluded.occupation, excluded.default_daily_wage_paise,
        excluded.standard_working_hours, excluded.default_overtime_rate_paise, excluded.default_employer_id,
        excluded.voice_playback, excluded.notifications);
  end if;

  insert into public.work_records as original (user_id, id, employer_id, work_date, project_name, working_hours,
    base_wage_paise, overtime_hours, overtime_rate_paise, notes)
    select owner_id, entry.id, entry."employerId", entry.date, entry.project, entry.hours, entry."baseWage"::bigint,
      entry."overtimeHours", entry."overtimeRate"::bigint, entry.notes
    from jsonb_to_recordset(p_data -> 'work') as entry(id uuid, "employerId" uuid, date date, project text,
      hours numeric, "baseWage" numeric, "overtimeHours" numeric, "overtimeRate" numeric, notes text)
  on conflict (user_id, id) do update set (employer_id, work_date, project_name, working_hours, base_wage_paise,
      overtime_hours, overtime_rate_paise, notes, updated_at) =
    (excluded.employer_id, excluded.work_date, excluded.project_name, excluded.working_hours, excluded.base_wage_paise,
      excluded.overtime_hours, excluded.overtime_rate_paise, excluded.notes, now())
  where (original.employer_id, original.work_date, original.project_name, original.working_hours,
    original.base_wage_paise, original.overtime_hours, original.overtime_rate_paise, original.notes)
    is distinct from (excluded.employer_id, excluded.work_date, excluded.project_name, excluded.working_hours,
      excluded.base_wage_paise, excluded.overtime_hours, excluded.overtime_rate_paise, excluded.notes);

  insert into public.payments as original (user_id, id, employer_id, payment_date, amount_paise, payment_method, notes)
    select owner_id, entry.id, entry."employerId", entry.date, entry.amount::bigint, entry.method, entry.notes
    from jsonb_to_recordset(p_data -> 'payments') as entry(id uuid, "employerId" uuid, date date, amount numeric,
      method text, notes text)
  on conflict (user_id, id) do update set (employer_id, payment_date, amount_paise, payment_method, notes) =
    (excluded.employer_id, excluded.payment_date, excluded.amount_paise, excluded.payment_method, excluded.notes)
  where (original.employer_id, original.payment_date, original.amount_paise, original.payment_method, original.notes)
    is distinct from (excluded.employer_id, excluded.payment_date, excluded.amount_paise, excluded.payment_method, excluded.notes);

  insert into public.reminders as original (user_id, id, employer_id, title, description, amount_paise, reminder_datetime, status)
    select owner_id, entry.id, entry."employerId", entry.title, entry.description, entry.amount::bigint, entry.datetime,
      case when entry.completed then 'completed' else 'upcoming' end
    from jsonb_to_recordset(p_data -> 'reminders') as entry(id uuid, "employerId" uuid, title text, description text,
      amount numeric, datetime timestamptz, completed boolean)
  on conflict (user_id, id) do update set (employer_id, title, description, amount_paise, reminder_datetime, status) =
    (excluded.employer_id, excluded.title, excluded.description, excluded.amount_paise, excluded.reminder_datetime, excluded.status)
  where (original.employer_id, original.title, original.description, original.amount_paise, original.reminder_datetime, original.status)
    is distinct from (excluded.employer_id, excluded.title, excluded.description, excluded.amount_paise,
      excluded.reminder_datetime, excluded.status);

  with incoming as (
    select payment.id as payment_id, allocation."workId" as work_id, allocation.amount::bigint as amount_paise
    from jsonb_to_recordset(p_data -> 'payments') as payment(id uuid, allocations jsonb)
    cross join lateral jsonb_to_recordset(payment.allocations) as allocation("workId" uuid, amount numeric)
  ), removed as (
    delete from public.payment_allocations as original where original.user_id = owner_id
      and not exists (select 1 from incoming where incoming.payment_id = original.payment_id
        and incoming.work_id = original.work_record_id)
  )
  insert into public.payment_allocations as original (user_id, payment_id, work_record_id, allocated_amount_paise)
    select owner_id, payment_id, work_id, amount_paise from incoming
  on conflict (user_id, payment_id, work_record_id) do update set allocated_amount_paise = excluded.allocated_amount_paise
    where original.allocated_amount_paise is distinct from excluded.allocated_amount_paise;

  delete from public.reminders as original where original.user_id = owner_id
    and not exists (select 1 from jsonb_to_recordset(p_data -> 'reminders') as entry(id uuid) where entry.id = original.id);
  delete from public.payments as original where original.user_id = owner_id
    and not exists (select 1 from jsonb_to_recordset(p_data -> 'payments') as entry(id uuid) where entry.id = original.id);
  -- Reject allocations to deleted work rather than accepting a snapshot that disagrees with the normalized rows.
  if exists (
    select 1 from public.payment_allocations as allocation where allocation.user_id = owner_id
      and not exists (select 1 from jsonb_to_recordset(p_data -> 'work') as entry(id uuid) where entry.id = allocation.work_record_id)
  ) then
    raise exception using errcode = '23514', message = 'An allocation references a work record removed from this ledger';
  end if;
  delete from public.work_records as original where original.user_id = owner_id
    and not exists (select 1 from jsonb_to_recordset(p_data -> 'work') as entry(id uuid) where entry.id = original.id);
  delete from public.employers as original where original.user_id = owner_id
    and not exists (select 1 from jsonb_to_recordset(p_data -> 'employers') as entry(id uuid) where entry.id = original.id);

  if exists (
    select 1 from public.payment_allocations as allocation
      join public.payments as payment on (payment.user_id, payment.id) = (allocation.user_id, allocation.payment_id)
      join public.work_records as work on (work.user_id, work.id) = (allocation.user_id, allocation.work_record_id)
    where allocation.user_id = owner_id and payment.employer_id is distinct from work.employer_id
  ) then
    raise exception using errcode = '23514', message = 'The payment and work record belong to different employers';
  end if;
  if exists (
    select 1 from public.payment_allocations as allocation
      join public.payments as payment on (payment.user_id, payment.id) = (allocation.user_id, allocation.payment_id)
    where allocation.user_id = owner_id
    group by payment.id, payment.amount_paise
    having sum(allocation.allocated_amount_paise) > payment.amount_paise
  ) or exists (
    select 1 from public.payment_allocations as allocation
      join public.work_records as work on (work.user_id, work.id) = (allocation.user_id, allocation.work_record_id)
    where allocation.user_id = owner_id
    group by work.id, work.total_earnings_paise
    having sum(allocation.allocated_amount_paise) > work.total_earnings_paise
  ) then
    raise exception using errcode = '23514', message = 'An allocation exceeds the payment amount or work earnings';
  end if;

  current_version := current_version + 1;
  insert into kaamsaathi_private.ledger_snapshots(user_id, version, data)
    values (owner_id, current_version, p_data)
    on conflict (user_id) do update set version = excluded.version, data = excluded.data;
  insert into kaamsaathi_private.sync_operations (user_id, id, version, payload_hash)
    values (owner_id, p_operation_id, current_version, payload_hash);
  return jsonb_build_object('status', 'ok', 'version', current_version);
end;
$sync$;

create function public.delete_my_account(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $delete_account$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'Sign in to delete your account';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:' || owner_id::text, 0));
  delete from auth.users where id = owner_id;
  return found;
end;
$delete_account$;

create function public.kaamsaathi_consume_voice_quota() returns boolean
language plpgsql security definer set search_path = ''
as $quota$
declare
  owner_id uuid := auth.uid();
  this_minute timestamptz := date_trunc('minute', clock_timestamp());
  this_day date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  if owner_id is null then
    raise exception using errcode = '42501', message = 'Sign in to use cloud voice';
  end if;
  insert into kaamsaathi_private.voice_quota as quota (user_id, minute_bucket, minute_count, day_bucket, day_count)
    values (owner_id, this_minute, 1, this_day, 1)
    on conflict (user_id) do update set minute_bucket = this_minute, day_bucket = this_day,
      minute_count = case when quota.minute_bucket = this_minute then quota.minute_count + 1 else 1 end,
      day_count = case when quota.day_bucket = this_day then quota.day_count + 1 else 1 end
    where (quota.minute_bucket <> this_minute or quota.minute_count < 20)
      and (quota.day_bucket <> this_day or quota.day_count < 150);
  return found;
end;
$quota$;

revoke execute on all functions in schema kaamsaathi_private from public, anon, authenticated;
revoke execute on function public.kaamsaathi_get_snapshot(uuid), public.kaamsaathi_put_snapshot(uuid, integer, uuid, jsonb),
  public.delete_my_account(uuid), public.kaamsaathi_consume_voice_quota() from public, anon;
grant execute on function public.kaamsaathi_get_snapshot(uuid), public.kaamsaathi_put_snapshot(uuid, integer, uuid, jsonb),
  public.delete_my_account(uuid), public.kaamsaathi_consume_voice_quota() to authenticated;
