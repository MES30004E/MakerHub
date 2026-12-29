CREATE TABLE component_specs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE project_requirements (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  spec_id TEXT NOT NULL REFERENCES component_specs(id),
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
  bom_id TEXT UNIQUE REFERENCES bom(id) ON DELETE SET NULL,
  PRIMARY KEY(project_id, spec_id)
) STRICT;

CREATE INDEX requirement_specs ON project_requirements(spec_id);
