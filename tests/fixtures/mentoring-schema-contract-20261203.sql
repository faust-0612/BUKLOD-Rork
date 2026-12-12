-- Schema-only disposable fixture derived from catalog column types and PK/unique constraints.
-- No production rows, function bodies, grants, secrets, or default expressions copied.
-- Stubs deny authorization and side effects. This tests candidate compilation/disabled paths/ACL,
-- not real production permissions, reward integration, or live data behavior.
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema storage; create schema private; create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema auth,public to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create type "public"."app_role" as enum ('member','leader','pastor','local_admin','system_admin');
create type "public"."feedback_category" as enum ('bug','usability','content','privacy','feature_request','other');
create type "public"."feedback_status" as enum ('new','triaged','in_progress','resolved','closed');
create type "public"."lesson_type" as enum ('reading','video','reflection','quiz','assignment');
create type "public"."track_status" as enum ('draft','published','archived');
create type "storage"."buckettype" as enum ('STANDARD','ANALYTICS','VECTOR');
create table "auth"."users" (
 "instance_id" uuid,
 "id" uuid,
 "aud" character varying(255),
 "role" character varying(255),
 "email" character varying(255),
 "encrypted_password" character varying(255),
 "email_confirmed_at" timestamp with time zone,
 "invited_at" timestamp with time zone,
 "confirmation_token" character varying(255),
 "confirmation_sent_at" timestamp with time zone,
 "recovery_token" character varying(255),
 "recovery_sent_at" timestamp with time zone,
 "email_change_token_new" character varying(255),
 "email_change" character varying(255),
 "email_change_sent_at" timestamp with time zone,
 "last_sign_in_at" timestamp with time zone,
 "raw_app_meta_data" jsonb,
 "raw_user_meta_data" jsonb,
 "is_super_admin" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "phone" text,
 "phone_confirmed_at" timestamp with time zone,
 "phone_change" text,
 "phone_change_token" character varying(255),
 "phone_change_sent_at" timestamp with time zone,
 "confirmed_at" timestamp with time zone,
 "email_change_token_current" character varying(255),
 "email_change_confirm_status" smallint,
 "banned_until" timestamp with time zone,
 "reauthentication_token" character varying(255),
 "reauthentication_sent_at" timestamp with time zone,
 "is_sso_user" boolean,
 "deleted_at" timestamp with time zone,
 "is_anonymous" boolean,
 UNIQUE (phone),
 PRIMARY KEY (id)
);
create table "private"."buklod_community_qmp_accounts" (
 "user_id" uuid,
 "settlement_period_id" uuid,
 "qualified_qmp" bigint,
 "held_qmp" bigint,
 "reversed_qmp" bigint,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (user_id, settlement_period_id)
);
create table "private"."buklod_community_qmp_events" (
 "id" uuid,
 "user_id" uuid,
 "content_id" uuid,
 "source_event_key" text,
 "contribution_type" text,
 "base_qmp" bigint,
 "bonus_qmp" bigint,
 "total_qmp" bigint,
 "settlement_period_id" uuid,
 "rule_version" text,
 "state" text,
 "qualification_state" text,
 "reason_code" text,
 "metadata" jsonb,
 "created_at" timestamp with time zone,
 "finalized_at" timestamp with time zone,
 PRIMARY KEY (id),
 UNIQUE (source_event_key)
);
create table "private"."buklod_community_qmp_rule_versions" (
 "rule_version" text,
 "status" text,
 "effective_from" timestamp with time zone,
 "effective_to" timestamp with time zone,
 "config" jsonb,
 "created_by" uuid,
 "approved_by" uuid,
 "reason" text,
 "created_at" timestamp with time zone,
 PRIMARY KEY (rule_version)
);
create table "private"."buklod_community_settlement_periods" (
 "id" uuid,
 "period_key" text,
 "starts_at" timestamp with time zone,
 "ends_at" timestamp with time zone,
 "status" text,
 "rule_version" text,
 "finalized_at" timestamp with time zone,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 UNIQUE (period_key),
 PRIMARY KEY (id)
);
create table "private"."buklod_r2_mentor_session_evidence" (
 "session_id" uuid,
 "mentor_id" uuid,
 "photo_path" text,
 "submitted_at" timestamp with time zone,
 PRIMARY KEY (session_id)
);
create table "public"."buklod_abc_growth_progress" (
 "user_id" uuid,
 "lesson_id" text,
 "completed_at" timestamp with time zone,
 "point_ledger_id" uuid,
 "source_key" text,
 "created_at" timestamp with time zone,
 PRIMARY KEY (user_id, lesson_id),
 UNIQUE (user_id, source_key)
);
create table "public"."buklod_ai_validation_attempts" (
 "id" uuid,
 "user_id" uuid,
 "question_id" text,
 "module" text,
 "answer_hash" text,
 "response_snapshot" text,
 "status" text,
 "feedback" jsonb,
 "scores" jsonb,
 "model" text,
 "fail_open" boolean,
 "attachments" jsonb,
 "question_context" jsonb,
 "created_at" timestamp with time zone,
 PRIMARY KEY (id)
);
create table "public"."buklod_foundation_protected_principals" (
 "principal_key" text,
 "user_id" uuid,
 "protected" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (principal_key)
);
create table "public"."buklod_points_ledger" (
 "id" uuid,
 "user_id" uuid,
 "direction" text,
 "points" integer,
 "activity_type" text,
 "source_key" text,
 "source_id" uuid,
 "description" text,
 "awarded_by" uuid,
 "created_at" timestamp with time zone,
 "claim_state" text,
 "formation_stage_code" integer,
 PRIMARY KEY (id),
 UNIQUE (user_id, source_key)
);
create table "public"."buklod_scope_memberships" (
 "id" uuid,
 "scope_id" uuid,
 "user_id" uuid,
 "membership_status" text,
 "membership_source" text,
 "invited_by" uuid,
 "joined_at" timestamp with time zone,
 "left_at" timestamp with time zone,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (id),
 UNIQUE (scope_id, user_id)
);
create table "public"."buklod_scope_role_assignments" (
 "id" uuid,
 "scope_id" uuid,
 "user_id" uuid,
 "role_key" text,
 "status" text,
 "assigned_by" uuid,
 "revoked_at" timestamp with time zone,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (id),
 UNIQUE (scope_id, user_id, role_key)
);
create table "public"."buklod_scopes" (
 "id" uuid,
 "scope_type" text,
 "name" text,
 "slug" text,
 "description" text,
 "status" text,
 "visibility" text,
 "parent_scope_id" uuid,
 "created_by" uuid,
 "logo_url" text,
 "cover_url" text,
 "theme" jsonb,
 "metadata" jsonb,
 "geo_level" text,
 "geo_country" text,
 "geo_province" text,
 "geo_city_municipality" text,
 "geo_barangay" text,
 "geo_key" text,
 "last_activity_at" timestamp with time zone,
 "archived_at" timestamp with time zone,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "latitude" double precision,
 "longitude" double precision,
 "safe_location_label" text,
 "map_location_updated_at" timestamp with time zone,
 "map_location_updated_by" uuid,
 "organization_id" uuid,
 "profile_photo_path" text,
 PRIMARY KEY (id)
);
create table "public"."buklod_user_preferences" (
 "user_id" uuid,
 "faith_identity" text,
 "show_faith_content" boolean,
 "onboarding_version" integer,
 "preferences_completed" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "profile_locked" boolean,
 PRIMARY KEY (user_id)
);
create table "public"."daily_bible_submissions" (
 "id" uuid,
 "assignment_id" uuid,
 "user_id" uuid,
 "answer_text" text,
 "answer_language" text,
 "submitted_at" timestamp with time zone,
 "submitted_on_time" boolean,
 "reward_amount" numeric(10,2),
 "status" text,
 "reviewed_by" uuid,
 "reviewed_at" timestamp with time zone,
 "admin_note" text,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "bible_text" text,
 "bible_photo_path" text,
 "reflection_photo_path" text,
 "reflection_quality_awarded" boolean,
 "reflection_quality_reviewed_by" uuid,
 "reflection_quality_reviewed_at" timestamp with time zone,
 "reflection_quality_note" text,
 "question_answers" jsonb,
 "cluster_id" uuid,
 "cluster_resolution_source" text,
 "cluster_resolved_at" timestamp with time zone,
 UNIQUE (assignment_id, user_id),
 PRIMARY KEY (id)
);
create table "public"."devotional_reward_submissions" (
 "id" uuid,
 "user_id" uuid,
 "devotional_id" uuid,
 "completion_id" uuid,
 "reflection_id" uuid,
 "devotional_title_snapshot" text,
 "reflection_snapshot" text,
 "application_snapshot" text,
 "reward_amount" numeric(10,2),
 "status" text,
 "submitted_at" timestamp with time zone,
 "reviewed_by" uuid,
 "reviewed_at" timestamp with time zone,
 "admin_note" text,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (id),
 UNIQUE (user_id, devotional_id)
);
create table "public"."learning_lesson_responses" (
 "id" uuid,
 "user_id" uuid,
 "enrollment_id" uuid,
 "lesson_id" uuid,
 "question_answers" jsonb,
 "reflection_text" text,
 "submitted_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 PRIMARY KEY (id),
 UNIQUE (user_id, lesson_id)
);
create table "public"."learning_lessons" (
 "id" uuid,
 "track_id" uuid,
 "lesson_number" integer,
 "title" text,
 "lesson_type" "public"."lesson_type",
 "scripture_reference" text,
 "content" text,
 "reflection_question" text,
 "assignment_prompt" text,
 "estimated_minutes" integer,
 "is_required" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "bayanihan_reward" numeric(10,2),
 "content_ready" boolean,
 "source_document" text,
 "source_page_start" integer,
 "source_page_end" integer,
 "generated_questions_fil" jsonb,
 "generated_questions_en" jsonb,
 "questions_locked" boolean,
 "audio_url" text,
 "lesson_code" text,
 "source_section" text,
 "content_provenance" jsonb,
 "content_hash" text,
 "ai_validation_context" jsonb,
 PRIMARY KEY (id),
 UNIQUE (track_id, lesson_number)
);
create table "public"."learning_tracks" (
 "id" uuid,
 "title" text,
 "slug" text,
 "description" text,
 "category" text,
 "cover_url" text,
 "status" "public"."track_status",
 "is_required" boolean,
 "created_by" uuid,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "formation_program" text,
 "stage_code" text,
 "stage_order" integer,
 "buklod_component_code" text,
 PRIMARY KEY (id),
 UNIQUE (slug)
);
create table "public"."lesson_progress" (
 "id" uuid,
 "enrollment_id" uuid,
 "lesson_id" uuid,
 "user_id" uuid,
 "started_at" timestamp with time zone,
 "completed_at" timestamp with time zone,
 "reflection_text" text,
 "updated_at" timestamp with time zone,
 "submitted_for_validation_at" timestamp with time zone,
 UNIQUE (enrollment_id, lesson_id),
 PRIMARY KEY (id)
);
create table "public"."member_lesson_attempts" (
 "id" uuid,
 "user_id" uuid,
 "lesson_id" uuid,
 "enrollment_id" uuid,
 "attempt_number" smallint,
 "pastor_id" uuid,
 "pastor_note" text,
 "pastor_validated_at" timestamp with time zone,
 "review_status" text,
 "admin_id" uuid,
 "admin_reviewed_at" timestamp with time zone,
 "admin_note" text,
 "reward_amount" numeric(10,2),
 "reset_by" uuid,
 "reset_at" timestamp with time zone,
 "reset_reason" text,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "supersedes_attempt_id" uuid,
 "repeat_request_id" uuid,
 "is_active_attempt" boolean,
 PRIMARY KEY (id),
 UNIQUE (user_id, lesson_id, attempt_number)
);
create table "public"."mentor_assignments" (
 "mentor_id" uuid,
 "disciple_id" uuid,
 "assigned_by" uuid,
 "is_active" boolean,
 "assigned_at" timestamp with time zone,
 PRIMARY KEY (mentor_id, disciple_id)
);
create table "public"."mentor_teaching_sessions" (
 "id" uuid,
 "mentor_id" uuid,
 "lesson_id" uuid,
 "church_id" uuid,
 "session_date" date,
 "participant_count" integer,
 "mentor_notes" text,
 "status" text,
 "pastor_id" uuid,
 "pastor_validated_at" timestamp with time zone,
 "pastor_note" text,
 "admin_id" uuid,
 "admin_reviewed_at" timestamp with time zone,
 "admin_note" text,
 "reward_amount" numeric(10,2),
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "session_location" text,
 PRIMARY KEY (id)
);
create table "public"."mentoring_lesson_releases" (
 "id" uuid,
 "component_code" text,
 "stage_code" integer,
 "release_number" integer,
 "title_fil" text,
 "title_en" text,
 "scripture_reference" text,
 "content_fil" text,
 "content_en" text,
 "reflection_question_fil" text,
 "reflection_question_en" text,
 "assignment_prompt_fil" text,
 "assignment_prompt_en" text,
 "release_date" date,
 "reward_amount" numeric(10,2),
 "target_scope" text,
 "target_church_id" uuid,
 "target_group_id" uuid,
 "status" text,
 "created_by" uuid,
 "created_at" timestamp with time zone,
 "reviewed_by" uuid,
 "reviewed_at" timestamp with time zone,
 "admin_note" text,
 "published_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "generated_questions_fil" jsonb,
 "generated_questions_en" jsonb,
 "questions_locked" boolean,
 "audio_url" text,
 UNIQUE (component_code, release_number),
 PRIMARY KEY (id)
);
create table "public"."mentoring_release_recipients" (
 "release_id" uuid,
 "user_id" uuid,
 "church_id_snapshot" uuid,
 "group_id_snapshot" uuid,
 "assigned_at" timestamp with time zone,
 PRIMARY KEY (release_id, user_id)
);
create table "public"."mentoring_release_submissions" (
 "id" uuid,
 "release_id" uuid,
 "user_id" uuid,
 "response_text" text,
 "response_language" text,
 "submitted_at" timestamp with time zone,
 "reward_amount" numeric(10,2),
 "status" text,
 "reviewed_by" uuid,
 "reviewed_at" timestamp with time zone,
 "admin_note" text,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "question_answers" jsonb,
 "reflection_text" text,
 PRIMARY KEY (id),
 UNIQUE (release_id, user_id)
);
create table "public"."profiles" (
 "id" uuid,
 "full_name" text,
 "mobile" text,
 "birth_date" date,
 "sex" text,
 "avatar_url" text,
 "church_id" uuid,
 "role" "public"."app_role",
 "is_active" boolean,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "preferred_language" text,
 "quick_note" text,
 "first_name" text,
 "middle_name" text,
 "surname" text,
 "suffix" text,
 "username" text,
 "login_method" text,
 "login_identifier" text,
 "is_verified" boolean,
 "verified_by" uuid,
 "verified_at" timestamp with time zone,
 "preferred_bible_version" text,
 "connection_type" text,
 "trust_level" smallint,
 "profile_background_url" text,
 "user_deactivated_at" timestamp with time zone,
 "user_deactivation_reason" text,
 "user_deactivation_prev_active" boolean,
 "last_user_reactivated_at" timestamp with time zone,
 PRIMARY KEY (id)
);
create table "public"."user_feedback" (
 "id" uuid,
 "user_id" uuid,
 "church_id" uuid,
 "group_id" uuid,
 "category" "public"."feedback_category",
 "title" text,
 "message" text,
 "status" "public"."feedback_status",
 "app_version" text,
 "app_environment" text,
 "diagnostics" jsonb,
 "assigned_to" uuid,
 "resolution" text,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "resolved_at" timestamp with time zone,
 PRIMARY KEY (id)
);
create table "public"."user_roles" (
 "user_id" uuid,
 "role" text,
 "is_active" boolean,
 "granted_by" uuid,
 "granted_at" timestamp with time zone,
 "revoked_by" uuid,
 "revoked_at" timestamp with time zone,
 PRIMARY KEY (user_id, role)
);
create table "storage"."buckets" (
 "id" text,
 "name" text,
 "owner" uuid,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "public" boolean,
 "avif_autodetection" boolean,
 "file_size_limit" bigint,
 "allowed_mime_types" text[],
 "owner_id" text,
 "type" "storage"."buckettype" default 'STANDARD',
 "versioning_status" text,
 "lifecycle_configuration" jsonb,
 "lifecycle_configuration_generation" uuid,
 PRIMARY KEY (id)
);
create table "storage"."objects" (
 "id" uuid,
 "bucket_id" text,
 "name" text,
 "owner" uuid,
 "created_at" timestamp with time zone,
 "updated_at" timestamp with time zone,
 "last_accessed_at" timestamp with time zone,
 "metadata" jsonb,
 "path_tokens" text[],
 "version" text,
 "owner_id" text,
 "user_metadata" jsonb,
 "archived_at" timestamp with time zone,
 "is_delete_marker" boolean,
 "is_versioned" boolean,
 PRIMARY KEY (id)
);
alter table storage.objects enable row level security;
create function "private"."buklod_community_qmp_ensure_period_v1"() returns private.buklod_community_settlement_periods language plpgsql as $$begin raise exception 'Fixture blocks external side effects';end;$$;
create function "private"."buklod_is_platform_official_v1"(p_user_id uuid) returns boolean language sql stable as $$select false$$;
create function "public"."_buklod_ai_answer_hash_v1"(p_response text) returns text language sql stable as $$select null::text$$;
create function "public"."buklod_award_verification_points_v1"(p_user_id uuid, p_points integer, p_activity_type text, p_source_key text, p_source_id uuid DEFAULT NULL::uuid, p_description text DEFAULT NULL::text, p_awarded_by uuid DEFAULT NULL::uuid) returns void language plpgsql as $$begin raise exception 'Fixture blocks external side effects';end;$$;
create function "public"."buklod_bsoc_can"(p_permission_key text) returns boolean language sql stable as $$select false$$;
create function "public"."buklod_formation_evaluate_stage_access"(p_user_id uuid, p_stage_code integer) returns jsonb language sql stable as $$select null::jsonb$$;
create function "public"."buklod_get_formation_entry_scope_v1"(p_feature_key text) returns uuid language sql stable as $$select null::uuid$$;
create function "public"."buklod_is_system_admin"() returns boolean language sql stable as $$select false$$;
create function "public"."buklod_lesson_ai_auto_approval_ready_v1"(p_progress_id uuid, p_user_id uuid) returns boolean language sql stable as $$select false$$;
create function "public"."buklod_queue_notification_once_v1"(p_user_id uuid, p_title text, p_body text, p_kind text, p_data jsonb, p_dedupe_key text) returns uuid language plpgsql as $$begin raise exception 'Fixture blocks external side effects';end;$$;
create function "public"."buklod_user_is_active_scope_member"(p_scope_id uuid, p_user_id uuid DEFAULT auth.uid()) returns boolean language sql stable as $$select false$$;
create function "public"."has_capability"(p_user_id uuid, p_capability text) returns boolean language sql stable as $$select false$$;
create function "storage"."extension"(name text) returns text language sql stable as $$select reverse(split_part(reverse(name),'.',1))$$;
create function "storage"."foldername"(name text) returns text[] language sql stable as $$select string_to_array(name,'/')$$;
