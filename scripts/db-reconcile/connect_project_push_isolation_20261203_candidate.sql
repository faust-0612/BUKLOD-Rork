-- REVIEW CANDIDATE: isolated SQL fixture passed. Deploy matching edge dispatcher before enabling new clients.
ALTER TABLE public.device_tokens ADD COLUMN IF NOT EXISTS expo_project_id uuid;
CREATE OR REPLACE FUNCTION public.claim_device_token_for_project_v1(p_expo_push_token text,p_platform text,p_project_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); token text:=nullif(btrim(p_expo_push_token),'');
BEGIN
 IF actor IS NULL OR token IS NULL OR p_project_id IS NULL OR p_platform IS NULL OR p_platform NOT IN ('android','ios','web') THEN
   RAISE EXCEPTION 'Invalid device claim' USING ERRCODE='42501';
 END IF;
 PERFORM public.claim_device_token(token,p_platform);
 UPDATE public.device_tokens SET expo_project_id=p_project_id WHERE expo_push_token=token AND user_id=actor;
END $$;
REVOKE ALL ON FUNCTION public.claim_device_token_for_project_v1(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_device_token_for_project_v1(text,text,uuid) TO authenticated;
