-- Shared Bible V4 concept matcher. No external provider, no client/ledger changes.
-- Concept rules are reviewed, question/group-scoped, and anchored to complete phrases.
CREATE OR REPLACE FUNCTION private.buklod_bible_v4_enum_normalize(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $f$
 SELECT btrim(regexp_replace(regexp_replace(btrim(regexp_replace(lower(regexp_replace(p_value,'^[[:space:]]*[0-9]{1,2}[.)][[:space:]]*','')),'[[:punct:]]+',' ','g')),'^(mga|ang)[[:space:]]+','','g'),'[[:space:]]+',' ','g'));
$f$;

CREATE OR REPLACE FUNCTION private.buklod_bible_v4_reviewed_match(p_answer text,p_alias text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $f$
 SELECT a<>'' AND (a=b OR (length(replace(b,' ',''))>=6 AND replace(a,' ','')=replace(b,' ','')))
 FROM (SELECT private.buklod_bible_v4_enum_normalize(p_answer) a,private.buklod_bible_v4_enum_normalize(p_alias) b) x;
$f$;

CREATE OR REPLACE FUNCTION private.buklod_bible_v4_concept_match(p_question text,p_answer text,p_group integer,p_spec jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $f$
DECLARE s text:=private.buklod_bible_v4_enum_normalize(p_answer); rule text; piece text; grp jsonb;
BEGIN
 IF length(p_answer)>120 OR s='' OR jsonb_typeof(p_spec->'groups') IS DISTINCT FROM 'array' OR p_group<0 OR p_group>=jsonb_array_length(p_spec->'groups') THEN RETURN false; END IF;
 grp:=p_spec->'groups'->p_group;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(grp) t(v) WHERE private.buklod_bible_v4_reviewed_match(p_answer,t.v)) THEN RETURN true; END IF;
 -- Do not extract a positive answer from a denied/contradictory sentence.
 IF s ~ '(^| )(hindi|di|not|never|huwag|wag|no|didn t|doesn t|don t)( |$)' THEN
  IF p_question='v4_h_n03' THEN RETURN private.buklod_bible_v4_acts15_matches(p_answer,p_group,p_spec); END IF;
  RETURN false;
 END IF;
 IF p_question='v4_h_n03' THEN RETURN private.buklod_bible_v4_acts15_matches(p_answer,p_group,p_spec); END IF;
 -- A reviewed question may carry future concept patterns by group in answer_spec.
 -- These are trusted rubric data, never student-supplied.
 rule:=CASE p_question||':'||p_group::text
 WHEN 'v4_h_n01:0' THEN '(pisikal na pangangailangan )?(paglilingkod sa (mga )?(balo|biyuda|byuda) sa pamamagitan ng )?((pantay|patas) na )?(pangangasiwa ng )?(pamamahagi ng (pagkain|ikabubuhay)|pagkain para sa (mga )?(balo|biyuda|byuda))'
 WHEN 'v4_h_n01:1' THEN '(espirituwal na pangangailangan )?(pagpapatuloy ng (mga )?apostol sa )?(pananalangin at )?(pangangaral|pagtuturo)( ng (salita( ng diyos)?|mensahe))?( at pananalangin)?'
 WHEN 'v4_h_n02:0' THEN '(wiling wili|wiking wili|masigasig|buong pananabik)( sila| silang| nilang)? (na )?(nakikinig|nakinig|nakinig sa salita|tinanggap ang mensahe)( sa (mga )?paliwanag ni pablo| sa salita ng diyos)?'
 WHEN 'v4_m_n02:0' THEN '(wiling wili|wiking wili|masigasig|buong pananabik)( sila| silang| nilang)? (na )?(nakikinig|nakinig|tinanggap ang mensahe)( sa (mga )?paliwanag ni pablo| sa salita ng diyos)?'
 WHEN 'v4_h_n02:1' THEN '(araw araw )?(sinasaliksik|sinasaloksik|sinisiyasat|sinusuri|sinuri|sinaliksik)( nila)? (ang )?(mga )?kasulatan( araw araw)?( upang (tingnan|tiyakin) kung totoo( nga)? ang (sinasabi|sinabi|itinuro) ni(ya| pablo))?'
 WHEN 'v4_m_n02:1' THEN '(araw araw )?(sinasaliksik|sinasaloksik|sinisiyasat|sinusuri|sinuri|sinaliksik)( nila)? (ang )?(mga )?kasulatan( araw araw)?( upang (tingnan|tiyakin) kung totoo( nga)? ang (sinasabi|sinabi|itinuro) ni(ya| pablo))?'
 WHEN 'v4_h_n04:0' THEN '(hinugasan|nilinis|pinaghugasan|ginamot)( niya)? (ang )?(kanilang |mga |kanilang mga )?(sugat|latay)( (ni|nina) pablo( at silas)?)?'
 WHEN 'v4_h_n04:1' THEN '(nagpa ?(bautismo|binyag)|binautismuhan|nabautismuhan|nagpabaptize)( siya)?( kasama (ang )?(buong )?(pamilya|sambahayan)( niya)?)?'
 WHEN 'v4_h_n04:2' THEN '(nagpakain|pinakain)( niya)?( sina pablo at silas| sila)?( sa (kanyang|kaniyang) (bahay|tahanan))?|((ipinag)?handa|naghanda)( niya)? (ng )?pagkain( para sa kanila)?'
 WHEN 'v4_h_n04:3' THEN '(nagtanong|tinanong)( niya)?( sila| si pablo| sina pablo at silas)? (kung )?(paano|papaano) (siya )?(maligtas|maliligtas|makaliligtas)'
 WHEN 'v4_h_n05:0' THEN '(mga )?(bukid|bukirin|sakahan|lupa|lupain|fields|farmland)'
 WHEN 'v4_h_n05:1' THEN '(mga )?(ubasan|taniman ng ubas|vineyards?)'
 WHEN 'v4_h_n05:2' THEN '(mga )?(olibohan|taniman ng olibo|puno ng olibo|olive groves?|olive trees?)'
 WHEN 'v4_h_n05:3' THEN '(mga )?(bahay|tahanan|houses?|homes?)'
 WHEN 'v4_h_n06:0' THEN '(sampung araw (silang|na) )?(pagbibigay ng |pagkain ng |kumain ng |kakain ng )?(mga )?gulay( lamang| lang)?( na makakain)?( (at|o) (iinom ng |uminom ng )?tubig( na maiinom)?)?( sa loob ng sampung araw)?'
 WHEN 'v4_h_n06:1' THEN '(pagbibigay ng |pag inom ng |uminom ng |iinom ng )?tubig( lamang| lang)?( na maiinom)?( sa loob ng sampung araw)?'
 WHEN 'v4_h_n07:0' THEN '(binalutan|binendahan|ginamot|tinalian)( niya)? (ang )?(mga )?sugat( ng lalaki)?( ng benda)?'
 WHEN 'v4_m_n01:0' THEN '(binalutan|binendahan|ginamot|tinalian)( niya)? (ang )?(mga )?sugat( ng lalaki)?( ng benda)?|binigyan( niya)? (ng )?paunang lunas'
 WHEN 'v4_h_n07:1' THEN '(dinala|inalalayan)( niya)?( ito| siya| ang lalaki)? sa (bahay )?(panuluyan|tuluyan|pagamutan|matutuluyan)( at inalagaan)?'
 WHEN 'v4_m_n01:1' THEN '(dinala|inalalayan)( niya)?( ito| siya| ang lalaki)? sa (bahay )?(panuluyan|tuluyan|pagamutan|matutuluyan)( at inalagaan)?'
 WHEN 'v4_h_n07:2' THEN '(binigyan|nagbigay)( niya)?( ang may ari)? ng (dalawang )?(salaping pilak|denario|denarii|pera)( sa may ari ng (bahay )?panuluyan)?'
 WHEN 'v4_m_n01:2' THEN '(binigyan|nagbigay)( niya)?( ang may ari)? ng (dalawang )?(salaping pilak|denario|denarii|pera)( sa may ari ng (bahay )?panuluyan)?'
 WHEN 'v4_h_n07:3' THEN '(binuhusan|nilagyan)( niya)? (ng langis at alak (ang )?(mga )?sugat( ng lalaki)?|(ang )?(mga )?sugat( ng lalaki)? ng langis at alak)'
 WHEN 'v4_m_n01:3' THEN '(binuhusan|nilagyan)( niya)? (ng langis at alak (ang )?(mga )?sugat( ng lalaki)?|(ang )?(mga )?sugat( ng lalaki)? ng langis at alak)'
 WHEN 'v4_h_n08:0' THEN '(pagkagutom )?(pagbibigay ng )?pagkain( sa (mga )?(gutom|nagugutom))?|pinakain( noong nagugutom)?|nagutom|nagugutom|pagkagutom'
 WHEN 'v4_h_n08:1' THEN '(pagkauhaw )?(pagbibigay ng )?(tubig|maiinom|inumin)( sa (mga )?(uhaw|nauuhaw))?|pinainom( noong nauuhaw| nung nauuhaw)?|nauhaw|nauuhaw|pagkauhaw'
 WHEN 'v4_h_n08:2' THEN '(pagpatuloy sa (mga )?dayuhan|dayuhan at pinatuloy|pinatuloy ang (mga )?dayuhan)'
 WHEN 'v4_h_n08:3' THEN '(pagbibigay ng )?damit( sa (mga )?walang maisuot)?|walang maisuot ngunit dinamitan'
 WHEN 'v4_h_n08:4' THEN '(pagdalaw sa (mga )?may sakit|nagkasakit at (inyong )?dinalaw)'
 WHEN 'v4_h_n08:5' THEN '(pagdalaw sa (mga )?bilanggo|nabilanggo at (inyong )?pinuntahan)'
 WHEN 'v4_m_n03:0' THEN '(nilikha (ang )?)?(liwanag|light)'
 WHEN 'v4_m_n03:1' THEN '(nilikha (ang )?)?(kalawakan|langit|firmament|expanse)'
 WHEN 'v4_m_n04:0' THEN '(si )?(timoteo|timothy|timotheus)'
 WHEN 'v4_m_n04:1' THEN '(si )?(silas|silvanus)'
 WHEN 'v4_m_n05:0' THEN '(gawing tinapay (ang )?(mga )?bato|gawin (ang )?(mga )?bato na tinapay)'
 WHEN 'v4_m_n05:1' THEN '(tumalon|magpatihulog|ihulog ang sarili) (mula )?sa (tuktok ng )?templo'
 WHEN 'v4_m_n05:2' THEN '(sambahin|sumamba kay) (si )?(satanas|diyablo)( kapalit ng (mga )?kaharian)?'
 WHEN 'v4_m_n06:0' THEN '(dumating|maparito) (ang )?(iyong )?kaharian'
 WHEN 'v4_m_n06:1' THEN '(matupad|maganap) (ang )?(iyong )?kalooban'
 WHEN 'v4_m_n06:2' THEN '(bigyan|bigyan mo|ibigay mo) (kami|sa amin)( ng)? (aming )?(pagkain|kakanin|tinapay)( sa araw araw| araw araw| ngayon)?'
 WHEN 'v4_m_n06:3' THEN '(patawarin|ipatawad)( mo)? (ang )?(aming )?(kasalanan|mga kasalanan|mga utang|utang)'
 WHEN 'v4_m_n06:4' THEN '(iligtas|ilayo)( kami)? sa (tukso|pagtukso)'
 WHEN 'v4_m_n06:5' THEN '(iligtas|ilayo)( kami)? sa (masama|kasamaan)'
 WHEN 'v4_m_n06:6' THEN '(banal|pakabanalin|sambahin) (ang )?(iyong )?(pangalan|ngalan)( mo)?'
 ELSE NULL END;
 FOR piece IN SELECT DISTINCT v FROM (SELECT s v UNION ALL SELECT private.buklod_bible_v4_enum_normalize(x) FROM regexp_split_to_table(p_answer,'[,;/]','i') x) t WHERE v<>'' LOOP
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(grp) a(v) WHERE private.buklod_bible_v4_reviewed_match(piece,a.v)) THEN RETURN true; END IF;
  IF rule IS NOT NULL AND piece ~ ('^('||rule||')$') THEN RETURN true; END IF;
  IF jsonb_typeof(p_spec->'semantic_patterns'->p_group)='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_spec->'semantic_patterns'->p_group) r(v) WHERE length(r.v)<=500 AND piece ~ ('^('||r.v||')$')) THEN RETURN true; END IF;
 END LOOP;
 -- Preserve previously accepted conjunction-split answers, but only after negation check.
 RETURN EXISTS(SELECT 1 FROM private.buklod_bible_v4_enum_parts(p_answer) part(v) CROSS JOIN jsonb_array_elements_text(grp) a(v) WHERE private.buklod_bible_v4_reviewed_match(part.v,a.v));
END;
$f$;

CREATE OR REPLACE FUNCTION private.buklod_bible_v4_concept_units(p_question text,p_answers jsonb,p_spec jsonb)
RETURNS integer LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $f$
DECLARE n integer:=0; i integer; j integer; left_groups integer[]:='{}'; right_groups integer[]:='{}';
BEGIN
 IF jsonb_typeof(p_answers) IS DISTINCT FROM 'array' OR jsonb_array_length(p_answers)<>2 OR jsonb_typeof(p_spec->'groups') IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_answers) v WHERE jsonb_typeof(v)<>'string' OR length(v#>>'{}')>120) THEN RETURN 0; END IF;
 IF private.buklod_bible_v4_reviewed_match(p_answers->>0,p_answers->>1) THEN RETURN 0; END IF;
 FOR i IN 0..jsonb_array_length(p_spec->'groups')-1 LOOP
  IF private.buklod_bible_v4_concept_match(p_question,p_answers->>0,i,p_spec) THEN left_groups:=array_append(left_groups,i); END IF;
  IF private.buklod_bible_v4_concept_match(p_question,p_answers->>1,i,p_spec) THEN right_groups:=array_append(right_groups,i); END IF;
 END LOOP;
 -- One credit per answer slot, with distinct concept assignment across slots.
 IF EXISTS(SELECT 1 FROM unnest(left_groups) l CROSS JOIN unnest(right_groups) r WHERE l<>r) THEN RETURN 2; END IF;
 IF cardinality(left_groups)+cardinality(right_groups)>0 THEN RETURN 1; END IF;
 RETURN 0;
END;
$f$;

REVOKE ALL ON FUNCTION private.buklod_bible_v4_reviewed_match(text,text),private.buklod_bible_v4_concept_match(text,text,integer,jsonb),private.buklod_bible_v4_concept_units(text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;

DO $gate$
DECLARE old_def text; new_def text; c record; spec jsonb; actual int;
BEGIN
 -- Keep the exact current production authentication, attempt locking, essay rubric, BP and finalization.
 SELECT pg_get_functiondef('public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)'::regprocedure) INTO old_def;
 IF md5(old_def)<>'5b1bf90260ca39cb5961711c7e3f4f91' THEN RAISE EXCEPTION 'Production checker baseline changed'; END IF;
 -- Replace via exact section boundaries, not a broad pattern.
 IF strpos(old_def,'   -- Acts 15 requires meaning-preserving')=0 OR strpos(old_def,'  else'||chr(10)||'   if jsonb_typeof(v_answer)<>''string'' or length(trim(p_answers->>q.id))<30')=0 THEN RAISE EXCEPTION 'Cannot locate checker splice'; END IF;
 new_def:=left(old_def,strpos(old_def,'   -- Acts 15 requires meaning-preserving')-1)||'   item_units:=private.buklod_bible_v4_concept_units(q.id,v_answer,q.answer_spec);'||chr(10)||substr(old_def,strpos(old_def,'  else'||chr(10)||'   if jsonb_typeof(v_answer)<>''string'' or length(trim(p_answers->>q.id))<30'));
 new_def:=replace(new_def,'where lower(trim(regexp_replace(z.value,''[[:punct:]]'','''',''g'')))=answer_text) then item_units:=2;end if;','where private.buklod_bible_v4_reviewed_match(p_answers->>q.id,z.value)) then item_units:=2;end if;');
 IF new_def=old_def OR strpos(new_def,'private.buklod_bible_v4_reviewed_match(p_answers->>q.id,z.value)')=0 OR strpos(new_def,'private.buklod_bible_v4_grade_essay')=0 OR strpos(new_def,'private.buklod_bible_v4_finalize')=0 THEN RAISE EXCEPTION 'Checker patch contract failed'; END IF;
 FOR c IN SELECT * FROM (VALUES
 ('v4_h_n04','["Hinugasan ang sugat","Nagpa bautismo"]'::jsonb,2),
 ('v4_h_n04','["Nilinis niya ang mga sugat","Nagpa-binyag siya"]'::jsonb,2),
 ('v4_h_n04','["hindi hinugasan ang sugat","hindi nagpabautismo"]'::jsonb,0),
 ('v4_h_n04','["hinugasan ang sugat","nilinis ang sugat"]'::jsonb,1),
 ('v4_h_n04','["naghugas ng sugat at nagpabautismo","natulog"]'::jsonb,1),
 ('v4_h_n02','["Wiking wili silang nakikinig sa mga paliwanag ni Pablo","Sinasaloksik nila ang Kasulatan upang tingnan kung totoo nga ang sinasabi ni Pablo"]'::jsonb,2),
 ('v4_h_n01','["Pangangaral ng salita / preaching","Pangangasiwa ng pamamahagi ng ikabubuhay / livelihood "]'::jsonb,2),
 ('v4_h_n08','["Nagutom ","Nauhaw"]'::jsonb,2),
 ('v4_h_n08','["Pagkagutom – Pagbibigay ng pagkain.","Pagkauhaw – Pagbibigay ng maiinom."]'::jsonb,2),
 ('v4_m_n04','["si Timoteo","si Silas"]'::jsonb,2),
 ('v4_m_n04','["Timoteo","Timothy"]'::jsonb,1),
 ('v4_m_n04','["Pablo","Silas"]'::jsonb,1),
 ('v4_m_n03','["Nilikha ang liwanag","Nilikha ang langit"]'::jsonb,2),
 ('v4_h_n07','["Binuhusan ng langis at alak ang sugat","Binigyan ng salaping pilak"]'::jsonb,2),
 ('v4_h_n03','["dugo","pakikiapid"]'::jsonb,2),
 ('v4_m_n06','["do not lead us into temptation","thy will be done"]'::jsonb,2)
 ) v(id,answers,expected) LOOP
 SELECT answer_spec INTO STRICT spec FROM private.buklod_bible_v4_questions WHERE id=c.id AND active AND reviewed;
 actual:=private.buklod_bible_v4_concept_units(c.id,c.answers,spec);
 IF actual<>c.expected THEN RAISE EXCEPTION 'Concept regression % % expected % got %; matches %',c.id,c.answers,c.expected,actual,(SELECT jsonb_agg(jsonb_build_array(i,private.buklod_bible_v4_concept_match(c.id,c.answers->>0,i,spec),private.buklod_bible_v4_concept_match(c.id,c.answers->>1,i,spec))) FROM generate_series(0,jsonb_array_length(spec->'groups')-1) i); END IF;
 END LOOP;
 IF NOT private.buklod_bible_v4_reviewed_match('1. Simon   Peter','Simon Peter') OR private.buklod_bible_v4_reviewed_match('not Moses','Moses') THEN RAISE EXCEPTION 'Identification normalization regression'; END IF;
 EXECUTE new_def;
 IF has_function_privilege('anon','public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)','EXECUTE') OR NOT has_function_privilege('authenticated','public.submit_my_buklod_bible_quiz_v4(uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','private.buklod_bible_v4_concept_units(text,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Checker permissions regression'; END IF;
END;
$gate$;
