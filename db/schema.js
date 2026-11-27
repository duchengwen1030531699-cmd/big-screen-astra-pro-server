import { sqliteTable, text, integer, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const projects = sqliteTable(
  'screen_projects',
  {
    id: text('id').primaryKey(),
    owner: text('owner_id').notNull(),
    name: text('name').notNull(),
    config: text('config_json').notNull(),
    updated: integer('updated_at').notNull(),
  },
  (t) => [index('project_owner').on(t.owner)]
);
export const versions = sqliteTable(
  'screen_versions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    owner: text('owner_id').notNull(),
    name: text('name').notNull(),
    config: text('config_json').notNull(),
    created: integer('created_at').notNull(),
  },
  (t) => [index('version_owner_project').on(t.owner, t.projectId)]
);
export const publications = sqliteTable(
  'screen_publications',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    owner: text('owner_id').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    config: text('config_json').notNull(),
    mode: text('mode').notNull(),
    salt: text('password_salt'),
    passwordHash: text('password_hash'),
    tokenHash: text('token_hash'),
    sessionSecret: text('session_secret').notNull(),
    versionId: text('version_id').notNull(),
    updated: integer('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('publication_slug').on(t.slug),
    uniqueIndex('publication_owner_project').on(t.owner, t.projectId),
  ]
);
export const media = sqliteTable(
  'screen_media',
  {
    id: text('id').primaryKey(),
    owner: text('owner_id').notNull(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    objectKey: text('object_key').notNull(),
    created: integer('created_at').notNull(),
  },
  (t) => [index('media_owner_project').on(t.owner, t.projectId)]
);
export const metrics = sqliteTable(
  'screen_metrics_private',
  {
    id: text('id').primaryKey(),
    owner: text('owner_id').notNull(),
    projectId: text('project_id').notNull(),
    name: text('name').notNull(),
    value: real('value').notNull(),
    secondary: real('secondary'),
    region: text('region'),
  },
  (t) => [index('metric_scope').on(t.owner, t.projectId)]
);
export const attempts = sqliteTable('screen_access_attempts', {
  id: text('id').primaryKey(),
  windowStart: integer('window_start').notNull(),
  count: integer('count').notNull(),
});
