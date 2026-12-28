-- Website project only. Run once after installing SAL_NOTIFY_KEY in Edge Secrets
-- and the identical value as sal_notify_key in the Supabase Vault.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table public.enquiry_notifications (
  reference text not null references public.enquiries(reference) on delete cascade,
  channel text not null check(channel in ('email','whatsapp')),
  state text not null default 'queued' check(state in
   ('queued','waiting_config','processing','retry','accepted','failed','uncertain','cancelled')),
  created_at timestamptz not null default now(),
  next_attempt timestamptz default now(),
  attempts int not null default 0,
  last_result text,
  accepted_at timestamptz,
  provider_reference text,
  lease uuid,
  primary key(reference,channel)
);
create index notification_due on public.enquiry_notifications(next_attempt) where next_attempt is not null;
alter table public.enquiry_notifications enable row level security;
revoke all on public.enquiry_notifications from public,anon,authenticated,service_role;
comment on table public.enquiry_notifications is 'Provider acceptance is not proof of delivery. Missing configuration is retried automatically. Only requeue uncertain items after checking the provider.';

create function inbox_private.enqueue() returns trigger language plpgsql
security definer set search_path='' as $$
begin
  insert into public.enquiry_notifications(reference, channel)
    values (new.reference,'email'),(new.reference,'whatsapp')
    on conflict do nothing;
  return new;
end;
$$;
create trigger enqueue_new_enquiry after insert on public.enquiries
for each row execute function inbox_private.enqueue();

-- No customer-supplied text, names or contact details leave the inbox.
create function public.sal_claim_notifications(p_email boolean,p_whatsapp boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  result jsonb;
begin
  update public.enquiry_notifications set state='uncertain',last_result='lease_expired',
    next_attempt=null,lease=null
    where state='processing' and next_attempt <= now();
  update public.enquiry_notifications n set state='cancelled',last_result='closed_or_spam',next_attempt=null
    from public.enquiries e where e.reference=n.reference and e.status in ('closed','spam','won')
    and n.state in ('queued','retry','waiting_config');
  update public.enquiry_notifications set state='waiting_config',last_result='missing_configuration',
    next_attempt=now()+interval '5 minutes'
    where state in ('queued','retry','waiting_config') and next_attempt<=now()
    and not (case channel when 'email' then p_email else p_whatsapp end);
  with candidates as (
    select n.reference,n.channel from public.enquiry_notifications n
      where n.state in ('queued','retry','waiting_config') and n.next_attempt<=now()
        and (case n.channel when 'email' then p_email else p_whatsapp end)
      order by n.next_attempt,n.created_at,n.channel for update skip locked limit 6
  ), claimed as (
    update public.enquiry_notifications n set lease=gen_random_uuid(),state='processing',
      next_attempt=now()+interval '3 minutes',attempts=attempts+1,last_result=null
    from candidates c where c.reference=n.reference and c.channel=n.channel
    returning n.reference,n.channel,n.lease
  )
  select coalesce(jsonb_agg(jsonb_build_object('reference',c.reference,'channel',c.channel,
    'lease',c.lease,'category',e.category,'language',e.language,'created',e.created_at)), '[]'::jsonb)
    into result from claimed c join public.enquiries e on e.reference=c.reference;
  return result;
end;
$$;

create function public.sal_record_notification(p_lease uuid,p_state text,p_code text,p_provider text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('accepted','failed','retry','uncertain') then
    raise exception 'Unsupported notification state';
  end if;
  update public.enquiry_notifications set
    state=case when p_state='retry' and attempts>=5 then 'failed' else p_state end,
    last_result=left(p_code,72),provider_reference=left(p_provider,240),
    accepted_at=case when p_state='accepted' then now() end,
    next_attempt=case when p_state='retry' and attempts<5 then
      now()+make_interval(mins=>(array[2,10,30,120])[attempts]) end,
    lease=null
    where lease=p_lease and state='processing';
  return found;
end;
$$;
revoke all on function public.sal_claim_notifications(boolean,boolean) from public,anon,authenticated;
revoke all on function public.sal_record_notification(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.sal_claim_notifications(boolean,boolean) to service_role;
grant execute on function public.sal_record_notification(uuid,text,text,text) to service_role;

create function inbox_private.dispatch_due() returns bigint language plpgsql
security definer set search_path='' as $$
declare
  secret text;
begin
  if not exists(select from public.enquiry_notifications where next_attempt<=now()) then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='sal_notify_key';
  if length(coalesce(secret,''))<40 then raise exception 'Missing scheduler secret'; end if;
  return net.http_post(
    url:='https://yibtunwkafcboeyonkdf.supabase.co/functions/v1/notify-enquiry',
    headers:=jsonb_build_object('Content-Type','application/json','x-sal-job',secret),
    body:='{}'::jsonb,timeout_milliseconds:=45000);
end;
$$;
revoke all on function inbox_private.dispatch_due() from public,anon,authenticated;
revoke all on function inbox_private.enqueue() from public,anon,authenticated;
select cron.schedule('sal-enquiry-alerts','* * * * *','select inbox_private.dispatch_due()');
notify pgrst,'reload schema';
commit;
