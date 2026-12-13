-- BUKLOD MAIN: Acts 16 reviewed aliases only; no scoring function, ledger or client changes.
DO $fix$
DECLARE q record; c record; i integer; g jsonb; a text; actual integer; spec jsonb;
BEGIN
 SELECT id,answer_spec INTO STRICT q FROM private.buklod_bible_v4_questions
 WHERE id='v4_h_n04' AND kind='enumeration' AND reviewed AND active FOR UPDATE;
 IF jsonb_array_length(q.answer_spec->'groups')<>4 OR NOT ((q.answer_spec->'groups'->0) ? 'naghugas ng sugat') OR NOT ((q.answer_spec->'groups'->1) ? 'nagpabautismo') THEN RAISE EXCEPTION 'Unexpected Acts 16 rubric'; END IF;
 IF md5(pg_get_functiondef('public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)'::regprocedure)) <> '5b1bf90260ca39cb5961711c7e3f4f91' THEN RAISE EXCEPTION 'Production checker changed; reconcile first'; END IF;
 spec:=q.answer_spec;
 FOR i IN 0..1 LOOP
  g:=spec->'groups'->i;
  FOR a IN SELECT jsonb_array_elements_text(CASE WHEN i=0 THEN '["hinugasan ang sugat","hinugasan ang mga sugat"]'::jsonb ELSE '["nagpa bautismo","nagpa-bautismo","nagpabinyag","nagpa binyag"]'::jsonb END) LOOP
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(g) t(answer) WHERE private.buklod_bible_v4_enum_normalize(t.answer)=private.buklod_bible_v4_enum_normalize(a)) THEN g:=g||jsonb_build_array(a); END IF;
  END LOOP;
  spec:=jsonb_set(spec,ARRAY['groups',i::text],g);
 END LOOP;
 FOR c IN SELECT * FROM (VALUES
 ('reported','["Hinugasan ang sugat","Nagpa bautismo"]'::jsonb,2),
 ('reverse','["Nagpa bautismo","Hinugasan ang sugat"]'::jsonb,2),
 ('punctuation','["Hinugasan ang mga sugat!","Nagpa-bautismo"]'::jsonb,2),
 ('negative','["hindi hinugasan ang sugat","hindi nagpabautismo"]'::jsonb,0),
 ('unrelated','["kumanta","natulog"]'::jsonb,0),
 ('duplicate concept','["naghugas ng sugat","hinugasan ang sugat"]'::jsonb,1),
 ('canonical','["naghugas ng sugat","nagpabautismo"]'::jsonb,2),
 ('partial','["nagpa bautismo","kumanta"]'::jsonb,1),
 ('other valid pair','["nagpakain","nagtanong kung paano maliligtas"]'::jsonb,2)
 ) v(label,answers,expected) LOOP
 SELECT least(2,count(*)) INTO actual FROM jsonb_array_elements(spec->'groups') gr
 WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(c.answers) va(answer)
 CROSS JOIN LATERAL private.buklod_bible_v4_enum_parts(va.answer) n(normalized)
 JOIN LATERAL jsonb_array_elements_text(gr.value) t(answer)
 ON n.normalized=private.buklod_bible_v4_enum_normalize(t.answer));
 IF actual<>c.expected THEN RAISE EXCEPTION 'Acts 16 regression: % expected % got %',c.label,c.expected,actual; END IF;
 END LOOP;
 IF has_function_privilege('anon','public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)','EXECUTE') OR NOT has_function_privilege('authenticated','public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)','EXECUTE') OR has_table_privilege('authenticated','private.buklod_bible_v4_questions','SELECT') THEN RAISE EXCEPTION 'Quiz ACL regression'; END IF;
 UPDATE private.buklod_bible_v4_questions SET answer_spec=spec WHERE id=q.id AND answer_spec IS DISTINCT FROM spec;
END;
$fix$;
