-- Run this once in the Supabase SQL editor to create the app tables and wallet RPCs.
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text not null unique,
  email text not null,
  balance numeric(14, 2) not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets(id) on delete cascade,
  clerk_user_id text not null,
  email text not null,
  type text not null check (type in ('credit', 'debit')),
  amount numeric(14, 2) not null check (amount > 0),
  reference text not null unique,
  description text not null default '',
  status text not null default 'completed' check (status in ('pending', 'completed', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists wallet_transactions_user_created_idx
  on public.wallet_transactions (clerk_user_id, created_at desc);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique,
  clerk_user_id text not null,
  customer_email text not null,
  customer_name text not null default '',
  customer_phone text not null default '',
  service_id text not null,
  service_name text not null,
  category text not null default '',
  form_type text not null default '',
  pricing_mode text not null default 'quantity',
  quantity numeric(12, 3) not null default 1,
  unit_price numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  status text not null default 'Received',
  fulfillment_mode text not null default 'manual',
  paystack_ref text unique,
  payment_method text not null default 'request',
  payment_status text not null default 'not_required',
  service_details jsonb not null default '{}'::jsonb,
  fulfillment_details jsonb not null default '{}'::jsonb,
  ideefied_ref_id text,
  ideefied_status text,
  result_data jsonb,
  fulfillment_message text not null default '',
  wallet_claimed_at timestamptz,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  last_checked_at timestamptz
);

create index if not exists orders_user_created_idx
  on public.orders (clerk_user_id, created_at desc);

alter table public.orders
  add column if not exists wallet_claimed_at timestamptz;

alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.orders enable row level security;

revoke all on public.wallets, public.wallet_transactions, public.orders from anon, authenticated;
grant all on public.wallets, public.wallet_transactions, public.orders to service_role;

create or replace function public.debit_wallet_if_sufficient(
  p_clerk_user_id text,
  p_email text,
  p_amount numeric,
  p_reference text,
  p_description text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.wallets%rowtype;
  v_transaction public.wallet_transactions%rowtype;
begin
  if p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception using errcode = '22023', message = 'invalid_amount';
  end if;

  insert into public.wallets (clerk_user_id, email)
  values (p_clerk_user_id, lower(trim(p_email)))
  on conflict (clerk_user_id) do update set email = excluded.email
  returning * into v_wallet;

  select * into v_transaction
  from public.wallet_transactions
  where reference = p_reference
  for update;

  if found then
    if v_transaction.clerk_user_id <> p_clerk_user_id
      or v_transaction.type <> 'debit'
      or v_transaction.amount <> p_amount then
      raise exception using errcode = '23505', message = 'transaction_reference_conflict';
    end if;
    if v_transaction.status = 'completed' then
      return to_jsonb(v_wallet);
    end if;
    raise exception using errcode = '55000', message = 'transaction_not_reusable';
  end if;

  select * into v_wallet
  from public.wallets
  where clerk_user_id = p_clerk_user_id
  for update;

  if v_wallet.balance < p_amount then
    raise exception using errcode = 'P0001', message = 'insufficient_balance';
  end if;

  update public.wallets
  set balance = balance - p_amount, updated_at = now()
  where id = v_wallet.id
  returning * into v_wallet;

  insert into public.wallet_transactions (
    wallet_id, clerk_user_id, email, type, amount, reference, description, status
  ) values (
    v_wallet.id, p_clerk_user_id, lower(trim(p_email)), 'debit', p_amount,
    p_reference, left(coalesce(p_description, ''), 240), 'completed'
  );

  return to_jsonb(v_wallet);
end;
$$;

create or replace function public.credit_wallet_once(
  p_clerk_user_id text,
  p_email text,
  p_amount numeric,
  p_reference text,
  p_description text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.wallets%rowtype;
  v_transaction public.wallet_transactions%rowtype;
begin
  if p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception using errcode = '22023', message = 'invalid_amount';
  end if;

  select * into v_transaction
  from public.wallet_transactions
  where reference = p_reference
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'funding_reference_not_found';
  end if;
  if v_transaction.clerk_user_id <> p_clerk_user_id
    or v_transaction.type <> 'credit'
    or v_transaction.amount <> p_amount then
    raise exception using errcode = '23505', message = 'transaction_reference_conflict';
  end if;

  select * into v_wallet
  from public.wallets
  where clerk_user_id = p_clerk_user_id
  for update;

  if v_transaction.status = 'completed' then
    return to_jsonb(v_wallet);
  end if;
  if v_transaction.status <> 'pending' then
    raise exception using errcode = '55000', message = 'transaction_not_reusable';
  end if;

  update public.wallets
  set balance = balance + p_amount, updated_at = now()
  where id = v_wallet.id
  returning * into v_wallet;

  update public.wallet_transactions
  set status = 'completed'
  where id = v_transaction.id;

  return to_jsonb(v_wallet);
end;
$$;

revoke all on function public.debit_wallet_if_sufficient(text, text, numeric, text, text) from public;
revoke all on function public.credit_wallet_once(text, text, numeric, text, text) from public;
grant execute on function public.debit_wallet_if_sufficient(text, text, numeric, text, text) to service_role;
grant execute on function public.credit_wallet_once(text, text, numeric, text, text) to service_role;
