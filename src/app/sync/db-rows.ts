import { ProjectRow, StepRow } from './rows';

/** Стовпці `public.projects` (src-tauri/migrations/20261129120000_cloud_sync.sql). */
export interface DbProject {
  id: string;
  owner_id: string;
  name: string;
  name_hlc: string;
  deleted: boolean;
  deleted_hlc: string;
  created_at: string;
  updated_at?: string | null;
}

/** Стовпці `public.steps`. `created_at` і `updated_at` ставить база. */
export interface DbStep {
  id: string;
  project_id: string;
  owner_id: string;
  parent_id: string | null;
  position: string;
  placement_hlc: string;
  title: string;
  title_hlc: string;
  done: boolean;
  done_hlc: string;
  deleted: boolean;
  deleted_hlc: string;
  updated_at?: string | null;
}

/** `updated_at` не надсилаємо: його ставить тригер. */
export function toDbProject(row: ProjectRow): DbProject {
  return {
    id: row.id,
    owner_id: row.ownerId,
    name: row.name,
    name_hlc: row.nameHlc,
    deleted: row.deleted,
    deleted_hlc: row.deletedHlc,
    created_at: row.createdAt,
  };
}

export function fromDbProject(record: DbProject): ProjectRow {
  return {
    id: record.id,
    ownerId: record.owner_id,
    name: record.name,
    nameHlc: record.name_hlc,
    deleted: record.deleted,
    deletedHlc: record.deleted_hlc,
    createdAt: record.created_at,
    updatedAt: record.updated_at ?? null,
  };
}

export function toDbStep(row: StepRow): DbStep {
  return {
    id: row.id,
    project_id: row.projectId,
    owner_id: row.ownerId,
    parent_id: row.parentId,
    position: row.position,
    placement_hlc: row.placementHlc,
    title: row.title,
    title_hlc: row.titleHlc,
    done: row.done,
    done_hlc: row.doneHlc,
    deleted: row.deleted,
    deleted_hlc: row.deletedHlc,
  };
}

export function fromDbStep(record: DbStep): StepRow {
  return {
    id: record.id,
    projectId: record.project_id,
    ownerId: record.owner_id,
    parentId: record.parent_id,
    position: record.position,
    placementHlc: record.placement_hlc,
    title: record.title,
    titleHlc: record.title_hlc,
    done: record.done,
    doneHlc: record.done_hlc,
    deleted: record.deleted,
    deletedHlc: record.deleted_hlc,
    updatedAt: record.updated_at ?? null,
  };
}
