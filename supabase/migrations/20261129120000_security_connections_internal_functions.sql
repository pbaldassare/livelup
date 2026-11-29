-- Sicurezza collegamenti PT–atleta e funzioni interne (audit 2026-11-29).
--
-- 1. Un PT non può più collegarsi da solo a un atleta: una richiesta nasce sempre "pending",
--    la accetta solo l'altra parte, PT e atleta di una riga non si cambiano.
-- 2. Una richiesta partita dal PT (pending, requested_by = PT) non gli apre più
--    anagrafica completa, dati sanitari e chat dell'atleta finché l'atleta non accetta.
-- 3. Le funzioni interne SECURITY DEFINER non sono più eseguibili via API (anon, authenticated).
-- 4. Le funzioni della chat (migration 20261012120000) non sono eseguibili da anon.

-- ----------------------------------------------------------------- 1. regole sui collegamenti

CREATE OR REPLACE FUNCTION public.guard_pt_atleta_connection()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Only direct API calls are checked: SECURITY DEFINER RPCs (transfers, collaborators)
  -- run as their owner and service_role (pt-create-athlete) runs as itself.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Una nuova richiesta di collegamento deve essere in attesa di risposta'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.pt_user_id IS DISTINCT FROM OLD.pt_user_id
     OR NEW.atleta_user_id IS DISTINCT FROM OLD.atleta_user_id THEN
    RAISE EXCEPTION 'Non si possono cambiare PT o atleta di un collegamento' USING ERRCODE = '42501';
  END IF;

  -- A closed request can be sent again (back to pending) only by the one sending it.
  IF NEW.status = 'pending' AND OLD.status IS DISTINCT FROM 'pending' THEN
    IF OLD.status = 'active' OR NEW.requested_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Richiesta di collegamento non valida' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.requested_by IS DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'Non si può cambiare chi ha chiesto il collegamento' USING ERRCODE = '42501';
  END IF;

  -- Only the other party accepts a pending request.
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
    IF OLD.status IS DISTINCT FROM 'pending' OR OLD.requested_by = auth.uid() THEN
      RAISE EXCEPTION 'Il collegamento deve accettarlo l''altra parte' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_pt_atleta_connection ON public.pt_atleta_connections;
CREATE TRIGGER trg_guard_pt_atleta_connection
  BEFORE INSERT OR UPDATE ON public.pt_atleta_connections
  FOR EACH ROW EXECUTE FUNCTION public.guard_pt_atleta_connection();

-- ----------------------------------------------------------------- 2. cosa apre una richiesta in attesa

-- Dati sanitari: con una richiesta in attesa il PT li vede solo se è l'atleta ad averla chiesta.
DROP POLICY IF EXISTS "PT can view pending or active atleta profiles" ON public.atleta_profiles;
CREATE POLICY "PT can view pending or active atleta profiles"
  ON public.atleta_profiles FOR SELECT TO authenticated
  USING (
    public.is_pt(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.pt_atleta_connections con
      WHERE con.pt_user_id = auth.uid()
        AND con.atleta_user_id = atleta_profiles.user_id
        AND (con.status = 'active' OR (con.status = 'pending' AND con.requested_by = con.atleta_user_id))
    )
  );

-- Anagrafica (riga intera di profiles): stessa regola per il PT; l'atleta vede il PT anche se è stato invitato.
CREATE OR REPLACE FUNCTION public.can_view_profile_basic(_target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    auth.uid() = _target_user_id
    OR public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.pt_atleta_connections con
      WHERE (
          con.pt_user_id = auth.uid() AND con.atleta_user_id = _target_user_id
          AND (con.status = 'active' OR (con.status = 'pending' AND con.requested_by = con.atleta_user_id))
        )
        OR (
          con.atleta_user_id = auth.uid() AND con.pt_user_id = _target_user_id
          AND con.status IN ('pending', 'active')
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.chats c
      WHERE (c.pt_user_id = auth.uid() AND c.atleta_user_id = _target_user_id)
         OR (c.atleta_user_id = auth.uid() AND c.pt_user_id = _target_user_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.atleta_pt_subscriptions s
      WHERE s.pt_user_id = auth.uid()
        AND s.atleta_user_id = _target_user_id
    )
$function$;

-- Chat: con una richiesta in attesa partita dal PT, la chat si apre quando l'atleta accetta
-- (l'atleta può comunque scrivere per primo a un PT attivo).
CREATE OR REPLACE FUNCTION public.can_chat_with(_pt_user_id uuid, _atleta_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.pt_atleta_connections
      WHERE pt_user_id = _pt_user_id
        AND atleta_user_id = _atleta_user_id
        AND (status = 'active' OR (status = 'pending' AND requested_by = _atleta_user_id))
    )
    OR (
      auth.uid() = _atleta_user_id
      AND public.has_role(_pt_user_id, 'pt')
      AND public.has_role(_atleta_user_id, 'atleta')
      AND EXISTS (
        SELECT 1
        FROM public.pt_profiles p
        WHERE p.user_id = _pt_user_id
          AND COALESCE(p.is_active, true)
          AND p.status IS DISTINCT FROM 'sospeso'::public.pt_status
      )
    );
$function$;

-- ----------------------------------------------------------------- 3. funzioni interne

-- Called only by other SECURITY DEFINER functions (owner postgres keeps EXECUTE).
REVOKE EXECUTE ON FUNCTION public._activate_pt_atleta_connection(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._terminate_pt_atleta_connection(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._ensure_athlete_owner(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._activate_pt_atleta_connection(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public._terminate_pt_atleta_connection(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public._ensure_athlete_owner(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------- 4. chat

-- REVOKE ... FROM PUBLIC in 20261012120000 does not remove Supabase's default grant to anon.
REVOKE EXECUTE ON FUNCTION public.can_access_message(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.set_message_pinned(uuid, boolean) FROM anon;
