-- The provider doors of a lite app: two more account doors, for a sign-in provider other than Google (GitHub), keyed like Google's by
-- (provider, provider_id) in auth.identities. Same shape as the eight of auth-doors.sql.partial: SECURITY DEFINER with a pinned
-- search_path, EXECUTE revoked from public and the browser roles and granted to app_be alone; neither door writes auth.users.
-- The text is the canon owner of these doors (templates/app/auth-provider-doors.sql.partial): a new app's baseline includes it, and an
-- app whose baseline predates it adds one forward migration whose body is this text, byte for byte (never an edit of an applied one).
-- The back end calls them through persistence/account-doors.port.ts (userByProvider, linkProvider).

-- The person a provider account (provider id and the provider's subject) is linked to, if any.
CREATE FUNCTION public.be_auth_user_by_provider(p_provider text, p_provider_id text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select i.user_id from auth.identities i where i.provider = p_provider and i.provider_id = p_provider_id limit 1;
$$;

-- Links a provider account to a person, or refreshes the link's sign-in stamp.
CREATE FUNCTION public.be_auth_link_provider(p_user uuid, p_provider text, p_provider_id text, p_data jsonb, p_now timestamp with time zone) RETURNS void
    LANGUAGE sql VOLATILE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (p_provider_id, p_user, p_data, p_provider, p_now, p_now, p_now)
  on conflict (provider_id, provider) do update set last_sign_in_at = p_now, updated_at = p_now;
$$;

REVOKE EXECUTE ON FUNCTION public.be_auth_user_by_provider(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.be_auth_user_by_provider(text, text) TO app_be;
REVOKE EXECUTE ON FUNCTION public.be_auth_link_provider(uuid, text, text, jsonb, timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.be_auth_link_provider(uuid, text, text, jsonb, timestamp with time zone) TO app_be;
