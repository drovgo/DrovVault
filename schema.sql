-- DrovVault backend schema (separate Supabase project: "drovvault")
-- Zero-knowledge: server stores only encrypted blobs. No password/PIN/OTP columns.
-- Run once in Supabase SQL Editor after creating the project.

create extension if not exists pgcrypto;

-- One row per user: wrapped vault key material (never the password itself)
create table if not exists public.vault_profiles (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  display_name   text,
  kdf_salt       text not null,          -- base64 salt for PBKDF2(password)
  wrapped_dek    text not null,          -- DEK encrypted with password-derived KEK (base64 iv+ciphertext)
  recovery_salt  text,                   -- base64 salt for recovery-phrase KEK
  wrapped_dek_recovery text,             -- DEK encrypted with recovery-phrase KEK
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Every vault item (govt/card/bill/login/note/emergency) as one encrypted blob.
-- Module name, headline, numbers: all inside the ciphertext, nothing plaintext.
create table if not exists public.vault_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  client_id   text not null,             -- stable id generated on device
  ciphertext  text not null,             -- base64 iv + AES-256-GCM ciphertext of item JSON
  version     bigint not null default 1, -- per-item version, last-write-wins
  deleted     boolean not null default false,  -- tombstone so deletes sync
  updated_at  timestamptz not null default now(),
  unique (user_id, client_id)
);
create index if not exists vault_items_user_updated
  on public.vault_items (user_id, updated_at);

-- Row Level Security: a user can only ever touch their own rows.
alter table public.vault_profiles enable row level security;
alter table public.vault_items    enable row level security;

drop policy if exists "own profile" on public.vault_profiles;
create policy "own profile" on public.vault_profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own items" on public.vault_items;
create policy "own items" on public.vault_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Private bucket for encrypted photo/PDF files: path <user_id>/<file_id>.enc
insert into storage.buckets (id, name, public)
values ('vault-files', 'vault-files', false)
on conflict (id) do nothing;

drop policy if exists "own vault files" on storage.objects;
create policy "own vault files" on storage.objects
  for all
  using (bucket_id = 'vault-files'
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'vault-files'
         and (storage.foldername(name))[1] = auth.uid()::text);

-- Keep updated_at fresh
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists vault_profiles_touch on public.vault_profiles;
create trigger vault_profiles_touch before update on public.vault_profiles
  for each row execute function public.touch_updated_at();
drop trigger if exists vault_items_touch on public.vault_items;
create trigger vault_items_touch before update on public.vault_items
  for each row execute function public.touch_updated_at();

-- Data API grants (RLS above still restricts every row to its owner).
-- Without these, logged-in users get 401 "permission denied".
grant select, insert, update, delete on public.vault_profiles to authenticated;
grant select, insert, update, delete on public.vault_items to authenticated;
