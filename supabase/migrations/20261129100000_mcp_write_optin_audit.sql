-- MCP server: write tools are opt-in per PT, and every write is logged.

-- Off by default: a PT turns it on in Impostazioni → Visibilità.
ALTER TABLE public.pt_profiles
  ADD COLUMN IF NOT EXISTS mcp_write_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.pt_profiles.mcp_write_enabled IS
  'PT allows AI assistants connected via the MCP server to create/edit their exercises, sheets and programs.';

-- The mcp Edge Function runs with the PT token (no service_role), so the PT must be able
-- to insert its own audit rows — limited to the mcp.* actions.
DROP POLICY IF EXISTS "Users can insert own MCP audit logs" ON public.audit_logs;
CREATE POLICY "Users can insert own MCP audit logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND action LIKE 'mcp.%');
