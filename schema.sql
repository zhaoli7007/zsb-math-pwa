-- 数径 · 专升本数学个性化辅导 PWA
-- Cloudflare D1（SQLite）初始化脚本。重复执行不会删除已有数据。

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'blank' CHECK (type IN ('choice', 'blank', 'solution')),
  knowledge_point TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  stem_latex TEXT NOT NULL,
  options_latex TEXT NOT NULL DEFAULT '[]',
  answer_latex TEXT NOT NULL DEFAULT '',
  analysis_latex TEXT NOT NULL DEFAULT '',
  formula_image_url TEXT,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_published ON questions (published);
CREATE INDEX IF NOT EXISTS idx_questions_knowledge_point ON questions (knowledge_point);

CREATE TABLE IF NOT EXISTS test_sessions (
  session_id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  question_ids TEXT NOT NULL DEFAULT '[]',
  answers TEXT NOT NULL DEFAULT '{}',
  per_question_result TEXT NOT NULL DEFAULT '[]',
  per_knowledge_point TEXT NOT NULL DEFAULT '{}',
  score REAL NOT NULL DEFAULT 0,
  score_rate REAL NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_student_created
  ON test_sessions (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,
  student_id TEXT NOT NULL,
  content_md TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_student_created
  ON reports (student_id, created_at DESC);
