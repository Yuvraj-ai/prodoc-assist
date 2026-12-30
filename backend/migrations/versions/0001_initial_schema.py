"""Initial Prodoc AI schema with sequences, RBAC FKs, IST slot checks, and hybrid RAG indexes

Revision ID: 0001_initial_schema
Revises: None
Create Date: 2026-12-30
"""
from __future__ import annotations

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None

UPGRADE_SQL = """
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE SEQUENCE IF NOT EXISTS patient_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS booking_ref_seq START 1;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'front_desk', 'clinician')),
  specialty TEXT,
  room_number TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS patients (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_code TEXT NOT NULL UNIQUE
    DEFAULT ('PT-' || lpad(nextval('patient_code_seq')::text, 4, '0'))
    CHECK (patient_code ~ '^PT-[0-9]{4,}$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  dob DATE NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('female', 'male', 'other')),
  blood_group TEXT CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  phone TEXT NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 7 AND 25),
  email TEXT,
  address TEXT NOT NULL CHECK (char_length(btrim(address)) BETWEEN 5 AND 300),
  emergency_contact_name TEXT NOT NULL,
  emergency_contact_phone TEXT NOT NULL,
  guardian_name TEXT,
  allergies TEXT[] NOT NULL DEFAULT '{}',
  chronic_tags TEXT[] NOT NULL DEFAULT '{}',
  insurance_provider TEXT,
  primary_clinician_id BIGINT NOT NULL REFERENCES users(id),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS patients_primary_clinician_idx ON patients (primary_clinician_id);
CREATE INDEX IF NOT EXISTS patients_created_by_idx ON patients (created_by);
CREATE INDEX IF NOT EXISTS patients_name_trgm_idx ON patients USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS patients_phone_idx ON patients (phone);
CREATE INDEX IF NOT EXISTS patients_dup_check_idx ON patients (lower(name), dob);

CREATE TABLE IF NOT EXISTS appointments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_ref TEXT NOT NULL UNIQUE
    DEFAULT ('BK-' || lpad(nextval('booking_ref_seq')::text, 4, '0'))
    CHECK (booking_ref ~ '^BK-[0-9]{4,}$'),
  patient_id BIGINT NOT NULL REFERENCES patients(id),
  clinician_id BIGINT NOT NULL REFERENCES users(id),
  start_at TIMESTAMPTZ NOT NULL,
  duration_minutes SMALLINT NOT NULL DEFAULT 30 CHECK (duration_minutes = 30),
  visit_type TEXT NOT NULL
    CHECK (visit_type IN ('new_consultation', 'follow_up', 'routine_review')),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'checked_in', 'completed', 'cancelled', 'no_show')),
  cancelled_reason TEXT,
  visit_summary TEXT,
  checked_in_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT appointments_ist_slot_chk CHECK (
    EXTRACT(MINUTE FROM (start_at AT TIME ZONE 'Asia/Kolkata')) IN (0, 30)
    AND EXTRACT(SECOND FROM start_at) = 0
    AND (start_at AT TIME ZONE 'Asia/Kolkata')::time BETWEEN TIME '09:00' AND TIME '17:30'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS appointments_active_slot_uidx
  ON appointments (clinician_id, start_at)
  WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS appointments_patient_start_idx ON appointments (patient_id, start_at DESC);
CREATE INDEX IF NOT EXISTS appointments_clinician_start_idx ON appointments (clinician_id, start_at DESC);
CREATE INDEX IF NOT EXISTS appointments_status_start_idx ON appointments (status, start_at);
CREATE INDEX IF NOT EXISTS appointments_created_by_idx ON appointments (created_by);

CREATE TABLE IF NOT EXISTS documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  is_security_test BOOLEAN NOT NULL DEFAULT FALSE,
  checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_chunks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  doc_title TEXT NOT NULL,
  heading TEXT NOT NULL,
  content TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(doc_title, '') || ' ' || coalesce(heading, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'B')
  ) STORED,
  embedding vector(768),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS document_chunks_doc_idx ON document_chunks (document_id);
CREATE INDEX IF NOT EXISTS document_chunks_fts_idx ON document_chunks USING gin (search_vector);
CREATE INDEX IF NOT EXISTS document_chunks_emb_idx ON document_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  context_patient_id BIGINT REFERENCES patients(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_sessions_user_updated_idx ON chat_sessions (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS chat_sessions_patient_idx ON chat_sessions (context_patient_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  followups JSONB NOT NULL DEFAULT '[]'::jsonb,
  latency_ms INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages (session_id, id ASC);
CREATE INDEX IF NOT EXISTS chat_messages_rate_limit_idx
  ON chat_messages (user_id, created_at DESC)
  WHERE role = 'user';

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  via TEXT NOT NULL CHECK (via IN ('ui', 'assistant')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_filter_idx ON audit_events (outcome, via, entity_type, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_user_idx ON audit_events (user_id, created_at DESC);
"""

DOWNGRADE_SQL = """
DROP TABLE IF EXISTS audit_events CASCADE;
DROP TABLE IF EXISTS chat_messages CASCADE;
DROP TABLE IF EXISTS chat_sessions CASCADE;
DROP TABLE IF EXISTS document_chunks CASCADE;
DROP TABLE IF EXISTS documents CASCADE;
DROP TABLE IF EXISTS appointments CASCADE;
DROP TABLE IF EXISTS patients CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP SEQUENCE IF EXISTS booking_ref_seq;
DROP SEQUENCE IF EXISTS patient_code_seq;
"""


def upgrade() -> None:
    for stmt in [s.strip() for s in UPGRADE_SQL.split(";") if s.strip()]:
        op.execute(stmt)


def downgrade() -> None:
    for stmt in [s.strip() for s in DOWNGRADE_SQL.split(";") if s.strip()]:
        op.execute(stmt)
