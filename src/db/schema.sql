-- PRAGMA foreign_keys = ON;

-- Projects: Root container for a novel
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    genre TEXT NOT NULL DEFAULT 'cultivation',
    sub_genre TEXT,
    target_language TEXT NOT NULL DEFAULT 'en',
    inspiration_tradition TEXT NOT NULL DEFAULT 'translated_cultivation',
    summary TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Story Bibles: High-level narrative blueprint and constraints
CREATE TABLE IF NOT EXISTS story_bibles (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    premise TEXT NOT NULL,
    core_conflict TEXT NOT NULL,
    themes TEXT NOT NULL, -- JSON array of strings
    tone_guidelines TEXT NOT NULL,
    target_audience TEXT,
    serialization_hooks TEXT, -- JSON array of long-term hooks/mysteries
    forbidden_tropes TEXT, -- JSON array of strings
    version INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Canon Entities: Characters, Sects, Locations, Cultivation Realms, Artifacts, Rules
CREATE TABLE IF NOT EXISTS canon_entities (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category TEXT NOT NULL, -- 'character', 'location', 'faction', 'realm', 'item', 'rule'
    name TEXT NOT NULL,
    aliases TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
    pinyin TEXT,
    power_level TEXT, -- e.g. "Core Formation Mid-Stage", "Tier 3 Knight"
    power_rank INTEGER DEFAULT 0,
    role TEXT, -- e.g. "Protagonist", "Antagonist", "Mentor", "Sect Elder"
    personality_traits TEXT NOT NULL DEFAULT '[]', -- JSON array
    voice_description TEXT,
    secrets TEXT NOT NULL DEFAULT '[]', -- JSON array
    goals TEXT NOT NULL DEFAULT '[]', -- JSON array
    status TEXT NOT NULL DEFAULT 'alive', -- 'alive', 'dead', 'unknown', 'sealed'
    attributes TEXT NOT NULL DEFAULT '{}', -- JSON object for arbitrary structured data
    introduced_in_chapter INTEGER,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_canon_project_category ON canon_entities(project_id, category);
CREATE INDEX IF NOT EXISTS idx_canon_name ON canon_entities(project_id, name);

-- Termbase: Strict terminology, translation register, and forbidden substitutions
CREATE TABLE IF NOT EXISTS termbase (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL, -- e.g. "nascent-soul", "qi-gathering"
    category TEXT NOT NULL, -- 'cultivation_realm', 'technique', 'herb_pill', 'organization', 'general'
    source_term TEXT, -- Chinese / Original term (e.g. "元婴")
    english_translation TEXT NOT NULL, -- Official translation (e.g. "Nascent Soul")
    pinyin TEXT, -- (e.g. "Yuanying")
    forbidden_substitutions TEXT NOT NULL DEFAULT '[]', -- e.g. ["Infant Soul", "Origin Baby"]
    required_context_note TEXT,
    is_locked BOOLEAN NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_termbase_concept ON termbase(project_id, concept_id);

-- Plot Threads: Active narrative arcs, promises, foreshadowing, and mysteries
CREATE TABLE IF NOT EXISTS plot_threads (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'main_plot', -- 'main_plot', 'sub_plot', 'character_arc', 'mystery'
    status TEXT NOT NULL DEFAULT 'open', -- 'open', 'progressing', 'resolved', 'dropped'
    introduced_chapter INTEGER NOT NULL DEFAULT 1,
    target_resolution_chapter INTEGER,
    resolved_in_chapter INTEGER,
    notes TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Story Arcs (Volumes / Major Sagas)
CREATE TABLE IF NOT EXISTS story_arcs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    arc_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    goals TEXT NOT NULL DEFAULT '[]', -- JSON array
    start_chapter INTEGER NOT NULL,
    end_chapter INTEGER,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_arcs_project_number ON story_arcs(project_id, arc_number);

-- Chapters: Outlines, Beat Sheets, and Metadata
CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    arc_id TEXT REFERENCES story_arcs(id) ON DELETE SET NULL,
    chapter_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    pov_character_id TEXT REFERENCES canon_entities(id),
    target_word_count INTEGER NOT NULL DEFAULT 2000,
    tension_level INTEGER NOT NULL DEFAULT 5, -- 1 to 10
    cliffhanger_hook TEXT,
    beats TEXT NOT NULL DEFAULT '[]', -- JSON array of { id, order, instruction, expected_characters, target_words }
    key_events TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
    active_canon_ids TEXT NOT NULL DEFAULT '[]', -- JSON array of canon_entities.id
    active_plot_thread_ids TEXT NOT NULL DEFAULT '[]', -- JSON array of plot_threads.id
    status TEXT NOT NULL DEFAULT 'outlined', -- 'outlined', 'drafting', 'audited', 'approved'
    approved_draft_id TEXT, -- points to chapter_drafts(id)
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chapters_number ON chapters(project_id, chapter_number);

-- Chapter Drafts: Iterations, prose variations, and version history
CREATE TABLE IF NOT EXISTS chapter_drafts (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    version INTEGER NOT NULL DEFAULT 1,
    prose TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    model_name TEXT NOT NULL,
    temperature REAL DEFAULT 0.7,
    generation_time_ms INTEGER DEFAULT 0,
    audit_summary TEXT, -- JSON summary of L1 & L2 audit results
    is_approved BOOLEAN NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_drafts_chapter ON chapter_drafts(chapter_id, version);

-- Generation Options: Stores candidate choices before author commitment (Choice-First Architecture)
CREATE TABLE IF NOT EXISTS generation_options (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    stage TEXT NOT NULL, -- 'premise', 'character', 'world_rule', 'outline', 'beats', 'draft'
    reference_id TEXT, -- e.g. chapter_id if stage='draft' or 'beats'
    option_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT,
    payload TEXT NOT NULL, -- JSON data representing the candidate
    is_selected BOOLEAN NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_gen_options ON generation_options(project_id, stage, reference_id);
