-- Incremental SALIKSIK R4 request concurrency correction. Preserve standby and points.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
do $pre$ begin
 if pg_get_functiondef('public.saliksik_research_request_r4(uuid,text,text,text)'::regprocedure) is distinct from $original$CREATE OR REPLACE FUNCTION public.saliksik_research_request_r4(p_scope_id uuid, p_question text, p_reference text, p_method text DEFAULT 'exegetical'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_user uuid:=auth.uid(); v_q text:=btrim(coalesce(p_question,''));
 v_ref text:=btrim(coalesce(p_reference,'')); v_match text[];
 v_book text; v_book_row record; v_chapter int; v_first int; v_last int;
 v_source text; v_count int; v_checksum text; v_key text;
 v_existing uuid; v_collection uuid; v_request uuid;
BEGIN
 IF v_user IS NULL OR NOT public.buklod_user_is_active_scope_member(p_scope_id,v_user)
 OR NOT EXISTS(SELECT 1 FROM public.buklod_scopes s WHERE s.id=p_scope_id
    AND s.scope_type='CLUSTER' AND s.status='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.buklod_my_scopes_p0_v2() own
     WHERE own.scope_id=p_scope_id AND own.show_faith_content IS TRUE)
 THEN RAISE EXCEPTION 'active_faith_cluster_required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.saliksik_rollout WHERE id AND member_enabled)
 THEN RAISE EXCEPTION 'saliksik_not_released' USING ERRCODE='42501'; END IF;
 IF length(v_q) NOT BETWEEN 12 AND 180 OR v_q ~ '[[:cntrl:]]'
 OR coalesce(p_method,'') NOT IN
  ('exegetical','biblical_theology','systematic','historical','comparative',
   'practical','education','mission_leadership')
 THEN RAISE EXCEPTION 'research_question_or_method_invalid'; END IF;
 IF length(v_ref)>90 OR v_ref ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'research_reference_invalid'; END IF;
 -- Includes Juan 1:1-14; exact canonical English book names are also accepted.
 v_match:=regexp_match(v_ref,'^(.+?)\s+([0-9]{1,3})(?::([0-9]{1,3})(?:\s*[-–]\s*([0-9]{1,3}))?)?$','i');
 IF v_match IS NULL THEN RAISE EXCEPTION 'use_book_chapter_or_verse_range'; END IF;
 v_book:=btrim(v_match[1]);
 v_book:=CASE lower(v_book)
  WHEN 'juan' THEN 'John' WHEN 'mateo' THEN 'Matthew' WHEN 'marcos' THEN 'Mark'
  WHEN 'lucas' THEN 'Luke' WHEN 'genesis' THEN 'Genesis'
  WHEN 'roma' THEN 'Romans' WHEN 'romanos' THEN 'Romans'
  WHEN 'mga gawa' THEN 'Acts' ELSE v_book END;
 SELECT b.book_no,b.book_name INTO v_book_row FROM public.bible_canon_books b
 WHERE lower(b.book_name)=lower(v_book) LIMIT 1;
 IF v_book_row.book_no IS NULL THEN RAISE EXCEPTION 'canonical_book_unavailable'; END IF;
 v_chapter:=v_match[2]::int; v_first:=coalesce(v_match[3]::int,1);
 v_last:=coalesce(v_match[4]::int,CASE WHEN v_match[3] IS NULL THEN v_first+39 ELSE v_first END);
 IF v_chapter<1 OR v_first<1 OR v_last<v_first OR v_last-v_first>39
 THEN RAISE EXCEPTION 'invalid_or_oversized_passage_range'; END IF;
 SELECT count(*),string_agg(
    v_book_row.book_name||' '||x.chapter_no||':'||x.verse_no||' '||x.verse_text,
    E'\n' ORDER BY x.verse_no
 ) INTO v_count,v_source
 FROM public.bible_verses x
 WHERE x.book_no=v_book_row.book_no AND x.chapter_no=v_chapter
 AND x.translation_code='KJV' AND x.verse_no BETWEEN v_first AND v_last;
 IF v_count<3 OR length(coalesce(v_source,'')) NOT BETWEEN 150 AND 12000
 THEN RAISE EXCEPTION 'canonical_passage_not_available_or_too_short'; END IF;
 IF (SELECT max(x.verse_no)-min(x.verse_no)+1
     FROM public.bible_verses x WHERE x.book_no=v_book_row.book_no
     AND x.chapter_no=v_chapter AND x.translation_code='KJV'
     AND x.verse_no BETWEEN v_first AND v_last)<>v_count
 THEN RAISE EXCEPTION 'noncontiguous_canonical_passage'; END IF;
 v_last:=v_first+v_count-1;
 IF NOT EXISTS(SELECT 1 FROM public.bible_verses x
   WHERE x.book_no=v_book_row.book_no AND x.chapter_no=v_chapter
    AND x.translation_code='KJV' AND x.verse_no=v_last)
 THEN RAISE EXCEPTION 'missing_canonical_verse'; END IF;
 v_checksum:=md5(v_source);
 v_key:=md5(lower(v_q)||':'||p_method||':'||v_book_row.book_no||':'||
  v_chapter||':'||v_first||':'||v_last||':'||v_checksum);
 -- Reuse an immutable already published collection rather than paying AI again.
 SELECT c.id INTO v_collection FROM public.saliksik_collections c
 WHERE c.topic_key=v_key AND c.status='published' AND c.source_mode='CANONICAL_BIBLE_CORPUS';
 IF v_collection IS NOT NULL THEN
  RETURN jsonb_build_object('ok',true,'status','ready','collection_id',v_collection);
 END IF;
 SELECT r.id INTO v_existing FROM public.saliksik_auto_requests r
 WHERE r.user_id=v_user AND r.topic_key=v_key;
 IF v_existing IS NOT NULL THEN
  RETURN public.saliksik_research_status_r4(v_existing);
 END IF;
 IF (SELECT count(*) FROM public.saliksik_auto_requests r
 WHERE r.user_id=v_user AND r.created_at>now()-interval '24 hours')>=3
 THEN RAISE EXCEPTION 'daily_research_request_limit'; END IF;
 INSERT INTO public.saliksik_auto_requests(
 user_id,scope_id,topic_key,question,research_method,scripture_anchor,
 book_no,chapter_no,first_verse,last_verse,translation_code,source_text,source_checksum)
 VALUES(v_user,p_scope_id,v_key,v_q,p_method,
    v_book_row.book_name||' '||v_chapter||':'||v_first||'-'||v_last,
    v_book_row.book_no,v_chapter,v_first,v_last,'KJV',v_source,v_checksum)
 RETURNING id INTO v_request;
 RETURN jsonb_build_object('ok',true,'request_id',v_request,'status','queued',
  'progress',0,'scripture_anchor',
  v_book_row.book_name||' '||v_chapter||':'||v_first||'-'||v_last);
END $function$
$original$ then raise exception 'Source drift';end if;
 if not exists(select 1 from public.saliksik_rollout where id and not member_enabled) or has_function_privilege('authenticated','public.saliksik_research_request_r4(uuid,text,text,text)','execute') then raise exception 'SALIKSIK standby changed';end if;
end $pre$;
CREATE OR REPLACE FUNCTION public.saliksik_research_request_r4(p_scope_id uuid, p_question text, p_reference text, p_method text DEFAULT 'exegetical'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_user uuid:=auth.uid(); v_q text:=btrim(coalesce(p_question,''));
 v_ref text:=btrim(coalesce(p_reference,'')); v_match text[];
 v_book text; v_book_row record; v_chapter int; v_first int; v_last int;
 v_source text; v_count int; v_checksum text; v_key text;
 v_existing uuid; v_collection uuid; v_request uuid;
BEGIN
 IF v_user IS NULL OR NOT public.buklod_user_is_active_scope_member(p_scope_id,v_user)
 OR NOT EXISTS(SELECT 1 FROM public.buklod_scopes s WHERE s.id=p_scope_id
    AND s.scope_type='CLUSTER' AND s.status='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.buklod_my_scopes_p0_v2() own
     WHERE own.scope_id=p_scope_id AND own.show_faith_content IS TRUE)
 THEN RAISE EXCEPTION 'active_faith_cluster_required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.saliksik_rollout WHERE id AND member_enabled)
 THEN RAISE EXCEPTION 'saliksik_not_released' USING ERRCODE='42501'; END IF;
 IF length(v_q) NOT BETWEEN 12 AND 180 OR v_q ~ '[[:cntrl:]]'
 OR coalesce(p_method,'') NOT IN
  ('exegetical','biblical_theology','systematic','historical','comparative',
   'practical','education','mission_leadership')
 THEN RAISE EXCEPTION 'research_question_or_method_invalid'; END IF;
 IF length(v_ref)>90 OR v_ref ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'research_reference_invalid'; END IF;
 -- Includes Juan 1:1-14; exact canonical English book names are also accepted.
 v_match:=regexp_match(v_ref,'^(.+?)\s+([0-9]{1,3})(?::([0-9]{1,3})(?:\s*[-–]\s*([0-9]{1,3}))?)?$','i');
 IF v_match IS NULL THEN RAISE EXCEPTION 'use_book_chapter_or_verse_range'; END IF;
 v_book:=btrim(v_match[1]);
 v_book:=CASE lower(v_book)
  WHEN 'juan' THEN 'John' WHEN 'mateo' THEN 'Matthew' WHEN 'marcos' THEN 'Mark'
  WHEN 'lucas' THEN 'Luke' WHEN 'genesis' THEN 'Genesis'
  WHEN 'roma' THEN 'Romans' WHEN 'romanos' THEN 'Romans'
  WHEN 'mga gawa' THEN 'Acts' ELSE v_book END;
 SELECT b.book_no,b.book_name INTO v_book_row FROM public.bible_canon_books b
 WHERE lower(b.book_name)=lower(v_book) LIMIT 1;
 IF v_book_row.book_no IS NULL THEN RAISE EXCEPTION 'canonical_book_unavailable'; END IF;
 v_chapter:=v_match[2]::int; v_first:=coalesce(v_match[3]::int,1);
 v_last:=coalesce(v_match[4]::int,CASE WHEN v_match[3] IS NULL THEN v_first+39 ELSE v_first END);
 IF v_chapter<1 OR v_first<1 OR v_last<v_first OR v_last-v_first>39
 THEN RAISE EXCEPTION 'invalid_or_oversized_passage_range'; END IF;
 SELECT count(*),string_agg(
    v_book_row.book_name||' '||x.chapter_no||':'||x.verse_no||' '||x.verse_text,
    E'\n' ORDER BY x.verse_no
 ) INTO v_count,v_source
 FROM public.bible_verses x
 WHERE x.book_no=v_book_row.book_no AND x.chapter_no=v_chapter
 AND x.translation_code='KJV' AND x.verse_no BETWEEN v_first AND v_last;
 IF v_count<3 OR length(coalesce(v_source,'')) NOT BETWEEN 150 AND 12000
 THEN RAISE EXCEPTION 'canonical_passage_not_available_or_too_short'; END IF;
 IF (SELECT max(x.verse_no)-min(x.verse_no)+1
     FROM public.bible_verses x WHERE x.book_no=v_book_row.book_no
     AND x.chapter_no=v_chapter AND x.translation_code='KJV'
     AND x.verse_no BETWEEN v_first AND v_last)<>v_count
 THEN RAISE EXCEPTION 'noncontiguous_canonical_passage'; END IF;
 v_last:=v_first+v_count-1;
 IF NOT EXISTS(SELECT 1 FROM public.bible_verses x
   WHERE x.book_no=v_book_row.book_no AND x.chapter_no=v_chapter
    AND x.translation_code='KJV' AND x.verse_no=v_last)
 THEN RAISE EXCEPTION 'missing_canonical_verse'; END IF;
 v_checksum:=md5(v_source);
 v_key:=md5(lower(v_q)||':'||p_method||':'||v_book_row.book_no||':'||
  v_chapter||':'||v_first||':'||v_last||':'||v_checksum);
 -- Serialize the learner's lookup, quota check and insert. The lock covers all topics,
 -- not merely a single topic, so concurrent requests cannot exceed the daily cap.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('buklod:saliksik:request:v4:'||v_user::text,0));
 -- Reuse an immutable already published collection rather than paying AI again.
 SELECT c.id INTO v_collection FROM public.saliksik_collections c
 WHERE c.topic_key=v_key AND c.status='published' AND c.source_mode='CANONICAL_BIBLE_CORPUS';
 IF v_collection IS NOT NULL THEN
  RETURN jsonb_build_object('ok',true,'status','ready','collection_id',v_collection);
 END IF;
 SELECT r.id INTO v_existing FROM public.saliksik_auto_requests r
 WHERE r.user_id=v_user AND r.topic_key=v_key;
 IF v_existing IS NOT NULL THEN
  RETURN public.saliksik_research_status_r4(v_existing);
 END IF;
 IF (SELECT count(*) FROM public.saliksik_auto_requests r
 WHERE r.user_id=v_user AND r.created_at>now()-interval '24 hours')>=3
 THEN RAISE EXCEPTION 'daily_research_request_limit'; END IF;
 INSERT INTO public.saliksik_auto_requests(
 user_id,scope_id,topic_key,question,research_method,scripture_anchor,
 book_no,chapter_no,first_verse,last_verse,translation_code,source_text,source_checksum)
 VALUES(v_user,p_scope_id,v_key,v_q,p_method,
    v_book_row.book_name||' '||v_chapter||':'||v_first||'-'||v_last,
    v_book_row.book_no,v_chapter,v_first,v_last,'KJV',v_source,v_checksum)
 RETURNING id INTO v_request;
 RETURN jsonb_build_object('ok',true,'request_id',v_request,'status','queued',
  'progress',0,'scripture_anchor',
  v_book_row.book_name||' '||v_chapter||':'||v_first||'-'||v_last);
END $function$;
revoke all on function public.saliksik_research_request_r4(uuid,text,text,text) from public,anon,authenticated,service_role;
do $post$ declare body text;begin
 select pg_get_functiondef('public.saliksik_research_request_r4(uuid,text,text,text)'::regprocedure) into body;
 if strpos(body,'pg_catalog.pg_advisory_xact_lock')=0 or strpos(body,'pg_catalog.pg_advisory_xact_lock')>strpos(body,'daily_research_request_limit') or strpos(body,'pg_catalog.pg_advisory_xact_lock')>strpos(body,'SELECT r.id INTO v_existing') then raise exception 'Request serialization absent or too late';end if;
 if exists(select 1 from public.saliksik_rollout where member_enabled) or has_function_privilege('authenticated','public.saliksik_research_request_r4(uuid,text,text,text)','execute') or has_function_privilege('anon','public.saliksik_research_request_r4(uuid,text,text,text)','execute') or has_function_privilege('service_role','public.saliksik_research_request_r4(uuid,text,text,text)','execute') then raise exception 'Standby altered';end if;
end $post$;
commit;
