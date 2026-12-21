-- A retry after a dropped reply must return the same theme without spending
-- another publish allowance. Never store the raw request ID or delete token.
create table public.anon_publish_receipts (
  token_hash text primary key,
  theme_id uuid references public.themes(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.anon_publish_receipts enable row level security;
revoke all on public.anon_publish_receipts from public, anon, authenticated;

create function public.publish_theme_anon_once(
  theme_name text, theme_recipe jsonb, parent uuid, p_ip_hash text,
  p_subnet_hash text, p_delete_token_hash text, p_handle text
)
returns table (
  id uuid, handle text, name text, recipe jsonb, parent_id uuid,
  install_count integer, like_count integer, created_at timestamptz
)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  published_id uuid;
begin
  -- Serialize only matching attempts. A failed transaction leaves no receipt.
  perform pg_advisory_xact_lock(hashtextextended('huefy:receipt:' || p_delete_token_hash, 0));
  select r.theme_id into published_id
    from public.anon_publish_receipts r where r.token_hash = p_delete_token_hash;
  if not found then
    select t.id into strict published_id from public.publish_theme_anon(
      theme_name, theme_recipe, parent, p_ip_hash, p_subnet_hash, p_delete_token_hash, p_handle
    ) t;
    insert into public.anon_publish_receipts (token_hash, theme_id)
      values (p_delete_token_hash, published_id);
    delete from public.anon_publish_receipts r where r.created_at < now() - interval '48 hours';
  end if;
  -- A delayed retry must not bring a deleted theme back.
  return query select * from public.theme_detail(published_id);
  if not found then
    raise exception 'publication removed' using errcode = 'P0002';
  end if;
end $$;

revoke all on function public.publish_theme_anon_once(text, jsonb, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.publish_theme_anon_once(text, jsonb, uuid, text, text, text, text)
  to service_role;
